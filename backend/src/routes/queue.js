const express = require('express');
const { HttpError, isValidDate, todayIn, toId } = require('../lib/util');
const { assertCanManageDoctor } = require('../middleware/auth');
const queue = require('../services/queue');
const { resolveChamber } = require('../services/chambers');

// Every queue route takes the doctor in the path and the chamber as ?chamber_id= (or in the body).
// Without a chamber, the doctor's chamber for that day is used (see resolveChamber).
module.exports = function queueRoutes(ctx, { requireAuth, optionalAuth }) {
  const r = express.Router();

  function dateParam(req) {
    const date = req.query.date || todayIn(ctx.tz, ctx.now());
    if (!isValidDate(date)) throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    return date;
  }

  function chamberParam(req) {
    return req.query.chamber_id ?? (req.body && req.body.chamber_id);
  }

  // Public live queue. With a patient's token it also returns their place and estimated wait.
  r.get('/:doctorId', optionalAuth, async (req, res) => {
    const date = dateParam(req);
    const chamber = await resolveChamber(ctx, {
      doctorId: toId(req.params.doctorId),
      chamberId: chamberParam(req),
      date,
      patientId: req.user && req.user.role === 'patient' ? req.user.id : null,
    });
    res.json(await queue.queueView(ctx, { chamber, date, user: req.user }));
  });

  const staff = requireAuth('staff', 'doctor', 'admin');

  /** The chamber a staff request is about, after checking the user manages its doctor. */
  async function managedChamber(req, date) {
    const doctorId = toId(req.params.doctorId);
    assertCanManageDoctor(req.user, doctorId);
    return resolveChamber(ctx, { doctorId, chamberId: chamberParam(req), date });
  }

  r.get('/:doctorId/list', staff, async (req, res) => {
    const date = dateParam(req);
    res.json(await queue.queueList(ctx, { chamber: await managedChamber(req, date), date }));
  });

  r.post('/:doctorId/next', staff, async (req, res) => {
    const chamber = await managedChamber(req, todayIn(ctx.tz, ctx.now()));
    res.json(await queue.callNext(ctx, { chamber }));
  });

  r.post('/:doctorId/pause', staff, async (req, res) => {
    const paused = req.body && req.body.paused;
    if (typeof paused !== 'boolean') throw new HttpError(400, 'INVALID_FIELD', 'paused must be true or false');
    const chamber = await managedChamber(req, todayIn(ctx.tz, ctx.now()));
    res.json(await queue.setPaused(ctx, { chamber, paused }));
  });

  // "Doctor running late": {minutes: 30, note?}. 0 clears it. Pressing Next also clears it.
  r.post('/:doctorId/delay', staff, async (req, res) => {
    const body = req.body || {};
    const chamber = await managedChamber(req, todayIn(ctx.tz, ctx.now()));
    res.json(await queue.setDelay(ctx, { chamber, minutes: Number(body.minutes), note: body.note }));
  });

  // Chamber settings: {require_checkin: true/false}.
  r.post('/:doctorId/settings', staff, async (req, res) => {
    const value = req.body && req.body.require_checkin;
    if (typeof value !== 'boolean') throw new HttpError(400, 'INVALID_FIELD', 'require_checkin must be true or false');
    const chamber = await managedChamber(req, todayIn(ctx.tz, ctx.now()));
    res.json(await queue.setRequireCheckin(ctx, { chamber, requireCheckin: value }));
  });

  return r;
};
