// F8: a doctor's own assistants. See src/services/staff.js.
const express = require('express');
const { toId } = require('../lib/util');
const { signToken } = require('../middleware/auth');
const { publicUser } = require('./auth');
const staff = require('../services/staff');

module.exports = function staffRoutes(ctx, { requireAuth }) {
  const r = express.Router();
  const doctor = requireAuth('doctor');

  r.get('/', doctor, async (req, res) => {
    res.json(await staff.list(ctx, req.user.doctor_id));
  });

  // {name, phone} -> {invite, code}. The code is shown only now: give it to the assistant in person.
  r.post('/invites', doctor, async (req, res) => {
    res.status(201).json(await staff.invite(ctx, { user: req.user, body: req.body || {} }));
  });

  r.post('/invites/:id/code', doctor, async (req, res) => {
    res.json(await staff.renewCode(ctx, { user: req.user, inviteId: toId(req.params.id) }));
  });

  r.delete('/invites/:id', doctor, async (req, res) => {
    await staff.cancelInvite(ctx, { user: req.user, inviteId: toId(req.params.id) });
    res.json({ cancelled: Number(req.params.id) });
  });

  // The assistant joins: {phone, code, password, name (new accounts)}. Returns a login token.
  r.post('/join', async (req, res) => {
    const user = await staff.join(ctx, req.body || {});
    res.status(201).json({ token: signToken(ctx, user), user: publicUser(user) });
  });

  r.delete('/:userId', doctor, async (req, res) => {
    await staff.remove(ctx, { user: req.user, staffUserId: toId(req.params.userId) });
    res.json({ removed: Number(req.params.userId) });
  });

  return r;
};
