const path = require('node:path');
const knex = require('knex');
const request = require('supertest');
const { createApp } = require('../src/app');

/**
 * A fresh app on an in-memory SQLite database with the real migrations and the demo seed.
 * The clock is controlled by the test: clock.set('2026-12-23T11:00:00Z').
 */
async function setup() {
  const db = knex({
    client: 'better-sqlite3',
    connection: { filename: ':memory:' },
    useNullAsDefault: true,
    pool: { min: 1, max: 1 },
    migrations: { directory: path.join(__dirname, '..', 'migrations') },
    seeds: { directory: path.join(__dirname, '..', 'seeds') },
  });
  await db.migrate.latest();
  await db.seed.run();

  let current = new Date('2026-12-23T11:00:00Z'); // Wednesday, 5 PM in Dhaka
  const clock = {
    set: (iso) => { current = new Date(iso); },
    addMinutes: (m) => { current = new Date(current.getTime() + m * 60000); },
  };
  // A fake SMS gateway: records what would be sent; set sms.fail = true to make it fail.
  const sms = {
    name: 'console', testMode: true, fail: false, sent: [],
    async send(phone, text) {
      if (sms.fail) throw new Error('gateway down');
      sms.sent.push({ phone, text });
      return { id: String(sms.sent.length) };
    },
  };
  const ctx = {
    db,
    jwtSecret: 'test-secret',
    jwtExpiresIn: '1h',
    tz: 'Asia/Dhaka',
    maxBookingDaysAhead: 30,
    now: () => current,
    sms,
    showTestCodes: true,
  };
  const app = createApp(ctx);
  const api = request(app);

  async function login(phone, password) {
    const res = await api.post('/api/login').send({ phone, password });
    if (res.status !== 200) throw new Error(`login ${phone} failed: ${res.status} ${JSON.stringify(res.body)}`);
    return { token: res.body.token, user: res.body.user, auth: { Authorization: `Bearer ${res.body.token}` } };
  }

  return { db, api, clock, login, ctx, sms, close: () => db.destroy() };
}

module.exports = { setup };
