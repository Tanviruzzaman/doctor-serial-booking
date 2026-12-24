const express = require('express');
const bcrypt = require('bcryptjs');
const { HttpError, PHONE_RE, requireFields, toIso } = require('../lib/util');
const { signToken } = require('../middleware/auth');

function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    phone: u.phone,
    role: u.role,
    doctor_id: u.doctor_id ?? null,
    // For doctors: pending, approved or rejected (F6). Patients see only approved doctors.
    ...(u.role === 'doctor' ? { doctor_status: u.doctor_status ?? null } : {}),
  };
}

module.exports = function authRoutes(ctx, { requireAuth }) {
  const r = express.Router();

  r.post('/register', async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['name', 'phone', 'password']);
    const name = String(body.name).trim();
    const phone = String(body.phone).trim();
    const password = String(body.password);
    if (!name || name.length > 100) throw new HttpError(400, 'INVALID_FIELD', 'Name is not valid');
    if (!PHONE_RE.test(phone)) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number like 01712345678');
    if (password.length < 6) throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 6 characters');
    if (await ctx.db('users').where({ phone }).first()) {
      throw new HttpError(409, 'PHONE_TAKEN', 'This phone number already has an account');
    }
    // Self-registration always makes a patient; other roles are created by the admin.
    const [id] = await ctx.db('users').insert({
      name,
      phone,
      password: await bcrypt.hash(password, 10),
      role: 'patient',
      created_at: ctx.now(),
    });
    const user = await ctx.db('users').where({ id }).first();
    res.status(201).json({ token: signToken(ctx, user), user: publicUser(user) });
  });

  r.post('/login', async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['phone', 'password']);
    const user = await ctx.db('users').where({ phone: String(body.phone).trim() }).first();
    const ok = user && (await bcrypt.compare(String(body.password), user.password));
    if (!ok) throw new HttpError(401, 'BAD_LOGIN', 'Wrong phone number or password');
    if (user.role === 'doctor') {
      const doc = await ctx.db('doctors').where({ user_id: user.id }).first();
      user.doctor_id = doc ? doc.id : null;
      user.doctor_status = doc ? doc.status : null;
    }
    res.json({ token: signToken(ctx, user), user: publicUser(user) });
  });

  r.get('/me', requireAuth(), async (req, res) => {
    const row = await ctx.db('users').where({ id: req.user.id }).first();
    res.json({ ...publicUser(req.user), travel_minutes: row.travel_minutes, created_at: toIso(row.created_at) });
  });

  // The patient's travel time to the chamber, used for "leave home by" (F1).
  r.put('/me', requireAuth(), async (req, res) => {
    const minutes = Number(req.body && req.body.travel_minutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 300) {
      throw new HttpError(400, 'INVALID_FIELD', 'travel_minutes must be 0-300');
    }
    await ctx.db('users').where({ id: req.user.id }).update({ travel_minutes: minutes });
    const row = await ctx.db('users').where({ id: req.user.id }).first();
    res.json({ ...publicUser(row), travel_minutes: row.travel_minutes, created_at: toIso(row.created_at) });
  });

  return r;
};

module.exports.publicUser = publicUser;
