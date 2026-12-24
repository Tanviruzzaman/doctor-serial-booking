const express = require('express');
const { HttpError, PHONE_RE, isValidDate, requireFields, toId } = require('../lib/util');
const { assertCanManageDoctor } = require('../middleware/auth');
const queue = require('../services/queue');

module.exports = function appointmentRoutes(ctx, { requireAuth }) {
  const r = express.Router();

  r.post('/appointments', requireAuth('patient'), async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['doctor_id', 'date']);
    if (!isValidDate(body.date)) throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    const appt = await queue.book(ctx, {
      patientId: req.user.id,
      doctorId: toId(body.doctor_id, 'doctor_id'),
      date: body.date,
    });
    res.status(201).json(appt);
  });

  r.get('/appointments/my', requireAuth('patient'), async (req, res) => {
    const rows = await ctx.db('appointments as a')
      .join('doctors as d', 'd.id', 'a.doctor_id')
      .join('users as du', 'du.id', 'd.user_id')
      .select('a.*', 'du.name as doctor_name', 'd.specialty', 'd.chamber')
      .where('a.patient_id', req.user.id)
      .orderBy([{ column: 'a.date', order: 'desc' }, { column: 'a.serial_no', order: 'asc' }]);
    res.json(rows.map(queue.formatAppointment));
  });

  r.delete('/appointments/:id', requireAuth('patient'), async (req, res) => {
    res.json(await queue.cancel(ctx, { appointmentId: toId(req.params.id), patientId: req.user.id }));
  });

  const staff = requireAuth('staff', 'doctor', 'admin');

  r.post('/appointments/:id/no-show', staff, async (req, res) => {
    res.json(await queue.mark(ctx, {
      appointmentId: toId(req.params.id),
      status: 'no_show',
      user: req.user,
      assertCanManage: assertCanManageDoctor,
    }));
  });

  r.post('/appointments/:id/done', staff, async (req, res) => {
    res.json(await queue.mark(ctx, {
      appointmentId: toId(req.params.id),
      status: 'done',
      user: req.user,
      assertCanManage: assertCanManageDoctor,
    }));
  });

  r.post('/walk-in', requireAuth('staff', 'admin'), async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['doctor_id', 'name']);
    const doctorId = toId(body.doctor_id, 'doctor_id');
    assertCanManageDoctor(req.user, doctorId);
    const name = String(body.name).trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    if (!name || name.length > 100) throw new HttpError(400, 'INVALID_FIELD', 'Name is not valid');
    if (phone && !PHONE_RE.test(phone)) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number');
    res.status(201).json(await queue.addWalkIn(ctx, { doctorId, name, phone }));
  });

  return r;
};
