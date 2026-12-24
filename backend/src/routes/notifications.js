// In-app alerts (F14): the same messages that go out by SMS, for the logged-in user.
const express = require('express');
const { toId, toIso } = require('../lib/util');

function format(n) {
  return {
    id: n.id, type: n.type, body: n.body, appointment_id: n.appointment_id,
    sms: n.channel === 'sms' ? n.status : null, created_at: toIso(n.created_at), read: !!n.read_at,
  };
}

module.exports = function notificationRoutes(ctx, { requireAuth }) {
  const r = express.Router();
  r.use(requireAuth());

  r.get('/', async (req, res) => {
    const rows = await ctx.db('notifications').where({ user_id: req.user.id }).orderBy('id', 'desc').limit(30);
    const unread = await ctx.db('notifications').where({ user_id: req.user.id }).whereNull('read_at').count({ n: '*' }).first();
    res.json({ unread: Number(unread.n), items: rows.map(format) });
  });

  r.post('/read-all', async (req, res) => {
    await ctx.db('notifications').where({ user_id: req.user.id }).whereNull('read_at').update({ read_at: ctx.now() });
    res.json({ ok: true });
  });

  r.post('/:id/read', async (req, res) => {
    await ctx.db('notifications').where({ id: toId(req.params.id), user_id: req.user.id }).update({ read_at: ctx.now() });
    res.json({ ok: true });
  });

  return r;
};
