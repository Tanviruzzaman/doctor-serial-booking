// F7 + F13 (hospital half): doctors add a hospital that is missing from the list; the admin
// approves it, rejects it, or merges it into the same place that is already listed.
const { HttpError, requireFields } = require('../lib/util');
const { findDistrict } = require('../lib/districts');

const STATUSES = ['pending', 'approved', 'rejected'];
const TYPES = ['hospital', 'clinic', 'diagnostic', 'doctors'];
const MAX_PENDING_PER_USER = 5;

// Words that say nothing about which hospital it is.
const COMMON = new Set([
  'hospital', 'hospitals', 'clinic', 'clinics', 'medical', 'college', 'diagnostic', 'diagnostics', 'centre', 'center',
  'general', 'specialized', 'specialised', 'private', 'limited', 'ltd', 'and', 'the', 'of', 'health', 'care',
  'healthcare', 'complex', 'upazila', 'district', 'sadar', 'chamber', 'doctors', 'doctor', 'dr', 'pvt',
  'community', 'union', 'family', 'welfare', 'sub', 'satellite', 'unit', 'primary', 'new', 'hospita',
  'হাসপাতাল', 'ক্লিনিক', 'কমিউনিটি', 'স্বাস্থ্য', 'কেন্দ্র', 'মেডিকেল', 'ডায়াগনস্টিক',
]);

/** A name with no word that says which place it is, like "Clinic" or "Community clinic". */
function isGenericName(name) {
  return nameWords(name).length === 0;
}

/** The distinctive words of a hospital name, e.g. "Popular Medical College Hospital" -> ["popular"]. */
function nameWords(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9ঀ-৿ ]+/g, ' ').split(/\s+/)
    .filter((w) => w.length > 2 && !COMMON.has(w));
}

/** Checks and tidies the fields of a hospital. The district must be one of the 64. */
function hospitalFields(body, { partial = false } = {}) {
  const out = {};
  for (const [f, max] of [['name', 200], ['name_bn', 200], ['address', 255], ['phone', 50], ['website', 255]]) {
    if (body[f] === undefined) continue;
    const v = body[f] === null ? '' : String(body[f]).trim();
    if (v.length > max) throw new HttpError(400, 'INVALID_FIELD', `${f} is too long`);
    out[f] = v || null;
  }
  if (body.type !== undefined) {
    if (!TYPES.includes(body.type)) throw new HttpError(400, 'INVALID_FIELD', `type must be one of ${TYPES.join(', ')}`);
    out.type = body.type;
  }
  const districtName = body.district !== undefined ? body.district : body.area;
  if (districtName !== undefined) {
    if (districtName === null || districtName === '') {
      out.area = null;
      out.division = null;
    } else {
      const d = findDistrict(districtName);
      if (!d) throw new HttpError(400, 'INVALID_DISTRICT', 'Choose one of the 64 districts');
      out.area = d.name;
      out.division = d.division;
    }
  }
  for (const [f, min, max] of [['lat', -90, 90], ['lon', -180, 180]]) {
    if (body[f] === undefined) continue;
    if (body[f] === null || body[f] === '') { out[f] = null; continue; }
    const n = Number(body[f]);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, 'INVALID_FIELD', `${f} is not valid`);
    out[f] = n;
  }
  if ((!partial || 'name' in out) && !out.name) throw new HttpError(400, 'MISSING_FIELD', 'name is required');
  return out;
}

/** Listed hospitals in the same district whose name shares a distinctive word: maybe the same place. */
async function possibleDuplicates(db, h, limit = 5) {
  const words = nameWords(h.name).slice(0, 3);
  if (!words.length) return [];
  const q = db('hospitals').where('status', 'approved').whereNot('id', h.id || 0)
    .where((w) => { for (const word of words) w.orWhere('name', 'like', `%${word}%`); })
    .select('id', 'name', 'type', 'area', 'address', 'source').orderBy('name').limit(limit);
  if (h.area) q.where('area', h.area);
  return q;
}

async function audit(db, { userId, action, targetId, note = null, now }) {
  await db('audit_log').insert({ user_id: userId, action, target_type: 'hospital', target_id: targetId, note, created_at: now });
}

/**
 * Adds a hospital. From the admin it is listed at once; from anyone else it waits for the admin.
 * The same name in the same district is refused, so people pick the one already listed.
 */
async function addHospital(ctx, user, body) {
  requireFields(body, ['name']);
  const fields = hospitalFields(body);
  const isAdmin = user.role === 'admin';
  if (!isAdmin && !fields.area) throw new HttpError(400, 'MISSING_FIELD', 'Choose the district');
  return ctx.db.transaction(async (trx) => {
    const same = await trx('hospitals').whereNot('status', 'rejected')
      .whereRaw('LOWER(name) = ?', [fields.name.toLowerCase()])
      .modify((q) => { if (fields.area) q.where('area', fields.area); })
      .first();
    if (same) {
      throw new HttpError(409, 'HOSPITAL_EXISTS',
        `${same.name}${same.area ? ` (${same.area})` : ''} is already in the list: pick it instead`, { hospital_id: same.id });
    }
    if (!isAdmin) {
      const waiting = await trx('hospitals').where({ added_by: user.id, status: 'pending' }).count({ n: '*' }).first();
      if (Number(waiting.n) >= MAX_PENDING_PER_USER) {
        throw new HttpError(429, 'TOO_MANY_REQUESTS', `You already have ${MAX_PENDING_PER_USER} hospitals waiting for the admin`);
      }
    }
    const now = ctx.now();
    const [id] = await trx('hospitals').insert({
      type: 'hospital',
      ...fields,
      source: 'manual',
      status: isAdmin ? 'approved' : 'pending',
      added_by: user.id,
      created_at: now,
      updated_at: now,
    });
    await audit(trx, { userId: user.id, action: isAdmin ? 'added_by_admin' : 'requested', targetId: id, now });
    return id;
  });
}

/** Approve, or reject with a reason. A rejected hospital's chambers keep its name and address as private chambers. */
async function decide(ctx, { admin, hospitalId, approve, reason }) {
  return ctx.db.transaction(async (trx) => {
    const h = await trx('hospitals').where({ id: hospitalId }).first();
    if (!h) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
    const now = ctx.now();
    if (approve) {
      await trx('hospitals').where({ id: hospitalId }).update({ status: 'approved', rejection_reason: null, updated_at: now });
      await audit(trx, { userId: admin.id, action: 'approved', targetId: hospitalId, now });
      return;
    }
    const why = String(reason || '').trim();
    if (why.length < 3) throw new HttpError(400, 'MISSING_FIELD', 'Give a reason: the doctor will see it');
    await detachChambers(trx, h);
    await trx('hospitals').where({ id: hospitalId }).update({ status: 'rejected', rejection_reason: why.slice(0, 255), updated_at: now });
    await audit(trx, { userId: admin.id, action: 'rejected', targetId: hospitalId, note: why.slice(0, 255), now });
  });
}

async function detachChambers(trx, h) {
  const chambers = await trx('chambers').where({ hospital_id: h.id });
  for (const c of chambers) {
    await trx('chambers').where({ id: c.id }).update({
      hospital_id: null,
      name: c.name || h.name,
      address: c.address || h.address,
      area: c.area || h.area,
    });
  }
}

/**
 * The hospital a doctor added is already in the list under another entry: move its chambers there
 * and delete the duplicate. A chamber that was simply named after the duplicate takes the listed name.
 */
async function merge(ctx, { admin, hospitalId, intoId }) {
  if (hospitalId === intoId) throw new HttpError(400, 'INVALID_FIELD', 'Choose a different hospital to merge into');
  return ctx.db.transaction(async (trx) => {
    const from = await trx('hospitals').where({ id: hospitalId }).first();
    const into = await trx('hospitals').where({ id: intoId }).first();
    if (!from || !into) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
    if (from.source === 'osm') throw new HttpError(409, 'CANNOT_MERGE', 'Only hospitals added by hand can be merged away');
    if (into.status !== 'approved') throw new HttpError(409, 'CANNOT_MERGE', 'Merge into a listed (approved) hospital');
    const chambers = await trx('chambers').where({ hospital_id: hospitalId });
    for (const c of chambers) {
      await trx('chambers').where({ id: c.id }).update({
        hospital_id: intoId,
        name: c.name === from.name ? into.name : c.name,
        area: into.area || c.area,
      });
    }
    const now = ctx.now();
    await audit(trx, { userId: admin.id, action: 'merged', targetId: intoId, note: `${from.name} (#${from.id}) merged in, ${chambers.length} chamber(s) moved`, now });
    await trx('hospitals').where({ id: hospitalId }).del();
    return chambers.length;
  });
}

module.exports = {
  STATUSES, TYPES, MAX_PENDING_PER_USER, nameWords, isGenericName, hospitalFields, possibleDuplicates, addHospital, decide, merge,
};
