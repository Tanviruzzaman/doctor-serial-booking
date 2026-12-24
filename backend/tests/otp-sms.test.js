// F10 (OTP login) and F14 (SMS alerts through the outbox), with a fake SMS gateway (t.sms).
// Today is Wednesday 2026-12-23, 5 PM in Dhaka. Dr. Rahim sits 17:00–21:00, not on Friday.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const notify = require('../src/services/notify');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const TODAY = '2026-12-23';
const THURSDAY = '2026-12-24';
const sendOtp = (phone, purpose = 'login') => t.api.post('/api/otp/send').send({ phone, purpose });

async function rahimId() {
  return (await t.api.get('/api/doctors?q=Rahim')).body[0].id;
}

async function bookMany(id, count, date = TODAY, from = 1) {
  const ps = [];
  for (let i = from; i < from + count; i += 1) {
    const phone = `0191${String(i).padStart(7, '0')}`;
    const reg = await t.api.post('/api/register').send({ name: `P${i}`, phone, password: 'secret1' });
    const auth = { Authorization: `Bearer ${reg.body.token}` };
    const res = await t.api.post('/api/appointments').set(auth).send({ doctor_id: id, date });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    ps.push({ auth, phone, appt: res.body });
  }
  return ps;
}

const types = async (appointmentId) => t.db('notifications').where({ appointment_id: appointmentId }).orderBy('id').pluck('type');

test('log in with an SMS code: limits, wrong tries, one use only', async () => {
  assert.equal((await sendOtp('01999999999')).body.error, 'NO_ACCOUNT');
  assert.equal((await sendOtp('123')).body.error, 'INVALID_PHONE');

  const sent = await sendOtp('01900000001');
  assert.equal(sent.status, 200);
  const code = sent.body.dev_code;
  assert.match(code, /^\d{6}$/);
  assert.equal(t.sms.sent.length, 1);
  assert.ok(t.sms.sent[0].text.includes(code));
  assert.equal(t.sms.sent[0].phone, '01900000001');
  // The code is never stored as plain text.
  const rows = await t.db('otp_codes').select('code_hash');
  assert.ok(rows.every((r) => !r.code_hash.includes(code)));
  assert.equal(await t.db('notifications').where('body', 'like', `%${code}%`).first(), undefined);

  assert.equal((await sendOtp('01900000001')).body.error, 'WAIT'); // 60 seconds between codes
  assert.equal((await t.api.post('/api/otp/login').send({ phone: '01900000001', code: code === '111111' ? '222222' : '111111' })).body.error, 'BAD_CODE');
  const ok = await t.api.post('/api/otp/login').send({ phone: '01900000001', code });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.name, 'Patient One');
  assert.ok(ok.body.token);
  assert.ok((await t.db('users').where({ phone: '01900000001' }).first()).phone_verified_at);
  assert.equal((await t.api.post('/api/otp/login').send({ phone: '01900000001', code })).body.error, 'BAD_CODE'); // used

  // Five wrong tries end a code.
  t.clock.addMinutes(2);
  const second = (await sendOtp('01900000001')).body.dev_code;
  for (let i = 0; i < 5; i += 1) await t.api.post('/api/otp/login').send({ phone: '01900000001', code: second === '000000' ? '000001' : '000000' });
  assert.equal((await t.api.post('/api/otp/login').send({ phone: '01900000001', code: second })).body.error, 'BAD_CODE');

  // Expired after 5 minutes; at most 3 codes an hour.
  t.clock.addMinutes(2);
  const third = (await sendOtp('01900000001')).body.dev_code;
  t.clock.addMinutes(6);
  assert.equal((await t.api.post('/api/otp/login').send({ phone: '01900000001', code: third })).body.error, 'BAD_CODE');
  assert.equal((await sendOtp('01900000001')).body.error, 'TOO_MANY_CODES');
  t.clock.addMinutes(60);
  assert.equal((await sendOtp('01900000001')).status, 200);
});

test('sign up with an SMS code, no password', async () => {
  assert.equal((await sendOtp('01900000001', 'register')).body.error, 'PHONE_TAKEN');
  const code = (await sendOtp('01912312312', 'register')).body.dev_code;
  assert.equal((await t.api.post('/api/otp/register').send({ phone: '01912312312', code })).body.error, 'MISSING_FIELD');
  const res = await t.api.post('/api/otp/register').send({ phone: '01912312312', code, name: 'Karim' });
  assert.equal(res.status, 201);
  assert.equal(res.body.user.role, 'patient');
  // No password was set, so password login doesn't work; the next login is by code.
  assert.equal((await t.api.post('/api/login').send({ phone: '01912312312', password: '' })).status, 400);
  assert.equal((await t.api.post('/api/login').send({ phone: '01912312312', password: 'anything' })).status, 401);
});

test('alerts: booked, you are next, 3 before you, running late, leave; in-app list', async () => {
  const id = await rahimId();
  const staff = (await t.login('01800000001', 'staff123')).auth;
  const ps = await bookMany(id, 6);

  // "Booked" waits in the outbox until the worker sends it.
  assert.deepEqual(await types(ps[0].appt.id), ['booked']);
  assert.equal(t.sms.sent.length, 0);
  assert.equal(await notify.sendDue(t.ctx), 6);
  const first = t.sms.sent.find((m) => m.phone === ps[0].phone);
  assert.match(first.text, /সিরিয়াল #1 নিশ্চিত: Dr\. Abdur Rahim/);
  assert.match(first.text, /আনুমানিক \d{1,2}:\d{2} PM/);

  // Next calls #1: #2 is next, #5 has 3 patients before them.
  await t.api.post(`/api/queue/${id}/next`).set(staff);
  assert.deepEqual(await types(ps[1].appt.id), ['booked', 'next']);
  assert.deepEqual(await types(ps[4].appt.id), ['booked', 'ahead3']);
  assert.deepEqual(await types(ps[2].appt.id), ['booked']);
  // Next again: #3 is next, #6 is 4th; #2 is not told twice.
  await t.api.post(`/api/queue/${id}/next`).set(staff);
  assert.deepEqual(await types(ps[2].appt.id), ['booked', 'next']);
  assert.deepEqual(await types(ps[5].appt.id), ['booked', 'ahead3']);
  assert.deepEqual(await types(ps[1].appt.id), ['booked', 'next']);

  // Running 30 minutes late: everyone still waiting, with their new time.
  await t.api.post(`/api/queue/${id}/delay`).set(staff).send({ minutes: 30 });
  assert.deepEqual(await types(ps[5].appt.id), ['booked', 'ahead3', 'late']);
  assert.deepEqual(await types(ps[1].appt.id), ['booked', 'next']); // already with the doctor
  const lateMsg = await t.db('notifications').where({ appointment_id: ps[5].appt.id, type: 'late' }).first();
  assert.match(lateMsg.body, /30 মিনিট দেরিতে/);

  // Leave tomorrow cancels a booking and tells the patient.
  const tomorrow = await t.api.post('/api/appointments').set(ps[0].auth).send({ doctor_id: id, date: THURSDAY });
  const doctor = (await t.login('01711111111', 'doctor123')).auth;
  await t.api.post(`/api/doctors/${id}/leaves`).set(doctor).send({ from_date: THURSDAY });
  assert.deepEqual(await types(tomorrow.body.id), ['booked', 'leave']);

  // The patient sees the same alerts in the app and website.
  const mine = await t.api.get('/api/notifications').set(ps[0].auth);
  assert.equal(mine.body.unread, 3); // booked today, booked tomorrow, leave
  assert.equal(mine.body.items[0].type, 'leave');
  await t.api.post('/api/notifications/read-all').set(ps[0].auth);
  assert.equal((await t.api.get('/api/notifications').set(ps[0].auth)).body.unread, 0);
});

test('a failing gateway is retried after 1, 5 and 15 minutes, then marked failed', async () => {
  const id = await rahimId();
  await bookMany(id, 1);
  const row = () => t.db('notifications').first();
  t.sms.fail = true;
  await notify.sendDue(t.ctx);
  assert.equal((await row()).tries, 1);
  assert.equal((await row()).status, 'pending');
  await notify.sendDue(t.ctx); // not due yet
  assert.equal((await row()).tries, 1);
  t.clock.addMinutes(1);
  await notify.sendDue(t.ctx);
  t.clock.addMinutes(5);
  await notify.sendDue(t.ctx);
  assert.equal((await row()).tries, 3);
  assert.equal((await row()).status, 'pending');
  t.clock.addMinutes(15);
  await notify.sendDue(t.ctx);
  assert.equal((await row()).status, 'failed');
  assert.equal((await row()).error, 'gateway down');

  // A gateway that works again sends new alerts at once.
  t.sms.fail = false;
  await bookMany(id, 2, TODAY, 10);
  assert.ok((await notify.sendDue(t.ctx)) >= 1);
});

test('morning reminder from 8 AM, once per booking', async () => {
  const id = await rahimId();
  const [p] = await bookMany(id, 1, THURSDAY);
  t.clock.set('2026-12-24T01:30:00Z'); // 7:30 AM in Dhaka: too early
  assert.equal(await notify.morningReminders(t.ctx), 0);
  t.clock.set('2026-12-24T02:30:00Z'); // 8:30 AM
  assert.equal(await notify.morningReminders(t.ctx), 1);
  await notify.morningReminders(t.ctx);
  assert.deepEqual(await types(p.appt.id), ['booked', 'reminder']);
});
