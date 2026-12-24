const express = require('express');
const { HttpError, PHONE_RE, isValidDate, requireFields, toId, todayIn } = require('../lib/util');
const { assertCanManageDoctor } = require('../middleware/auth');
const queue = require('../services/queue');
const { resolveChamber } = require('../services/chambers');

module.exports = function appointmentRoutes(ctx, { requireAuth }) {
  const r = express.Router();

  // Book {chamber_id, date}. Older clients send {doctor_id, date}: the doctor's chamber for that day is used.
  r.post('/appointments', requireAuth('patient'), async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['date']);
    if (!body.doctor_id && !body.chamber_id) throw new HttpError(400, 'MISSING_FIELD', 'chamber_id is required');
    if (!isValidDate(body.date)) throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    const chamber = await resolveChamber(ctx, {
      doctorId: body.doctor_id ? toId(body.doctor_id, 'doctor_id') : undefined,
      chamberId: body.chamber_id,
      date: body.date,
    });
    const appt = await queue.book(ctx, { patientId: req.user.id, chamber, date: body.date });
    res.status(201).json(appt);
  });

  // My bookings, each with a notice when the doctor is running late (F3) or on leave (F4).
  r.get('/appointments/my', requireAuth('patient'), async (req, res) => {
    const today = todayIn(ctx.tz, ctx.now());
    const rows = await ctx.db('appointments as a')
      .join('doctors as d', 'd.id', 'a.doctor_id')
      .join('users as du', 'du.id', 'd.user_id')
      .leftJoin('chambers as c', 'c.id', 'a.chamber_id')
      .leftJoin('queue_status as q', function joinQueue() {
        this.on('q.chamber_id', '=', 'a.chamber_id').andOn('q.date', '=', 'a.date');
      })
      .select('a.*', 'du.name as doctor_name', 'd.specialty', 'c.name as chamber', 'c.room as chamber_room',
        'q.delay_minutes', 'q.delay_note')
      .where('a.patient_id', req.user.id)
      .orderBy([{ column: 'a.date', order: 'desc' }, { column: 'a.serial_no', order: 'asc' }]);
    res.json(rows.map((row) => {
      const a = queue.formatAppointment(row);
      let notice = null;
      if (a.cancel_reason === 'doctor_leave') {
        notice = { type: 'leave', text: 'The doctor is on leave on this date. Please book another day.' };
      } else if (a.date === today && Number(row.delay_minutes) > 0 && ['booked', 'waiting'].includes(a.status)) {
        notice = {
          type: 'late',
          minutes: Number(row.delay_minutes),
          text: `The doctor is running about ${Number(row.delay_minutes)} minutes late.${row.delay_note ? ` ${row.delay_note}` : ''}`,
        };
      }
      return { ...a, notice };
    }));
  });

  // Check in on arrival (F2). A patient sends {code} from the desk; staff need no code.
  r.post('/appointments/:id/check-in', requireAuth('patient', 'staff', 'doctor', 'admin'), async (req, res) => {
    res.json(await queue.checkIn(ctx, {
      appointmentId: toId(req.params.id),
      user: req.user,
      code: req.body && req.body.code,
      assertCanManage: assertCanManageDoctor,
    }));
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

  r.post('/walk-in', requireAuth('staff', 'doctor', 'admin'), async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['doctor_id', 'name']);
    const doctorId = toId(body.doctor_id, 'doctor_id');
    assertCanManageDoctor(req.user, doctorId);
    const chamber = await resolveChamber(ctx, { doctorId, chamberId: body.chamber_id, date: todayIn(ctx.tz, ctx.now()) });
    const name = String(body.name).trim();
    const phone = body.phone ? String(body.phone).trim() : null;
    if (!name || name.length > 100) throw new HttpError(400, 'INVALID_FIELD', 'Name is not valid');
    if (phone && !PHONE_RE.test(phone)) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number');
    res.status(201).json(await queue.addWalkIn(ctx, { chamber, name, phone }));
  });

  return r;
};
