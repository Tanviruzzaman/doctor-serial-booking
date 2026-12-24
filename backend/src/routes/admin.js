const express = require('express');
const bcrypt = require('bcryptjs');
const { HttpError, PHONE_RE, isValidDate, requireFields, toId } = require('../lib/util');
const { doctorQuery, formatDoctor } = require('./doctors');
const { publicUser } = require('./auth');

function checkNewUser(body) {
  requireFields(body, ['name', 'phone', 'password']);
  if (!PHONE_RE.test(String(body.phone).trim())) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number');
  if (String(body.password).length < 6) throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 6 characters');
}

async function doctorFields(db, body) {
  const out = {};
  for (const f of ['specialty', 'degree', 'bmdc_no', 'chamber', 'area']) {
    if (body[f] !== undefined) out[f] = body[f] === null || body[f] === '' ? null : String(body[f]).trim();
  }
  if (body.fee !== undefined) {
    const fee = Number(body.fee);
    if (!Number.isFinite(fee) || fee < 0) throw new HttpError(400, 'INVALID_FIELD', 'fee is not valid');
    out.fee = fee;
  }
  if (body.hospital_id !== undefined) {
    if (body.hospital_id === null || body.hospital_id === '') {
      out.hospital_id = null;
    } else {
      out.hospital_id = toId(body.hospital_id, 'hospital_id');
      if (!(await db('hospitals').where({ id: out.hospital_id }).first())) {
        throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
      }
    }
  }
  return out;
}

module.exports = function adminRoutes(ctx, { requireAuth }) {
  const r = express.Router();
  r.use(requireAuth('admin'));

  async function adminDoctor(id) {
    return formatDoctor(await doctorQuery(ctx.db).where('d.id', id).first(), { withPhone: true });
  }

  async function phoneFree(trx, phone) {
    if (await trx('users').where({ phone }).first()) {
      throw new HttpError(409, 'PHONE_TAKEN', 'This phone number already has an account');
    }
  }

  r.get('/doctors', async (_req, res) => {
    res.json((await doctorQuery(ctx.db).orderBy('u.name')).map((d) => formatDoctor(d, { withPhone: true })));
  });

  // Creates the doctor's login account and their profile together.
  r.post('/doctors', async (req, res) => {
    const body = req.body || {};
    checkNewUser(body);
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
      const [doctorId] = await trx('doctors').insert({ user_id: userId, active: true, ...(await doctorFields(trx, body)) });
      return doctorId;
    });
    res.status(201).json(await adminDoctor(id));
  });

  r.put('/doctors/:id', async (req, res) => {
    const id = toId(req.params.id);
    const body = req.body || {};
    const doctor = await ctx.db('doctors').where({ id }).first();
    if (!doctor) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    const fields = await doctorFields(ctx.db, body);
    if (body.active !== undefined) fields.active = !!body.active;
    if (Object.keys(fields).length) await ctx.db('doctors').where({ id }).update(fields);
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
