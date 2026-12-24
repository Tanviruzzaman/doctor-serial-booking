// Doctor sign-up, profile and verification (F6, F13).
// A doctor who signs up is 'pending': they can log in, fill in their profile and add chambers,
// but patients do not see them until the admin checks the BMDC number and approves them.
const bcrypt = require('bcryptjs');
const { HttpError, PHONE_RE, requireFields } = require('../lib/util');

const STATUSES = ['pending', 'approved', 'rejected'];

// BMDC numbers look like "A-12345" (A = MBBS, D = dental). Spaces and a missing dash are fixed.
const BMDC_RE = /^([A-Z]{1,2})-?(\d{2,7})$/;

function normalizeBmdc(v) {
  const s = String(v || '').trim().toUpperCase().replace(/\s+/g, '');
  const m = BMDC_RE.exec(s);
  if (!m) throw new HttpError(400, 'INVALID_BMDC', 'BMDC number must look like A-12345');
  return `${m[1]}-${m[2]}`;
}

function text(body, field, max, { required = false } = {}) {
  if (body[field] === undefined) {
    if (required) throw new HttpError(400, 'MISSING_FIELD', `${field} is required`);
    return undefined;
  }
  const v = body[field] === null ? '' : String(body[field]).trim();
  if (required && !v) throw new HttpError(400, 'MISSING_FIELD', `${field} is required`);
  if (v.length > max) throw new HttpError(400, 'INVALID_FIELD', `${field} is too long (at most ${max} characters)`);
  return v || null;
}

/** Profile fields a doctor fills in. `partial` for edits. */
function profileFields(body, { partial = false } = {}) {
  const required = !partial;
  const out = {
    specialty: text(body, 'specialty', 100, { required }),
    degree: text(body, 'degree', 255, { required }),
    languages: text(body, 'languages', 150),
    about: text(body, 'about', 2000),
  };
  if (body.bmdc_no !== undefined || required) out.bmdc_no = normalizeBmdc(body.bmdc_no);
  if (body.experience_years !== undefined && body.experience_years !== null && body.experience_years !== '') {
    const n = Number(body.experience_years);
    if (!Number.isInteger(n) || n < 0 || n > 70) throw new HttpError(400, 'INVALID_FIELD', 'experience_years must be 0-70');
    out.experience_years = n;
  } else if (body.experience_years === null || body.experience_years === '') {
    out.experience_years = null;
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

async function assertBmdcFree(db, bmdcNo, exceptDoctorId = null) {
  const q = db('doctors').where({ bmdc_no: bmdcNo });
  if (exceptDoctorId) q.whereNot('id', exceptDoctorId);
  if (await q.first()) {
    throw new HttpError(409, 'BMDC_TAKEN', 'A doctor with this BMDC number is already registered. Contact the admin if this is you.');
  }
}

async function audit(db, { userId, action, targetType = 'doctor', targetId, note = null, now }) {
  await db('audit_log').insert({
    user_id: userId, action, target_type: targetType, target_id: targetId, note, created_at: now,
  });
}

/** Creates the doctor's login and a pending profile. Returns the new user row. */
async function signup(ctx, body) {
  requireFields(body, ['name', 'phone', 'password']);
  const name = text(body, 'name', 100, { required: true });
  const phone = String(body.phone).trim();
  const password = String(body.password);
  if (!PHONE_RE.test(phone)) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number like 01712345678');
  if (password.length < 6) throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 6 characters');
  const profile = profileFields(body);

  return ctx.db.transaction(async (trx) => {
    if (await trx('users').where({ phone }).first()) {
      throw new HttpError(409, 'PHONE_TAKEN', 'This phone number already has an account');
    }
    await assertBmdcFree(trx, profile.bmdc_no);
    const [userId] = await trx('users').insert({
      name, phone, password: await bcrypt.hash(password, 10), role: 'doctor', created_at: ctx.now(),
    });
    const [doctorId] = await trx('doctors').insert({
      user_id: userId, ...profile, active: true, status: 'pending', submitted_at: ctx.now(),
    });
    await audit(trx, { userId, action: 'signed_up', targetId: doctorId, now: ctx.now() });
    return trx('users').where({ id: userId }).first();
  });
}

/**
 * A doctor edits their own profile. An approved doctor cannot change their BMDC number
 * (that would skip verification). A rejected doctor who saves is sent back for review.
 */
async function updateOwnProfile(ctx, { user, body }) {
  const doctor = await ctx.db('doctors').where({ id: user.doctor_id }).first();
  if (!doctor) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  const fields = profileFields(body, { partial: true });
  const name = text(body, 'name', 100);
  if (fields.bmdc_no && fields.bmdc_no !== doctor.bmdc_no) {
    if (doctor.status === 'approved') {
      throw new HttpError(409, 'BMDC_LOCKED', 'Your BMDC number is verified. Ask the admin to change it.');
    }
    await assertBmdcFree(ctx.db, fields.bmdc_no, doctor.id);
  }
  if (body.specialty !== undefined && !fields.specialty) throw new HttpError(400, 'MISSING_FIELD', 'specialty is required');
  if (body.degree !== undefined && !fields.degree) throw new HttpError(400, 'MISSING_FIELD', 'degree is required');

  if (doctor.status === 'rejected') {
    Object.assign(fields, { status: 'pending', submitted_at: ctx.now(), rejection_reason: null });
  }
  await ctx.db.transaction(async (trx) => {
    if (Object.keys(fields).length) await trx('doctors').where({ id: doctor.id }).update(fields);
    if (name) await trx('users').where({ id: user.id }).update({ name });
    if (fields.status === 'pending') {
      await audit(trx, { userId: user.id, action: 'resubmitted', targetId: doctor.id, now: ctx.now() });
    }
  });
}

/** Admin: approve (publish, Verified badge) or reject (with a reason the doctor sees). */
async function decide(ctx, { admin, doctorId, approve, reason }) {
  const doctor = await ctx.db('doctors').where({ id: doctorId }).first();
  if (!doctor) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  const note = reason ? String(reason).trim().slice(0, 255) : '';
  if (!approve && note.length < 3) {
    throw new HttpError(400, 'MISSING_FIELD', 'Give a reason, so the doctor knows what to fix');
  }
  if (approve && !doctor.bmdc_no) throw new HttpError(409, 'NO_BMDC', 'The doctor has no BMDC number yet');
  await ctx.db.transaction(async (trx) => {
    await trx('doctors').where({ id: doctorId }).update(approve
      ? { status: 'approved', verified_at: ctx.now(), rejection_reason: null }
      : { status: 'rejected', verified_at: null, rejection_reason: note });
    await audit(trx, {
      userId: admin.id, action: approve ? 'approved' : 'rejected', targetId: doctorId, note: note || null, now: ctx.now(),
    });
  });
}

/** Approve and reject history of a doctor, newest first. */
async function history(db, doctorId) {
  const rows = await db('audit_log as l')
    .leftJoin('users as u', 'u.id', 'l.user_id')
    .where({ 'l.target_type': 'doctor', 'l.target_id': doctorId })
    .orderBy('l.id', 'desc')
    .select('l.action', 'l.note', 'l.created_at', 'u.name as by');
  return rows;
}

module.exports = { STATUSES, normalizeBmdc, profileFields, signup, updateOwnProfile, decide, history, audit };
