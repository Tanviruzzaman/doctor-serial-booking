const express = require('express');
const cors = require('cors');
const { HttpError } = require('./lib/util');
const { makeAuth } = require('./middleware/auth');

/**
 * ctx = { db, jwtSecret, jwtExpiresIn, tz, maxBookingDaysAhead, now, sms, showTestCodes }
 * `now` is a function so tests can control the clock. `sms` comes from src/providers/sms.js
 * (test mode by default); showTestCodes puts OTP codes in the answer while in test mode.
 */
function createApp(ctx) {
  if (!ctx.sms) ctx.sms = require('./providers/sms').createSms({ provider: 'console' });
  const app = express();
  const auth = makeAuth(ctx);

  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  app.use('/api', require('./routes/auth')(ctx, auth));
  app.use('/api/doctors', require('./routes/doctors')(ctx, auth));
  app.use('/api/chambers', require('./routes/chambers')(ctx, auth));
  app.use('/api/hospitals', require('./routes/hospitals')(ctx, auth));
  app.use('/api/staff', require('./routes/staff')(ctx, auth));
  app.use('/api/otp', require('./routes/otp')(ctx, auth));
  app.use('/api/notifications', require('./routes/notifications')(ctx, auth));
  app.get('/api/sms-mode', (_req, res) => res.json({ test_mode: !!ctx.sms.testMode, provider: ctx.sms.name }));
  app.get('/api/stats', async (_req, res) => {
    const [d, h, b] = await Promise.all([
      ctx.db('doctors').where({ active: true, status: 'approved' }).count({ n: '*' }).first(),
      ctx.db('hospitals').where({ status: 'approved' }).count({ n: '*' }).first(),
      ctx.db('appointments').whereNot('status', 'cancelled').count({ n: '*' }).first(),
    ]);
    res.json({ doctors: Number(d.n), hospitals: Number(h.n), bookings: Number(b.n) });
  });
  app.use('/api', require('./routes/appointments')(ctx, auth));
  app.use('/api/queue', require('./routes/queue')(ctx, auth));
  app.use('/api/admin', require('./routes/admin')(ctx, auth));
  app.get('/api/reports', auth.requireAuth('admin'), require('./routes/admin').reports(ctx));

  app.use('/api', (_req, _res) => {
    throw new HttpError(404, 'NOT_FOUND', 'No such endpoint');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.code, message: err.message, ...(err.details || {}) });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'MALFORMED_JSON', message: 'The body is not valid JSON' });
    }
    if (err.code === 'ER_DUP_ENTRY' || err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'CONFLICT', message: 'Please try again' });
    }
    console.error(err);
    return res.status(500).json({ error: 'SERVER_ERROR', message: 'Something went wrong' });
  });

  return app;
}

module.exports = { createApp };
