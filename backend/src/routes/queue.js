const express = require('express');
const { HttpError, isValidDate, todayIn, toId } = require('../lib/util');
const { assertCanManageDoctor } = require('../middleware/auth');
const queue = require('../services/queue');

module.exports = function queueRoutes(ctx, { requireAuth, optionalAuth }) {
  const r = express.Router();

  function dateParam(req) {
    const date = req.query.date || todayIn(ctx.tz, ctx.now());
    if (!isValidDate(date)) throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    return date;
  }

  // Public live queue. With a patient's token it also returns their place and estimated wait.
  r.get('/:doctorId', optionalAuth, async (req, res) => {
    res.json(await queue.queueView(ctx, {
      doctorId: toId(req.params.doctorId),
      date: dateParam(req),
      user: req.user,
    }));
  });

  const staff = requireAuth('staff', 'doctor', 'admin');

  r.get('/:doctorId/list', staff, async (req, res) => {
    const doctorId = toId(req.params.doctorId);
    assertCanManageDoctor(req.user, doctorId);
    res.json(await queue.queueList(ctx, { doctorId, date: dateParam(req) }));
  });

  r.post('/:doctorId/next', staff, async (req, res) => {
    const doctorId = toId(req.params.doctorId);
    assertCanManageDoctor(req.user, doctorId);
    res.json(await queue.callNext(ctx, { doctorId }));
  });

  r.post('/:doctorId/pause', staff, async (req, res) => {
    const doctorId = toId(req.params.doctorId);
    assertCanManageDoctor(req.user, doctorId);
    const paused = req.body && req.body.paused;
    if (typeof paused !== 'boolean') throw new HttpError(400, 'INVALID_FIELD', 'paused must be true or false');
    res.json(await queue.setPaused(ctx, { doctorId, paused }));
  });

  // "Doctor running late": {minutes: 30, note?}. 0 clears it. Pressing Next also clears it.
  r.post('/:doctorId/delay', staff, async (req, res) => {
    const doctorId = toId(req.params.doctorId);
    assertCanManageDoctor(req.user, doctorId);
    const body = req.body || {};
    res.json(await queue.setDelay(ctx, { doctorId, minutes: Number(body.minutes), note: body.note }));
  });

  // Chamber settings: {require_checkin: true/false}.
  r.post('/:doctorId/settings', staff, async (req, res) => {
    const doctorId = toId(req.params.doctorId);
    assertCanManageDoctor(req.user, doctorId);
    const value = req.body && req.body.require_checkin;
    if (typeof value !== 'boolean') throw new HttpError(400, 'INVALID_FIELD', 'require_checkin must be true or false');
    res.json(await queue.setRequireCheckin(ctx, { doctorId, requireCheckin: value }));
  });

  return r;
};
