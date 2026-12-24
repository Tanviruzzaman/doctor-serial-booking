// F10: OTP login and sign-up. See src/services/otp.js.
const express = require('express');
const { signToken } = require('../middleware/auth');
const { publicUser } = require('./auth');
const otp = require('../services/otp');

module.exports = function otpRoutes(ctx) {
  const r = express.Router();

  // {phone, purpose: login | register} -> {sent, expires_in, dev_code (test mode only)}
  r.post('/send', async (req, res) => {
    res.json(await otp.sendCode(ctx, req.body || {}));
  });

  // {phone, code} -> {token, user}
  r.post('/login', async (req, res) => {
    const user = await otp.login(ctx, req.body || {});
    if (user.role === 'doctor') {
      const doc = await ctx.db('doctors').where({ user_id: user.id }).first();
      user.doctor_id = doc ? doc.id : null;
      user.doctor_status = doc ? doc.status : null;
    }
    res.json({ token: signToken(ctx, user), user: publicUser(user) });
  });

  // {name, phone, code} -> {token, user}: a new patient account without a password
  r.post('/register', async (req, res) => {
    const user = await otp.register(ctx, req.body || {});
    res.status(201).json({ token: signToken(ctx, user), user: publicUser(user) });
  });

  return r;
};
