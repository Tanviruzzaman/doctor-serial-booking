const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const TODAY = '2026-12-23'; // Wednesday
const FRIDAY = '2026-12-25';

async function rahimId() {
  const res = await t.api.get('/api/doctors?q=Rahim');
  return res.body[0].id;
}

async function newPatient(n) {
  const phone = `0191${String(n).padStart(7, '0')}`;
  const res = await t.api.post('/api/register').send({ name: `P${n}`, phone, password: 'secret1' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { Authorization: `Bearer ${res.body.token}` };
}

test('register, login and /me', async () => {
  const reg = await t.api.post('/api/register').send({ name: 'Rina', phone: '01555555555', password: 'secret1' });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.user.role, 'patient');
  assert.equal(reg.body.user.password, undefined);

  const dup = await t.api.post('/api/register').send({ name: 'X', phone: '01555555555', password: 'secret1' });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, 'PHONE_TAKEN');

  const bad = await t.api.post('/api/register').send({ name: 'X', phone: '12345', password: 'secret1' });
  assert.equal(bad.body.error, 'INVALID_PHONE');

  const wrong = await t.api.post('/api/login').send({ phone: '01555555555', password: 'nope' });
  assert.equal(wrong.status, 401);

  const me = await t.api.get('/api/me').set({ Authorization: `Bearer ${reg.body.token}` });
  assert.equal(me.body.name, 'Rina');

  assert.equal((await t.api.get('/api/me')).status, 401);
  assert.equal((await t.api.get('/api/me').set({ Authorization: 'Bearer junk' })).status, 401);
});

test('search doctors by name, specialty, degree and area', async () => {
  const all = (await t.api.get('/api/doctors')).body;
  assert.equal(all.length, 8);
  assert.equal(all[0].phone, undefined, 'a doctor\'s login phone is not public');
  assert.equal((await t.api.get('/api/doctors?specialty=gynae')).body[0].name, 'Dr. Nasrin Akter');
  assert.equal((await t.api.get('/api/doctors?area=Dhaka')).body.length, 2);
  assert.equal((await t.api.get('/api/doctors?q=Cardiology')).body[0].name, 'Dr. Mahmudul Hasan');
  assert.equal((await t.api.get('/api/doctors?q=FCPS')).body.length, 2);

  const d = await t.api.get(`/api/doctors/${await rahimId()}`);
  assert.equal(d.body.degree, 'MBBS, FCPS (Medicine)');
  assert.equal(d.body.hospital.name, 'Padma General Hospital');
  assert.equal(d.body.area, 'Rajshahi');
  assert.equal(d.body.schedules.length, 6);
  assert.equal(d.body.schedules[0].start_time, '17:00');

  const rahim = all.find((x) => x.name === 'Dr. Abdur Rahim');
  assert.deepEqual(rahim.days, [0, 1, 2, 3, 4, 6]);
  const specialties = (await t.api.get('/api/doctors/meta/specialties')).body;
  assert.ok(specialties.includes('ENT'));
});

test('hospitals: list, filters, detail with doctors, bookable flag', async () => {
  const admin = (await t.login('01700000000', 'admin123')).auth;
  const extra = await t.api.post('/api/hospitals').set(admin)
    .send({ name: 'Info Only Clinic', type: 'clinic', area: 'Rajshahi', lat: 24.37, lon: 88.6 });
  assert.equal(extra.status, 201);
  assert.equal(extra.body.bookable, false);
  assert.equal(extra.body.source, 'manual');

  const list = await t.api.get('/api/hospitals');
  assert.equal(list.body.total, 6);
  assert.equal(list.body.items[0].bookable, true, 'hospitals with doctors come first');

  assert.equal((await t.api.get('/api/hospitals?area=Rajshahi')).body.total, 4);
  assert.equal((await t.api.get('/api/hospitals?area=Rajshahi&bookable=1')).body.total, 3);
  assert.equal((await t.api.get('/api/hospitals?type=diagnostic')).body.total, 1);
  assert.equal((await t.api.get('/api/hospitals?q=Padma')).body.items[0].doctors_count, 2);

  const padmaId = (await t.api.get('/api/hospitals?q=Padma')).body.items[0].id;
  const detail = await t.api.get(`/api/hospitals/${padmaId}`);
  assert.equal(detail.body.name_bn, 'পদ্মা জেনারেল হাসপাতাল');
  assert.deepEqual(detail.body.doctors.map((d) => d.name).sort(), ['Dr. Abdur Rahim', 'Dr. Mahmudul Hasan']);

  const byHospital = await t.api.get(`/api/doctors?hospital_id=${padmaId}`);
  assert.equal(byHospital.body.length, 2);

  const areas = (await t.api.get('/api/hospitals/meta/areas')).body;
  assert.deepEqual(areas.find((a) => a.area === 'Rajshahi'), { area: 'Rajshahi', count: 4 });

  // Admin links a doctor to the new clinic: it becomes bookable.
  const doc = await t.api.put(`/api/admin/doctors/${await rahimId()}`).set(admin)
    .send({ hospital_id: extra.body.id, degree: 'MBBS', bmdc_no: 'A-99' });
  assert.equal(doc.body.hospital.name, 'Info Only Clinic');
  assert.equal(doc.body.phone, '01711111111', 'the admin sees the phone');
  assert.equal((await t.api.get(`/api/hospitals/${extra.body.id}`)).body.bookable, true);

  const blocked = await t.api.delete(`/api/hospitals/${extra.body.id}`).set(admin);
  assert.equal(blocked.status, 409);
  const missing = await t.api.put(`/api/admin/doctors/${await rahimId()}`).set(admin).send({ hospital_id: 99999 });
  assert.equal(missing.body.error, 'HOSPITAL_NOT_FOUND');

  const patient = await newPatient(3);
  assert.equal((await t.api.post('/api/hospitals').set(patient).send({ name: 'X' })).status, 403);
  const stats = (await t.api.get('/api/stats')).body;
  assert.equal(stats.doctors, 8);
  assert.equal(stats.hospitals, 6);
});

test('booking gives serials 1, 2, 3 and refuses a second booking', async () => {
  const id = await rahimId();
  const serials = [];
  for (let i = 1; i <= 3; i += 1) {
    const res = await t.api.post('/api/appointments').set(await newPatient(i)).send({ doctor_id: id, date: TODAY });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    serials.push(res.body.serial_no);
  }
  assert.deepEqual(serials, [1, 2, 3]);

  const p = await newPatient(9);
  await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: TODAY });
  const again = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: TODAY });
  assert.equal(again.status, 409);
  assert.equal(again.body.error, 'ALREADY_BOOKED');
});

test('parallel bookings never share a serial', async () => {
  const id = await rahimId();
  const patients = [];
  for (let i = 1; i <= 10; i += 1) patients.push(await newPatient(i));
  const results = await Promise.all(
    patients.map((p) => t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: TODAY }))
  );
  const serials = results.map((r) => r.body.serial_no).sort((a, b) => a - b);
  assert.deepEqual(serials, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('daily limit, closed day, past and far dates', async () => {
  const id = await rahimId();
  const admin = (await t.login('01700000000', 'admin123')).auth;
  await t.api.put(`/api/doctors/${id}/schedules`).set(admin)
    .send([{ day_of_week: 3, start_time: '17:00', end_time: '21:00', max_patients: 2 }]);

  await t.api.post('/api/appointments').set(await newPatient(1)).send({ doctor_id: id, date: TODAY });
  await t.api.post('/api/appointments').set(await newPatient(2)).send({ doctor_id: id, date: TODAY });
  const full = await t.api.post('/api/appointments').set(await newPatient(3)).send({ doctor_id: id, date: TODAY });
  assert.equal(full.status, 409);
  assert.equal(full.body.error, 'FULL');

  const slots = await t.api.get(`/api/doctors/${id}/slots?date=${TODAY}`);
  assert.equal(slots.body.available, false);
  assert.equal(slots.body.reason, 'FULL');

  const p = await newPatient(4);
  const closed = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: FRIDAY });
  assert.equal(closed.body.error, 'NO_SCHEDULE');
  const past = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: '2026-12-20' });
  assert.equal(past.body.error, 'DATE_IN_PAST');
  const far = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: '2027-03-01' });
  assert.equal(far.body.error, 'DATE_TOO_FAR');
  const badDate = await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: '2026-02-30' });
  assert.equal(badDate.body.error, 'INVALID_DATE');
});

test('cancel frees a place but never reuses the serial number', async () => {
  const id = await rahimId();
  const p1 = await newPatient(1);
  const a = await t.api.post('/api/appointments').set(p1).send({ doctor_id: id, date: TODAY });
  const c = await t.api.delete(`/api/appointments/${a.body.id}`).set(p1);
  assert.equal(c.body.status, 'cancelled');
  const b = await t.api.post('/api/appointments').set(await newPatient(2)).send({ doctor_id: id, date: TODAY });
  assert.equal(b.body.serial_no, 2);

  const other = await t.api.delete(`/api/appointments/${b.body.id}`).set(p1);
  assert.equal(other.status, 404);

  const mine = await t.api.get('/api/appointments/my').set(p1);
  assert.equal(mine.body.length, 1);
  assert.equal(mine.body[0].doctor_name, 'Dr. Abdur Rahim');
});

test('live queue: next patient, wait estimate, no-show, pause', async () => {
  const id = await rahimId();
  const staff = (await t.login('01800000001', 'staff123')).auth;
  const ps = [];
  for (let i = 1; i <= 4; i += 1) {
    const p = await newPatient(i);
    await t.api.post('/api/appointments').set(p).send({ doctor_id: id, date: TODAY });
    ps.push(p);
  }

  let view = await t.api.get(`/api/queue/${id}`).set(ps[3]);
  assert.equal(view.body.now_serving, null);
  assert.equal(view.body.mine.serial_no, 4);
  assert.equal(view.body.mine.patients_before_you, 3);
  assert.equal(view.body.mine.estimated_wait_minutes, 30); // 3 x default 10 minutes

  await t.api.post(`/api/queue/${id}/next`).set(staff); // calls #1
  t.clock.addMinutes(20);
  const list = await t.api.post(`/api/queue/${id}/next`).set(staff); // #1 done, calls #2
  assert.equal(list.body.current_serial, 2);
  assert.equal(list.body.appointments[0].status, 'done');
  assert.equal(list.body.appointments[1].status, 'in_progress');
  assert.equal(list.body.avg_minutes_per_patient, 13); // 0.7 x 10 + 0.3 x 20

  const third = list.body.appointments[2];
  const ns = await t.api.post(`/api/appointments/${third.id}/no-show`).set(staff);
  assert.equal(ns.body.status, 'no_show');

  view = await t.api.get(`/api/queue/${id}`).set(ps[3]);
  assert.equal(view.body.now_serving, 2);
  assert.equal(view.body.mine.patients_before_you, 1); // #2 is being seen, #3 did not come
  assert.equal(view.body.mine.estimated_wait_minutes, 13);

  await t.api.post(`/api/queue/${id}/pause`).set(staff).send({ paused: true });
  const blocked = await t.api.post(`/api/queue/${id}/next`).set(staff);
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, 'QUEUE_PAUSED');

  t.clock.addMinutes(60); // the pause must not count as one patient's time
  await t.api.post(`/api/queue/${id}/pause`).set(staff).send({ paused: false });
  const after = await t.api.post(`/api/queue/${id}/next`).set(staff); // skips #3, calls #4
  assert.equal(after.body.current_serial, 4);
  assert.equal(after.body.avg_minutes_per_patient, 13);

  view = await t.api.get(`/api/queue/${id}`).set(ps[3]);
  assert.equal(view.body.mine.status, 'in_progress');
  assert.equal(view.body.mine.estimated_wait_minutes, 0);
});

test('walk-in gets the next serial; staff can only manage their own doctor', async () => {
  const id = await rahimId();
  const staff = (await t.login('01800000001', 'staff123')).auth;
  await t.api.post('/api/appointments').set(await newPatient(1)).send({ doctor_id: id, date: TODAY });
  const w = await t.api.post('/api/walk-in').set(staff).send({ doctor_id: id, name: 'Karim Mia' });
  assert.equal(w.status, 201);
  assert.equal(w.body.serial_no, 2);
  assert.equal(w.body.is_walk_in, true);
  assert.equal(w.body.patient_name, 'Karim Mia');

  const others = (await t.api.get('/api/doctors?q=Nasrin')).body[0].id;
  assert.equal((await t.api.post(`/api/queue/${others}/next`).set(staff)).status, 403);
  const patient = await newPatient(5);
  assert.equal((await t.api.post(`/api/queue/${id}/next`).set(patient)).status, 403);
});

test('doctor sees own list and edits own schedule only', async () => {
  const id = await rahimId();
  const doc = await t.login('01711111111', 'doctor123');
  assert.equal(doc.user.doctor_id, id);
  assert.equal((await t.api.get(`/api/queue/${id}/list`).set(doc.auth)).status, 200);
  const put = await t.api.put(`/api/doctors/${id}/schedules`).set(doc.auth)
    .send([{ day_of_week: 1, start_time: '10:00', end_time: '13:00', max_patients: 20 }]);
  assert.equal(put.status, 200);
  assert.equal(put.body.length, 1);
  const others = (await t.api.get('/api/doctors?q=Nasrin')).body[0].id;
  assert.equal((await t.api.put(`/api/doctors/${others}/schedules`).set(doc.auth).send([])).status, 403);
});

test('admin manages doctors and staff, and sees reports', async () => {
  const admin = (await t.login('01700000000', 'admin123')).auth;
  const created = await t.api.post('/api/admin/doctors').set(admin).send({
    name: 'Dr. New', phone: '01744444444', password: 'doctor123', specialty: 'ENT', area: 'Khulna', fee: 500,
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.fee, 500);

  const edited = await t.api.put(`/api/admin/doctors/${created.body.id}`).set(admin).send({ fee: 700, name: 'Dr. Newer' });
  assert.equal(edited.body.fee, 700);
  assert.equal(edited.body.name, 'Dr. Newer');

  await t.api.delete(`/api/admin/doctors/${created.body.id}`).set(admin);
  assert.equal((await t.api.get('/api/doctors?q=Newer')).body.length, 0);
  assert.equal((await t.api.get(`/api/doctors/${created.body.id}`)).status, 404);

  const staff = await t.api.post('/api/admin/staff').set(admin)
    .send({ name: 'S2', phone: '01866666666', password: 'staff123', doctor_id: await rahimId() });
  assert.equal(staff.status, 201);
  assert.equal(staff.body.role, 'staff');

  const id = await rahimId();
  const staffAuth = (await t.login('01800000001', 'staff123')).auth;
  for (let i = 1; i <= 3; i += 1) {
    await t.api.post('/api/appointments').set(await newPatient(i)).send({ doctor_id: id, date: TODAY });
  }
  await t.api.post(`/api/queue/${id}/next`).set(staffAuth);
  await t.api.post(`/api/queue/${id}/next`).set(staffAuth); // #1 done
  const list = await t.api.get(`/api/queue/${id}/list`).set(staffAuth);
  await t.api.post(`/api/appointments/${list.body.appointments[2].id}/no-show`).set(staffAuth);

  const rep = await t.api.get(`/api/reports?from=${TODAY}&to=${TODAY}`).set(admin);
  assert.equal(rep.status, 200);
  assert.equal(rep.body.totals.bookings, 3);
  assert.equal(rep.body.totals.done, 1);
  assert.equal(rep.body.totals.no_show, 1);
  assert.equal(rep.body.no_show_rate, 50);

  const patient = await newPatient(7);
  assert.equal((await t.api.get('/api/admin/doctors').set(patient)).status, 403);
});

test('errors are JSON with a code', async () => {
  const res = await t.api.post('/api/login').set('Content-Type', 'application/json').send('{bad');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'MALFORMED_JSON');
  assert.equal((await t.api.get('/api/nothing')).body.error, 'NOT_FOUND');
  assert.equal((await t.api.get('/api/doctors/abc')).body.error, 'INVALID_FIELD');
});
