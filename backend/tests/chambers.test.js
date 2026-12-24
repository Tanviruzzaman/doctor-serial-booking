// F5 (docs/SAAS-FEATURE-PLAN.md): several chambers per doctor.
// Demo: Dr. Mahmudul Hasan sits at Padma General Hospital 10:00–13:00 Sat–Wed,
// and at Nobanno Diagnostic 18:00–21:00 on Thursday and Friday (Room 204).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const WEDNESDAY = '2026-12-23'; // "today" in the tests
const THURSDAY = '2026-12-24';
const FRIDAY = '2026-12-25';

async function hasan() {
  return (await t.api.get('/api/doctors?q=Mahmudul')).body[0];
}

async function newPatient(n) {
  const phone = `0192${String(n).padStart(7, '0')}`;
  const res = await t.api.post('/api/register').send({ name: `C${n}`, phone, password: 'secret1' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { Authorization: `Bearer ${res.body.token}` };
}

test('a doctor shows every chamber, and search finds them by any chamber', async () => {
  const d = await hasan();
  assert.deepEqual(d.chambers.map((c) => c.name), ['Padma General Hospital', 'Nobanno Diagnostic & Consultation']);
  assert.equal(d.chambers[1].room, 'Room 204');
  assert.equal(d.chambers[1].fee, 1200);
  assert.deepEqual(d.chambers[1].days, [4, 5]);
  assert.deepEqual(d.days, [0, 1, 2, 3, 4, 5, 6], 'days from all chambers');
  assert.equal(d.fee, 1500, 'older clients see the first chamber');
  assert.equal(d.hospital.name, 'Padma General Hospital');

  const detail = (await t.api.get(`/api/doctors/${d.id}`)).body;
  assert.equal(detail.schedules.length, 7);
  const thursday = detail.schedules.find((s) => s.day_of_week === 4);
  assert.equal(thursday.chamber_name, 'Nobanno Diagnostic & Consultation');

  const nobanno = (await t.api.get('/api/hospitals?q=Nobanno')).body.items[0];
  assert.equal(nobanno.doctors_count, 2);
  const byHospital = (await t.api.get(`/api/doctors?hospital_id=${nobanno.id}`)).body.map((x) => x.name).sort();
  assert.deepEqual(byHospital, ['Dr. Farhana Islam', 'Dr. Mahmudul Hasan']);
  const page = (await t.api.get(`/api/hospitals/${nobanno.id}`)).body;
  const atNobanno = page.doctors.find((x) => x.name === 'Dr. Mahmudul Hasan');
  assert.equal(atNobanno.chambers[0].name, 'Nobanno Diagnostic & Consultation', 'this hospital\'s chamber first');
  assert.equal(atNobanno.fee, 1200);

  const list = (await t.api.get(`/api/chambers?doctor_id=${d.id}`)).body;
  assert.equal(list.length, 2);
  assert.equal((await t.api.get(`/api/chambers/${list[1].id}`)).body.schedules.length, 2);
});

test('each chamber has its own serials and queue; the right chamber is picked by day', async () => {
  const d = await hasan();
  const [padma, nobanno] = d.chambers;
  const p1 = await newPatient(1);
  const p2 = await newPatient(2);

  // Without chamber_id (older app): the chamber that sits that day.
  const thu = await t.api.post('/api/appointments').set(p1).send({ doctor_id: d.id, date: THURSDAY });
  assert.equal(thu.status, 201, JSON.stringify(thu.body));
  assert.equal(thu.body.chamber_id, nobanno.id);
  assert.equal(thu.body.chamber, 'Nobanno Diagnostic & Consultation');
  assert.equal(thu.body.expected_at, '2026-12-24T12:00:00.000Z', '6 PM in Dhaka');
  const wed = await t.api.post('/api/appointments').set(p1).send({ chamber_id: padma.id, date: WEDNESDAY });
  assert.equal(wed.body.serial_no, 1);
  const thu2 = await t.api.post('/api/appointments').set(p2).send({ chamber_id: nobanno.id, date: THURSDAY });
  assert.equal(thu2.body.serial_no, 2);

  // Wrong day for this chamber; a chamber of another doctor.
  const wrongDay = await t.api.post('/api/appointments').set(p2).send({ chamber_id: nobanno.id, date: WEDNESDAY });
  assert.equal(wrongDay.body.error, 'NO_SCHEDULE');
  const rahim = (await t.api.get('/api/doctors?q=Rahim')).body[0];
  const mixed = await t.api.post('/api/appointments').set(p2).send({ doctor_id: rahim.id, chamber_id: nobanno.id, date: THURSDAY });
  assert.equal(mixed.body.error, 'CHAMBER_NOT_FOUND');

  const slots = (await t.api.get(`/api/doctors/${d.id}/slots?date=${FRIDAY}&chamber_id=${nobanno.id}`)).body;
  assert.equal(slots.chamber_name, 'Nobanno Diagnostic & Consultation');
  assert.equal(slots.remaining, 25);

  // The patient's own booking decides which queue they see.
  const view = (await t.api.get(`/api/queue/${d.id}?date=${THURSDAY}`).set(p2)).body;
  assert.equal(view.chamber_id, nobanno.id);
  assert.equal(view.mine.serial_no, 2);
  assert.equal(view.mine.patients_before_you, 1);

  // "Next" in Padma does not touch Nobanno.
  const doctor = (await t.login('01755555551', 'doctor123')).auth;
  const next = await t.api.post(`/api/queue/${d.id}/next?chamber_id=${padma.id}`).set(doctor);
  assert.equal(next.body.chamber_id, padma.id);
  assert.equal(next.body.current_serial, 1);
  const other = (await t.api.get(`/api/queue/${d.id}/list?chamber_id=${nobanno.id}&date=${THURSDAY}`).set(doctor)).body;
  assert.equal(other.current_serial, 0);
  assert.notEqual(other.checkin_code, next.body.checkin_code, 'each chamber has its own check-in code');

  const my = (await t.api.get('/api/appointments/my').set(p1)).body;
  assert.deepEqual(my.map((a) => a.chamber).sort(), ['Nobanno Diagnostic & Consultation', 'Padma General Hospital']);

  // A leave covers every chamber of the doctor.
  const leave = await t.api.post(`/api/doctors/${d.id}/leaves`).set(doctor).send({ from_date: THURSDAY, to_date: FRIDAY });
  assert.equal(leave.body.cancelled_bookings, 2);
});

test('a doctor adds, schedules and switches off their own chambers', async () => {
  const d = await hasan();
  const doctor = (await t.login('01755555551', 'doctor123')).auth;

  const noName = await t.api.post('/api/chambers').set(doctor).send({ fee: 500 });
  assert.equal(noName.body.error, 'MISSING_FIELD');
  const home = await t.api.post('/api/chambers').set(doctor)
    .send({ name: 'Home chamber', address: 'Station Road, Natore', area: 'Natore', fee: 500 });
  assert.equal(home.status, 201, JSON.stringify(home.body));
  assert.equal(home.body.doctor_id, d.id);
  assert.equal(home.body.hospital, null);

  const shapla = (await t.api.get('/api/hospitals?q=Shapla')).body.items[0];
  const atShapla = await t.api.post('/api/chambers').set(doctor).send({ hospital_id: shapla.id, fee: 900 });
  assert.equal(atShapla.body.name, 'Shapla Medical Centre', 'named after its hospital');
  assert.equal(atShapla.body.area, 'Rajshahi');

  // Friday 19:00 overlaps the Nobanno chamber (18:00–21:00); Friday morning is fine.
  const clash = await t.api.put(`/api/chambers/${home.body.id}/schedules`).set(doctor)
    .send([{ day_of_week: 5, start_time: '19:00', end_time: '20:00', max_patients: 10 }]);
  assert.equal(clash.status, 409);
  assert.equal(clash.body.error, 'SCHEDULE_OVERLAP');
  const ok = await t.api.put(`/api/chambers/${home.body.id}/schedules`).set(doctor)
    .send([{ day_of_week: 5, start_time: '09:00', end_time: '12:00', max_patients: 10 }]);
  assert.equal(ok.status, 200);
  assert.equal(ok.body[0].start_time, '09:00');

  const p = await newPatient(5);
  const booked = await t.api.post('/api/appointments').set(p).send({ chamber_id: home.body.id, date: FRIDAY });
  assert.equal(booked.body.serial_no, 1);
  assert.equal((await t.api.get(`/api/chambers?doctor_id=${d.id}`)).body.length, 4);

  // Cannot switch off while a patient is booked.
  const busy = await t.api.delete(`/api/chambers/${home.body.id}`).set(doctor);
  assert.equal(busy.body.error, 'CHAMBER_HAS_BOOKINGS');
  await t.api.delete(`/api/appointments/${booked.body.id}`).set(p);
  const off = await t.api.delete(`/api/chambers/${home.body.id}`).set(doctor);
  assert.equal(off.body.active, false);
  assert.equal((await t.api.get(`/api/chambers?doctor_id=${d.id}`)).body.length, 3);
  assert.equal((await t.api.get(`/api/chambers?doctor_id=${d.id}&all=1`).set(doctor)).body.length, 4);
  assert.equal((await t.api.get(`/api/chambers?doctor_id=${d.id}&all=1`)).body.length, 3, 'only the owner sees switched-off ones');
  const closed = await t.api.post('/api/appointments').set(p).send({ chamber_id: home.body.id, date: FRIDAY });
  assert.equal(closed.body.error, 'CHAMBER_NOT_FOUND');
  const back = await t.api.put(`/api/chambers/${home.body.id}`).set(doctor).send({ active: true, room: 'Ground floor' });
  assert.equal(back.body.active, true);
  assert.equal(back.body.room, 'Ground floor');

  // Only the doctor themself or the admin.
  const other = (await t.login('01711111111', 'doctor123')).auth;
  assert.equal((await t.api.put(`/api/chambers/${home.body.id}`).set(other).send({ fee: 1 })).status, 403);
  const staff = (await t.login('01800000001', 'staff123')).auth;
  assert.equal((await t.api.post('/api/chambers').set(staff).send({ name: 'X' })).status, 403);
  const admin = (await t.login('01700000000', 'admin123')).auth;
  const byAdmin = await t.api.post('/api/chambers').set(admin).send({ doctor_id: d.id, name: 'Admin added' });
  assert.equal(byAdmin.status, 201);
  assert.equal((await t.api.post('/api/chambers').set(admin).send({ name: 'No doctor' })).body.error, 'INVALID_FIELD');
});
