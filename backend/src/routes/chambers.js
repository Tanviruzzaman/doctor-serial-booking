const express = require('express');
const { HttpError, toId, todayIn } = require('../lib/util');
const { assertCanManageDoctor, canManageDoctor } = require('../middleware/auth');
const {
  chamberQuery, chambersByDoctor, chamberFields, formatChamber, getChamber, getChamberRow, saveSchedules,
} = require('../services/chambers');

// Chambers (F5). Anyone can read active chambers. The doctor (for themself) or the admin
// adds, edits, switches off and schedules them.
module.exports = function chamberRoutes(ctx, { requireAuth, optionalAuth }) {
  const r = express.Router();
  const owner = requireAuth('admin', 'doctor');

  /** Chambers of a doctor not verified yet are seen only by that doctor, their staff and the admin. */
  async function visible(user, doctorId) {
    if (canManageDoctor(user, doctorId)) return true;
    const d = await ctx.db('doctors').where({ id: doctorId }).first();
    return !!d && d.active && d.status === 'approved';
  }

  // ?doctor_id= (required). ?all=1 also lists switched-off chambers, for the doctor or admin.
  r.get('/', optionalAuth, async (req, res) => {
    const doctorId = toId(req.query.doctor_id, 'doctor_id');
    if (!(await visible(req.user, doctorId))) return res.json([]);
    const all = (req.query.all === '1' || req.query.all === 'true') && canManageDoctor(req.user, doctorId);
    const map = await chambersByDoctor(ctx.db, [doctorId], { activeOnly: !all });
    return res.json(map.get(doctorId));
  });

  r.get('/:id', optionalAuth, async (req, res) => {
    const c = await getChamber(ctx.db, toId(req.params.id));
    if (!(await visible(req.user, c.doctor_id))) throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'Chamber not found');
    res.json(c);
  });

  // {hospital_id?, name?, address?, area?, room?, fee?}. The admin also sends doctor_id.
  r.post('/', owner, async (req, res) => {
    const body = req.body || {};
    const doctorId = req.user.role === 'doctor' ? req.user.doctor_id : toId(body.doctor_id, 'doctor_id');
    assertCanManageDoctor(req.user, doctorId);
    const doctor = await ctx.db('doctors').where({ id: doctorId }).first();
    if (!doctor) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    const fields = await chamberFields(ctx.db, body, { user: req.user });
    const [id] = await ctx.db('chambers').insert({ ...fields, doctor_id: doctorId, active: true, created_at: ctx.now() });
    res.status(201).json(await getChamber(ctx.db, id));
  });

  /** Refuses to switch off a chamber that still has patients booked. */
  async function assertNoFutureBookings(chamberId) {
    const n = await ctx.db('appointments')
      .where({ chamber_id: chamberId })
      .where('date', '>=', todayIn(ctx.tz, ctx.now()))
      .whereIn('status', ['booked', 'waiting', 'in_progress'])
      .count({ n: '*' })
      .first();
    if (Number(n.n) > 0) {
      throw new HttpError(409, 'CHAMBER_HAS_BOOKINGS',
        `${n.n} patient(s) are booked in this chamber. Add a leave for those days first, or wait until they are seen.`);
    }
  }

  async function ownedChamber(req) {
    const c = await getChamberRow(ctx.db, toId(req.params.id));
    assertCanManageDoctor(req.user, c.doctor_id);
    return c;
  }

  r.put('/:id', owner, async (req, res) => {
    const c = await ownedChamber(req);
    const body = req.body || {};
    const fields = await chamberFields(ctx.db, body, { partial: true, user: req.user });
    if (body.active !== undefined) {
      fields.active = !!body.active;
      if (!fields.active && c.active) await assertNoFutureBookings(c.id);
    }
    if (Object.keys(fields).length) await ctx.db('chambers').where({ id: c.id }).update(fields);
    res.json(await getChamber(ctx.db, c.id, { activeOnly: false }));
  });

  // Switches the chamber off. Its old bookings stay in history.
  r.delete('/:id', owner, async (req, res) => {
    const c = await ownedChamber(req);
    await assertNoFutureBookings(c.id);
    await ctx.db('chambers').where({ id: c.id }).update({ active: false });
    res.json(formatChamber({ ...(await chamberQuery(ctx.db).where('c.id', c.id).first()) }));
  });

  // Replaces the chamber's weekly schedule: [{day_of_week, start_time, end_time, max_patients}].
  r.put('/:id/schedules', owner, async (req, res) => {
    const c = await ownedChamber(req);
    const items = Array.isArray(req.body) ? req.body : req.body && req.body.schedules;
    res.json(await saveSchedules(ctx.db, c.id, items));
  });

  return r;
};
