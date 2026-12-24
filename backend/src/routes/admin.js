const express = require('express');
const bcrypt = require('bcryptjs');
const { HttpError, PHONE_RE, isValidDate, requireFields, toId } = require('../lib/util');
const { doctorQuery, withChambers } = require('./doctors');
const { chamberFields } = require('../services/chambers');
const doctorService = require('../services/doctors');
const hospitalService = require('../services/hospitals');
const { publicUser } = require('./auth');

function checkNewUser(body) {
  requireFields(body, ['name', 'phone', 'password']);
  if (!PHONE_RE.test(String(body.phone).trim())) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number');
  if (String(body.password).length < 6) throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 6 characters');
}

/** Who the doctor is. Where they sit (hospital, fee, area) belongs to a chamber. */
function doctorFields(body) {
  const out = {};
  for (const f of ['specialty', 'degree', 'bmdc_no']) {
    if (body[f] !== undefined) out[f] = body[f] === null || body[f] === '' ? null : String(body[f]).trim();
  }
  return out;
}

/**
 * The admin form still has one chamber per doctor (chamber = its name, area, fee, hospital_id).
 * Those fields edit the doctor's first chamber; more chambers are managed under /chambers.
 */
function firstChamberBody(body) {
  const out = {};
  if (body.chamber !== undefined) out.name = body.chamber;
  for (const f of ['area', 'fee', 'hospital_id', 'address', 'room']) if (body[f] !== undefined) out[f] = body[f];
  return out;
}

module.exports = function adminRoutes(ctx, { requireAuth }) {
  const r = express.Router();
  r.use(requireAuth('admin'));

  async function adminDoctor(id) {
    const [d] = await withChambers(ctx.db, [await doctorQuery(ctx.db).where('d.id', id).first()], { withPhone: true });
    return d;
  }

  async function phoneFree(trx, phone) {
    if (await trx('users').where({ phone }).first()) {
      throw new HttpError(409, 'PHONE_TAKEN', 'This phone number already has an account');
    }
  }

  r.get('/doctors', async (_req, res) => {
    res.json(await withChambers(ctx.db, await doctorQuery(ctx.db).orderBy('u.name'), { withPhone: true }));
  });

  // Creates the doctor's login account, their profile and a first chamber together.
  r.post('/doctors', async (req, res) => {
    const body = req.body || {};
    checkNewUser(body);
    const first = firstChamberBody(body);
    const chamber = await chamberFields(ctx.db, {
      ...first,
      name: first.name || undefined,
    }, { partial: true, user: req.user });
    if (!chamber.name) {
      const h = chamber.hospital_id ? await ctx.db('hospitals').where({ id: chamber.hospital_id }).first() : null;
      chamber.name = h ? h.name : 'Chamber';
      if (h && chamber.area === undefined) chamber.area = h.area;
    }
    const id = await ctx.db.transaction(async (trx) => {
      const phone = String(body.phone).trim();
      await phoneFree(trx, phone);
      const [userId] = await trx('users').insert({
        name: String(body.name).trim(),
        phone,
        password: await bcrypt.hash(String(body.password), 10),
        role: 'doctor',
        created_at: ctx.now(),
      });
      const fields = doctorFields(body);
      if (fields.bmdc_no && (await trx('doctors').where({ bmdc_no: fields.bmdc_no }).first())) {
        throw new HttpError(409, 'BMDC_TAKEN', 'A doctor with this BMDC number is already registered');
      }
      // The admin adds doctors they have checked themselves, so these are approved at once.
      const [doctorId] = await trx('doctors').insert({
        user_id: userId, active: true, ...fields, status: 'approved', submitted_at: ctx.now(), verified_at: ctx.now(),
      });
      await doctorService.audit(trx, { userId: req.user.id, action: 'added_by_admin', targetId: doctorId, now: ctx.now() });
      await trx('chambers').insert({ ...chamber, doctor_id: doctorId, active: true, created_at: ctx.now() });
      return doctorId;
    });
    res.status(201).json(await adminDoctor(id));
  });

  r.put('/doctors/:id', async (req, res) => {
    const id = toId(req.params.id);
    const body = req.body || {};
    const doctor = await ctx.db('doctors').where({ id }).first();
    if (!doctor) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    const fields = doctorFields(body);
    if (fields.bmdc_no && (await ctx.db('doctors').where({ bmdc_no: fields.bmdc_no }).whereNot({ id }).first())) {
      throw new HttpError(409, 'BMDC_TAKEN', 'A doctor with this BMDC number is already registered');
    }
    const chamber = await chamberFields(ctx.db, firstChamberBody(body), { partial: true, user: req.user });
    if (body.active !== undefined) fields.active = !!body.active;
    if (Object.keys(fields).length) await ctx.db('doctors').where({ id }).update(fields);
    if (Object.keys(chamber).length) {
      const first = await ctx.db('chambers').where({ doctor_id: id, active: true }).orderBy('id').first();
      if (first) await ctx.db('chambers').where({ id: first.id }).update(chamber);
      else await ctx.db('chambers').insert({ name: 'Chamber', ...chamber, doctor_id: id, active: true, created_at: ctx.now() });
    }
    if (body.name) await ctx.db('users').where({ id: doctor.user_id }).update({ name: String(body.name).trim() });
    res.json(await adminDoctor(id));
  });

  // "Remove" deactivates: old appointments still point to the doctor.
  r.delete('/doctors/:id', async (req, res) => {
    const id = toId(req.params.id);
    const n = await ctx.db('doctors').where({ id }).update({ active: false });
    if (!n) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    res.json(await adminDoctor(id));
  });

  // Verification queue (F13): ?status=pending (default), rejected or approved. Newest first,
  // each with phone, BMDC number, chambers and the approve/reject history.
  r.get('/verifications', async (req, res) => {
    const status = req.query.status || 'pending';
    if (!doctorService.STATUSES.includes(status)) throw new HttpError(400, 'INVALID_FIELD', 'Unknown status');
    const rows = await doctorQuery(ctx.db).where('d.status', status).orderBy('d.submitted_at', 'desc');
    const items = await withChambers(ctx.db, rows, { withPhone: true, activeOnly: false });
    for (const d of items) d.history = await doctorService.history(ctx.db, d.id);
    const counts = await ctx.db('doctors').select('status').count({ n: '*' }).groupBy('status');
    res.json({
      status,
      counts: Object.fromEntries(doctorService.STATUSES.map((s2) => [s2, Number(counts.find((c) => c.status === s2)?.n || 0)])),
      items: items.map((d) => ({ ...d, history: d.history.map((h) => ({ ...h, created_at: new Date(h.created_at).toISOString() })) })),
    });
  });

  r.post('/doctors/:id/approve', async (req, res) => {
    const id = toId(req.params.id);
    await doctorService.decide(ctx, { admin: req.user, doctorId: id, approve: true, reason: req.body && req.body.note });
    res.json(await adminDoctor(id));
  });

  // {reason}: shown to the doctor, so they can fix their profile and send it again.
  r.post('/doctors/:id/reject', async (req, res) => {
    const id = toId(req.params.id);
    await doctorService.decide(ctx, { admin: req.user, doctorId: id, approve: false, reason: req.body && req.body.reason });
    res.json(await adminDoctor(id));
  });

  // Hospitals doctors asked to add (F7, F13): ?status=pending (default), rejected or approved.
  // Each comes with who asked, the chambers already using it, and listed hospitals that may be the same place.
  r.get('/hospital-requests', async (req, res) => {
    const status = req.query.status || 'pending';
    if (!hospitalService.STATUSES.includes(status)) throw new HttpError(400, 'INVALID_FIELD', 'Unknown status');
    const manual = () => ctx.db('hospitals as h').whereNotNull('h.added_by').whereNot('h.source', 'osm');
    const rows = await manual().leftJoin('users as u', 'u.id', 'h.added_by')
      .select('h.*', 'u.name as added_by_name', 'u.phone as added_by_phone', 'u.role as added_by_role')
      .where('h.status', status).orderBy('h.created_at', 'desc').limit(200);
    const items = [];
    for (const h of rows) {
      const chambers = await ctx.db('chambers as c').join('doctors as d', 'd.id', 'c.doctor_id').join('users as u', 'u.id', 'd.user_id')
        .where('c.hospital_id', h.id).select('c.id', 'c.name', 'u.name as doctor_name', 'd.id as doctor_id');
      items.push({
        id: h.id,
        name: h.name,
        name_bn: h.name_bn,
        type: h.type,
        area: h.area,
        division: h.division,
        address: h.address,
        phone: h.phone,
        website: h.website,
        status: h.status,
        rejection_reason: h.rejection_reason,
        created_at: h.created_at ? new Date(h.created_at).toISOString() : null,
        added_by: { id: h.added_by, name: h.added_by_name, phone: h.added_by_phone, role: h.added_by_role },
        chambers,
        possible_duplicates: status === 'pending' ? await hospitalService.possibleDuplicates(ctx.db, h) : [],
      });
    }
    const counts = await manual().select('h.status').count({ n: '*' }).groupBy('h.status');
    res.json({
      status,
      counts: Object.fromEntries(hospitalService.STATUSES.map((s2) => [s2, Number(counts.find((c) => c.status === s2)?.n || 0)])),
      items,
    });
  });

  r.post('/hospitals/:id/approve', async (req, res) => {
    const id = toId(req.params.id);
    await hospitalService.decide(ctx, { admin: req.user, hospitalId: id, approve: true });
    res.json({ id, status: 'approved' });
  });

  // {reason}: the doctor sees it. Chambers there keep the name and address as private chambers.
  r.post('/hospitals/:id/reject', async (req, res) => {
    const id = toId(req.params.id);
    await hospitalService.decide(ctx, { admin: req.user, hospitalId: id, approve: false, reason: req.body && req.body.reason });
    res.json({ id, status: 'rejected' });
  });

  // {into_id}: it is the same place as a listed hospital. Chambers move there; the duplicate is deleted.
  r.post('/hospitals/:id/merge', async (req, res) => {
    const id = toId(req.params.id);
    const intoId = toId(req.body && req.body.into_id, 'into_id');
    const moved = await hospitalService.merge(ctx, { admin: req.user, hospitalId: id, intoId });
    res.json({ merged: id, into_id: intoId, chambers_moved: moved });
  });

  // The SMS outbox (F14): newest 100 messages, with counts. In test mode this is where to see them.
  r.get('/notifications', async (req, res) => {
    const q = ctx.db('notifications').orderBy('id', 'desc').limit(100);
    if (req.query.status) q.where({ status: req.query.status });
    const rows = await q;
    const counts = await ctx.db('notifications').select('status').count({ n: '*' }).groupBy('status');
    res.json({
      test_mode: !!ctx.sms.testMode,
      counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
      items: rows.map((n) => ({
        id: n.id, phone: n.phone, type: n.type, body: n.body, status: n.status, tries: n.tries, error: n.error,
        created_at: new Date(n.created_at).toISOString(), sent_at: n.sent_at ? new Date(n.sent_at).toISOString() : null,
      })),
    });
  });

  r.get('/staff', async (_req, res) => {
    const rows = await ctx.db('users').where({ role: 'staff' }).orderBy('name');
    res.json(rows.map(publicUser));
  });

  r.post('/staff', async (req, res) => {
    const body = req.body || {};
    checkNewUser(body);
    requireFields(body, ['doctor_id']);
    const doctorId = toId(body.doctor_id, 'doctor_id');
    if (!(await ctx.db('doctors').where({ id: doctorId }).first())) {
      throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    }
    const phone = String(body.phone).trim();
    await phoneFree(ctx.db, phone);
    const [id] = await ctx.db('users').insert({
      name: String(body.name).trim(),
      phone,
      password: await bcrypt.hash(String(body.password), 10),
      role: 'staff',
      doctor_id: doctorId,
      created_at: ctx.now(),
    });
    res.status(201).json(publicUser(await ctx.db('users').where({ id }).first()));
  });

  r.get('/reports', reports(ctx));

  return r;
};

/** Bookings per day, no-show rate and average minutes per patient, for a date range. */
function reports(ctx) {
  return async (req, res) => {
    const { from, to } = req.query;
    if (!isValidDate(from) || !isValidDate(to) || from > to) {
      throw new HttpError(400, 'INVALID_DATE', 'from and to must be YYYY-MM-DD, from <= to');
    }
    const rows = await ctx.db('appointments')
      .select('date', 'status')
      .count({ n: '*' })
      .whereBetween('date', [from, to])
      .groupBy('date', 'status')
      .orderBy('date');
    const byDay = new Map();
    const totals = { bookings: 0, done: 0, no_show: 0, cancelled: 0 };
    for (const { date, status, n } of rows) {
      const day = byDay.get(date) || { date, bookings: 0, done: 0, no_show: 0, cancelled: 0 };
      const count = Number(n);
      day.bookings += count;
      totals.bookings += count;
      if (status in day) {
        day[status] += count;
        totals[status] += count;
      }
      byDay.set(date, day);
    }
    const seen = totals.done + totals.no_show;
    const avg = await ctx.db('queue_status').whereBetween('date', [from, to]).avg({ a: 'avg_minutes_per_patient' }).first();
    res.json({
      from,
      to,
      days: [...byDay.values()],
      totals,
      no_show_rate: seen ? Math.round((totals.no_show / seen) * 1000) / 10 : 0,
      avg_minutes_per_patient: avg && avg.a !== null ? Math.round(Number(avg.a) * 10) / 10 : null,
    });
  };
}

module.exports.reports = reports;
