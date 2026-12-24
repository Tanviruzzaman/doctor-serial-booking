const config = require('./config');
const { createDb } = require('./db');
const { createApp } = require('./app');

const db = createDb();
const app = createApp({
  db,
  jwtSecret: config.jwtSecret,
  jwtExpiresIn: config.jwtExpiresIn,
  tz: config.tz,
  maxBookingDaysAhead: config.maxBookingDaysAhead,
  now: () => new Date(),
});

if (config.jwtSecret === 'dev-only-secret') {
  console.warn('JWT_SECRET is not set: using a development secret. Set it in .env before going online.');
}

db.raw('SELECT 1')
  .then(() => {
    app.listen(config.port, config.host, () => {
      console.log(`API running on http://localhost:${config.port}/api (listening on ${config.host})`);
    });
  })
  .catch((err) => {
    console.error(`Cannot reach MySQL at ${config.db.host}:${config.db.port}: ${err.message}`);
    console.error('Start MySQL, check .env, then run: npm run setup');
    process.exit(1);
  });
