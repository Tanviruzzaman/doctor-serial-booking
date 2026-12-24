const config = require('./config');
const { createDb } = require('./db');
const { createApp } = require('./app');
const { createSms } = require('./providers/sms');
const { startWorker } = require('./worker');

const db = createDb();
const sms = createSms(config.sms);
const ctx = {
  db,
  sms,
  // In test mode the OTP code is also shown on screen, so the project can be demonstrated without SMS.
  showTestCodes: sms.testMode && !config.production,
  jwtSecret: config.jwtSecret,
  jwtExpiresIn: config.jwtExpiresIn,
  tz: config.tz,
  maxBookingDaysAhead: config.maxBookingDaysAhead,
  now: () => new Date(),
};
const app = createApp(ctx);

if (config.jwtSecret === 'dev-only-secret') {
  console.warn('JWT_SECRET is not set: using a development secret. Set it in .env before going online.');
}

db.raw('SELECT 1')
  .then(() => {
    app.listen(config.port, config.host, () => {
      console.log(`API running on http://localhost:${config.port}/api (listening on ${config.host})`);
      console.log(sms.testMode
        ? 'SMS: test mode. Messages are printed here, not sent. Set SMS_PROVIDER in .env to send real SMS.'
        : `SMS: sending through ${sms.name}.`);
      startWorker(ctx);
    });
  })
  .catch((err) => {
    console.error(`Cannot reach MySQL at ${config.db.host}:${config.db.port}: ${err.message}`);
    console.error('Start MySQL, check .env, then run: npm run setup');
    process.exit(1);
  });
