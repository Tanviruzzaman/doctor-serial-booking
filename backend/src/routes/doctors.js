const express = require('express');
const { HttpError, TIME_RE, isValidDate, toId } = require('../lib/util');
const { assertCanManageDoctor } = require('../middleware/auth');
const queue = require('../services/queue');

function doctorQuery(db) {
  return db('doctors as d')
    .join('users as u', 'u.id', 'd.user_id')
    .leftJoin('hospitals as h', 'h.id', 'd.hospital_id')
    .select(
      'd.id', 'u.name', 'u.phone', 'd.specialty', 'd.degree', 'd.bmdc_no', 'd.chamber', 'd.area', 'd.fee', 'd.active',
      'd.hospital_id', 'h.name as hospital_name', 'h.area as hospital_area', 'h.address as hospital_address'
    );
}

/** The doctor's login phone is private: only the admin sees it. */
function formatDoctor(d, { withPhone = false } = {}) {
  return {
    id: d.id,
    name: d.name,
    ...(withPhone ? { phone: d.phone } : {}),
    specialty: d.specialty,
    degree: d.degree,
    bmdc_no: d.bmdc_no,
    chamber: d.chamber,
    area: d.area || d.hospital_area || null,
    fee: d.fee === null ? null : Number(d.fee),
    active: !!d.active,
    hospital: d.hospital_id
      ? { id: d.hospital_id, name: d.hospital_name, area: d.hospital_area, address: d.hospital_address }
      : null,
  };
}

/** Adds `days` (weekdays the doctor sits, 0 = Sunday) to each doctor. */
async function withDays(db, doctors) {
  if (!doctors.length) return doctors;
  const rows = await db('schedules')
    .select('doctor_id', 'day_of_week')
    .whereIn('doctor_id', doctors.map((d) => d.id))
    .orderBy('day_of_week');
  return doctors.map((d) => ({
    ...d,
    days: rows.filter((r) => r.doctor_id === d.id).map((r) => r.day_of_week),
  }));
}

function formatSchedule(s) {
  return {
    id: s.id,
    day_of_week: s.day_of_week,
    start_time: String(s.start_time).slice(0, 5),
    end_time: String(s.end_time).slice(0, 5),
    max_patients: s.max_patients,
  };
}

function like(v) {
  return `%${String(v).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

module.exports = function doctorRoutes(ctx, { requireAuth }) {
  const r = express.Router();

  // Search: ?q= matches name, specialty or degree; ?specialty=, ?area= and ?hospital_id= filter.
  r.get('/', async (req, res) => {
    const { q, specialty, area, hospital_id: hospitalId } = req.query;
    const query = doctorQuery(ctx.db).where('d.active', true).orderBy('u.name');
    if (q) {
      query.where((w) => w.where('u.name', 'like', like(q))
        .orWhere('d.specialty', 'like', like(q))
        .orWhere('d.degree', 'like', like(q)));
    }
    if (specialty) query.where('d.specialty', 'like', like(specialty));
    if (area) {
      query.where((w) => w.where('d.area', 'like', like(area))
        .orWhere('d.chamber', 'like', like(area))
        .orWhere('h.area', 'like', like(area)));
    }
    if (hospitalId) query.where('d.hospital_id', toId(hospitalId, 'hospital_id'));
    res.json(await withDays(ctx.db, (await query).map((d) => formatDoctor(d))));
  });

  // Distinct specialties of active doctors, for the search filter.
  r.get('/meta/specialties', async (_req, res) => {
    const rows = await ctx.db('doctors').distinct('specialty').where('active', true).whereNotNull('specialty').orderBy('specialty');
    res.json(rows.map((x) => x.specialty).filter(Boolean));
  });

  r.get('/:id', async (req, res) => {
    const id = toId(req.params.id);
    const d = await doctorQuery(ctx.db).where('d.id', id).first();
    if (!d || !d.active) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    const schedules = await ctx.db('schedules').where({ doctor_id: id }).orderBy('day_of_week');
    res.json({
      ...formatDoctor(d),
      schedules: schedules.map(formatSchedule),
      leaves: await queue.listLeaves(ctx, id),
    });
  });

  // Leave or holiday (F4). Anyone can see upcoming leaves; the doctor, their staff or the admin add them.
  r.get('/:id/leaves', async (req, res) => {
    res.json(await queue.listLeaves(ctx, toId(req.params.id)));
  });

  r.post('/:id/leaves', requireAuth('admin', 'doctor', 'staff'), async (req, res) => {
    const id = toId(req.params.id);
    assertCanManageDoctor(req.user, id);
    const body = req.body || {};
    const fromDate = body.from_date;
    const toDate = body.to_date || body.from_date;
    if (!isValidDate(fromDate) || !isValidDate(toDate)) throw new HttpError(400, 'INVALID_DATE', 'Dates must be YYYY-MM-DD');
    res.status(201).json(await queue.addLeave(ctx, { doctorId: id, fromDate, toDate, reason: body.reason }));
  });

  r.delete('/:id/leaves/:leaveId', requireAuth('admin', 'doctor', 'staff'), async (req, res) => {
    const id = toId(req.params.id);
    assertCanManageDoctor(req.user, id);
    await queue.removeLeave(ctx, { doctorId: id, leaveId: toId(req.params.leaveId) });
    res.status(204).end();
  });

  r.get('/:id/slots', async (req, res) => {
    const id = toId(req.params.id);
    if (!isValidDate(req.query.date)) throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    res.json(await queue.slots(ctx, id, req.query.date));
  });

  // Replaces the doctor's whole weekly schedule. Admin, or the doctor themself.
  r.put('/:id/schedules', requireAuth('admin', 'doctor'), async (req, res) => {
    const id = toId(req.params.id);
    assertCanManageDoctor(req.user, id);
    const items = Array.isArray(req.body) ? req.body : req.body && req.body.schedules;
    if (!Array.isArray(items)) throw new HttpError(400, 'INVALID_FIELD', 'Send a list of schedules');
    const seen = new Set();
    const rows = items.map((s) => {
      const day = Number(s.day_of_week);
      const max = Number(s.max_patients);
      if (!Number.isInteger(day) || day < 0 || day > 6) throw new HttpError(400, 'INVALID_FIELD', 'day_of_week must be 0-6');
      if (seen.has(day)) throw new HttpError(400, 'INVALID_FIELD', 'Each day may appear only once');
      seen.add(day);
      if (!TIME_RE.test(s.start_time || '') || !TIME_RE.test(s.end_time || '')) {
        throw new HttpError(400, 'INVALID_FIELD', 'Times must be HH:MM');
      }
      if (s.start_time >= s.end_time) throw new HttpError(400, 'INVALID_FIELD', 'Start time must be before end time');
      if (!Number.isInteger(max) || max < 1 || max > 500) throw new HttpError(400, 'INVALID_FIELD', 'max_patients must be 1-500');
      return { doctor_id: id, day_of_week: day, start_time: s.start_time, end_time: s.end_time, max_patients: max };
    });
    await ctx.db.transaction(async (trx) => {
      const d = await trx('doctors').where({ id }).first();
      if (!d) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
      await trx('schedules').where({ doctor_id: id }).del();
      if (rows.length) await trx('schedules').insert(rows);
    });
    const schedules = await ctx.db('schedules').where({ doctor_id: id }).orderBy('day_of_week');
    res.json(schedules.map(formatSchedule));
  });

  return r;
};

module.exports.doctorQuery = doctorQuery;
module.exports.formatDoctor = formatDoctor;
module.exports.withDays = withDays;
module.exports.like = like;
