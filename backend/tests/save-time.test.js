// Tests for F1–F4 (docs/SAAS-FEATURE-PLAN.md): expected time, check-in with skip and rejoin,
// running late, and leave. Dr. Rahim sits 17:00–21:00 Dhaka time (11:00–15:00 UTC), not on Friday.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const TODAY = '2026-12-23'; // Wednesday
const THURSDAY = '2026-12-24';

async function rahimId() {
  return (await t.api.get('/api/doctors?q=Rahim')).body[0].id;
}

async function newPatient(n) {
  const phone = `0191${String(n).padStart(7, '0')}`;
  const res = await t.api.post('/api/register').send({ name: `P${n}`, phone, password: 'secret1' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { Authorization: `Bearer ${res.body.token}` };
}

async function bookMany(id, count, date = TODAY) {
  const ps = [];
  for (let i = 1; i <= count; i += 1) {
    const p = await newPatient(i);
    const res = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    ps.push({ auth: p, appt: res.body });
  }
  return ps;
}

test('F1: expected time at booking, and leave home by', async () => {
  t.clock.set('2026-12-23T08:00:00Z'); // 2 PM in Dhaka, before the 5 PM session
  const id = await rahimId();

  const before = await t.api.get(`/api/doctors/${id}/slots?date=${TODAY}`);
  assert.equal(before.body.expected_at_if_booked_now, '2026-12-23T11:00:00.000Z');

  const ps = await bookMany(id, 3);
  assert.equal(ps[0].appt.expected_at, '2026-12-23T11:00:00.000Z'); // 5:00 PM
  assert.equal(ps[2].appt.expected_at, '2026-12-23T11:20:00.000Z'); // 2 patients x 10 min later

  const slots = await t.api.get(`/api/doctors/${id}/slots?date=${TODAY}`);
  assert.equal(slots.body.expected_at_if_booked_now, '2026-12-23T11:30:00.000Z');

  let view = await t.api.get(`/api/queue/${id}`).set(ps[2].auth);
  assert.equal(view.body.next_call_at, '2026-12-23T11:00:00.000Z');
  assert.equal(view.body.mine.expected_at, '2026-12-23T11:20:00.000Z');
  assert.equal(view.body.mine.travel_minutes, 30);
  assert.equal(view.body.mine.leave_by, '2026-12-23T10:40:00.000Z'); // 30 min travel + 10 min buffer

  const me = await t.api.put('/api/me').set(ps[2].auth).send({ travel_minutes: 60 });
  assert.equal(me.body.travel_minutes, 60);
  assert.equal((await t.api.put('/api/me').set(ps[2].auth).send({ travel_minutes: 999 })).status, 400);
  view = await t.api.get(`/api/queue/${id}`).set(ps[2].auth);
  assert.equal(view.body.mine.leave_by, '2026-12-23T10:10:00.000Z');

  // Once the queue runs, the expected time follows the real queue.
  t.clock.set('2026-12-23T11:10:00Z');
  const staff = (await t.login('01800000001', 'staff123')).auth;
  await t.api.post(`/api/queue/${id}/next`).set(staff); // calls #1 at 5:10 PM
  view = await t.api.get(`/api/queue/${id}`).set(ps[2].auth);
  assert.equal(view.body.mine.patients_before_you, 2);
  assert.equal(view.body.mine.expected_at, '2026-12-23T11:30:00.000Z');
  assert.equal(view.body.mine.booked_expected_at, '2026-12-23T11:20:00.000Z', 'the promised time is kept');

  // A future date starts at the session time, with the doctor's last measured average.
  const future = await t.api.post('/api/appointments').set(ps[0].auth).send({ doctor_id: id, date: THURSDAY });
  assert.equal(future.body.expected_at, '2026-12-24T11:00:00.000Z');
});

test('F2: check-in, skip and rejoin', async () => {
  const id = await rahimId();
  const staff = (await t.login('01800000001', 'staff123')).auth;
  const ps = await bookMany(id, 5);

  const on = await t.api.post(`/api/queue/${id}/settings`).set(staff).send({ require_checkin: true });
  assert.equal(on.body.require_checkin, true);
  const code = on.body.checkin_code;
  assert.match(code, /^\d{4}$/);

  const wrong = await t.api.post(`/api/appointments/${ps[1].appt.id}/check-in`).set(ps[1].auth).send({ code: 'x' });
  assert.equal(wrong.body.error, 'WRONG_CODE');
  const ok = await t.api.post(`/api/appointments/${ps[1].appt.id}/check-in`).set(ps[1].auth).send({ code });
  assert.equal(ok.body.status, 'waiting');
  assert.ok(ok.body.checked_in_at);
  // Staff check patients in without a code.
  for (const p of ps.slice(2)) {
    assert.equal((await t.api.post(`/api/appointments/${p.appt.id}/check-in`).set(staff)).body.status, 'waiting');
  }
  // Someone else's booking: not found.
  assert.equal((await t.api.post(`/api/appointments/${ps[0].appt.id}/check-in`).set(ps[1].auth).send({ code })).status, 404);

  // #1 has not arrived: Next calls #2 and skips #1.
  let list = await t.api.post(`/api/queue/${id}/next`).set(staff);
  assert.equal(list.body.current_serial, 2);
  const one = list.body.appointments.find((a) => a.serial_no === 1);
  assert.equal(one.status, 'booked');
  assert.equal(one.skipped, true);

  let view = await t.api.get(`/api/queue/${id}`).set(ps[0].auth);
  assert.equal(view.body.mine.skipped, true);
  assert.equal(view.body.mine.can_check_in, true);
  assert.equal(view.body.waiting_count, 3, 'a skipped patient is not counted as waiting');

  // #1 arrives while #2 is with the doctor: called after 2 more patients (#3, #4), before #5.
  const back = await t.api.post(`/api/appointments/${ps[0].appt.id}/check-in`).set(ps[0].auth).send({ code });
  assert.equal(back.body.status, 'waiting');
  view = await t.api.get(`/api/queue/${id}`).set(ps[0].auth);
  assert.equal(view.body.mine.patients_before_you, 3); // #2 (with doctor), #3, #4
  view = await t.api.get(`/api/queue/${id}`).set(ps[4].auth);
  assert.equal(view.body.mine.patients_before_you, 4); // #2, #3, #4, #1

  list = await t.api.get(`/api/queue/${id}/list`).set(staff);
  assert.deepEqual(list.body.appointments.map((a) => a.serial_no), [2, 3, 4, 1, 5], 'the list is in call order');

  const order = [];
  for (let i = 0; i < 4; i += 1) {
    order.push((await t.api.post(`/api/queue/${id}/next`).set(staff)).body.current_serial);
  }
  assert.deepEqual(order, [3, 4, 1, 5]);

  // Check-in only on the day of the serial.
  const tomorrow = await t.api.post('/api/appointments').set(ps[0].auth).send({ doctor_id: id, date: THURSDAY });
  const early = await t.api.post(`/api/appointments/${tomorrow.body.id}/check-in`).set(staff);
  assert.equal(early.body.error, 'NOT_TODAY');

  // Staff of another doctor cannot change this chamber.
  const others = (await t.api.get('/api/doctors?q=Nasrin')).body[0].id;
  assert.equal((await t.api.post(`/api/queue/${others}/settings`).set(staff).send({ require_checkin: true })).status, 403);
  assert.equal((await t.api.post(`/api/queue/${id}/settings`).set(staff).send({ require_checkin: 'yes' })).status, 400);
});

test('F2: walk-ins are checked in; with check-in off nobody is skipped', async () => {
  const id = await rahimId();
  const staff = (await t.login('01800000001', 'staff123')).auth;
  await bookMany(id, 2);
  const w = await t.api.post('/api/walk-in').set(staff).send({ doctor_id: id, name: 'Karim Mia' });
  assert.equal(w.body.status, 'waiting');

  const list = await t.api.post(`/api/queue/${id}/next`).set(staff);
  assert.equal(list.body.require_checkin, false);
  assert.equal(list.body.current_serial, 1, 'with check-in off, Next calls #1 as before');
  assert.equal(list.body.appointments.some((a) => a.skipped), false);
});

test('F3: doctor running late moves every expected time', async () => {
  t.clock.set('2026-12-23T10:00:00Z'); // 4 PM in Dhaka
  const id = await rahimId();
  const staff = (await t.login('01800000001', 'staff123')).auth;
  const ps = await bookMany(id, 3);

  const bad = await t.api.post(`/api/queue/${id}/delay`).set(staff).send({ minutes: 500 });
  assert.equal(bad.status, 400);
  const late = await t.api.post(`/api/queue/${id}/delay`).set(staff).send({ minutes: 30, note: 'Stuck in traffic' });
  assert.equal(late.status, 200);
  assert.equal(late.body.delay.minutes, 30);
  // Said before the 5 PM start: the doctor comes at 5:30 PM.
  assert.equal(late.body.delay.until, '2026-12-23T11:30:00.000Z');

  let view = await t.api.get(`/api/queue/${id}`).set(ps[2].auth);
  assert.equal(view.body.delay.note, 'Stuck in traffic');
  assert.equal(view.body.next_call_at, '2026-12-23T11:30:00.000Z');
  assert.equal(view.body.mine.expected_at, '2026-12-23T11:50:00.000Z');

  const my = await t.api.get('/api/appointments/my').set(ps[2].auth);
  assert.equal(my.body[0].notice.type, 'late');
  assert.equal(my.body[0].notice.minutes, 30);

  // The doctor arrives; the first Next clears the notice.
  t.clock.set('2026-12-23T11:30:00Z');
  const next = await t.api.post(`/api/queue/${id}/next`).set(staff);
  assert.equal(next.body.delay, null);
  view = await t.api.get(`/api/queue/${id}`).set(ps[2].auth);
  assert.equal(view.body.delay, null);
  assert.equal((await t.api.get('/api/appointments/my').set(ps[2].auth)).body[0].notice, null);

  // Running late while the queue runs: counted from now.
  await t.api.post(`/api/queue/${id}/delay`).set(staff).send({ minutes: 15 });
  view = await t.api.get(`/api/queue/${id}`).set(ps[2].auth);
  assert.equal(view.body.delay.until, '2026-12-23T11:45:00.000Z');
  assert.equal(view.body.mine.estimated_wait_minutes, 2 * 10 + 15);
  const cleared = await t.api.post(`/api/queue/${id}/delay`).set(staff).send({ minutes: 0 });
  assert.equal(cleared.body.delay, null);

  const patient = ps[0].auth;
  assert.equal((await t.api.post(`/api/queue/${id}/delay`).set(patient).send({ minutes: 10 })).status, 403);
});

test('F4: leave cancels bookings and blocks new ones', async () => {
  const id = await rahimId();
  const doctor = (await t.login('01711111111', 'doctor123')).auth;
  const ps = await bookMany(id, 2, THURSDAY);
  const todayBooking = await t.api.post('/api/appointments').set(ps[0].auth).send({ doctor_id: id, date: TODAY });

  const past = await t.api.post(`/api/doctors/${id}/leaves`).set(doctor).send({ from_date: '2026-12-20' });
  assert.equal(past.body.error, 'DATE_IN_PAST');
  const reversed = await t.api.post(`/api/doctors/${id}/leaves`).set(doctor)
    .send({ from_date: '2026-12-26', to_date: THURSDAY });
  assert.equal(reversed.status, 400);

  const leave = await t.api.post(`/api/doctors/${id}/leaves`).set(doctor)
    .send({ from_date: THURSDAY, to_date: '2026-12-26', reason: 'Conference in Dhaka' });
  assert.equal(leave.status, 201);
  assert.equal(leave.body.cancelled_bookings, 2);

  const my = (await t.api.get('/api/appointments/my').set(ps[1].auth)).body;
  assert.equal(my[0].status, 'cancelled');
  assert.equal(my[0].cancel_reason, 'doctor_leave');
  assert.equal(my[0].notice.type, 'leave');
  const mine0 = (await t.api.get('/api/appointments/my').set(ps[0].auth)).body;
  assert.equal(mine0.find((a) => a.date === TODAY).status, 'booked', 'other days are not touched');
  assert.equal(todayBooking.status, 201);

  const p = await newPatient(9);
  const blocked = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: THURSDAY });
  assert.equal(blocked.body.error, 'ON_LEAVE');
  const slots = await t.api.get(`/api/doctors/${id}/slots?date=${THURSDAY}`);
  assert.equal(slots.body.reason, 'ON_LEAVE');
  assert.equal(slots.body.leave.reason, 'Conference in Dhaka');

  const detail = await t.api.get(`/api/doctors/${id}`);
  assert.equal(detail.body.leaves.length, 1);
  assert.equal(detail.body.leaves[0].from_date, THURSDAY);
  const view = await t.api.get(`/api/queue/${id}?date=${THURSDAY}`);
  assert.equal(view.body.leave.to_date, '2026-12-26');

  const others = (await t.api.get('/api/doctors?q=Nasrin')).body[0].id;
  assert.equal((await t.api.post(`/api/doctors/${others}/leaves`).set(doctor).send({ from_date: THURSDAY })).status, 403);

  const del = await t.api.delete(`/api/doctors/${id}/leaves/${leave.body.leave.id}`).set(doctor);
  assert.equal(del.status, 204);
  const again = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: THURSDAY });
  assert.equal(again.status, 201);
  assert.equal(again.body.serial_no, 3, 'cancelled serials are not reused');
});
