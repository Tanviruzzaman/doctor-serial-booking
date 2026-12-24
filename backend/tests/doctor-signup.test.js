// F6 + F13 (docs/SAAS-FEATURE-PLAN.md): doctor self sign-up, and verification by the admin.
// The demo data has one doctor waiting: Dr. Shirin Akhter (BMDC A-10009).
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const FRIDAY = '2026-12-25';
const NEW_DOCTOR = {
  name: 'Dr. Arif Chowdhury', phone: '01611111111', password: 'secret1',
  specialty: 'ENT', degree: 'MBBS, FCPS (ENT)', bmdc_no: 'a 54321', experience_years: 8, languages: 'Bangla, English',
};

async function signup(extra = {}) {
  return t.api.post('/api/doctors/signup').send({ ...NEW_DOCTOR, ...extra });
}

async function patient() {
  const res = await t.api.post('/api/register').send({ name: 'Pat', phone: '01922222222', password: 'secret1' });
  return { Authorization: `Bearer ${res.body.token}` };
}

test('sign-up checks the form and the BMDC number', async () => {
  assert.equal((await signup({ degree: '' })).body.error, 'MISSING_FIELD');
  assert.equal((await signup({ bmdc_no: 'hello' })).body.error, 'INVALID_BMDC');
  assert.equal((await signup({ bmdc_no: 'A-10001' })).body.error, 'BMDC_TAKEN', 'Dr. Rahim has this number');
  assert.equal((await signup({ phone: '01711111111' })).body.error, 'PHONE_TAKEN');
  assert.equal((await signup({ experience_years: 99 })).body.error, 'INVALID_FIELD');
  assert.equal((await signup({ password: '123' })).body.error, 'WEAK_PASSWORD');
});

test('a new doctor is hidden from patients until approved', async () => {
  const res = await signup();
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.user.role, 'doctor');
  assert.equal(res.body.user.doctor_status, 'pending');
  const doctor = { Authorization: `Bearer ${res.body.token}` };
  const id = res.body.user.doctor_id;

  const me = (await t.api.get('/api/doctors/me').set(doctor)).body;
  assert.equal(me.status, 'pending');
  assert.equal(me.bmdc_no, 'A-54321', 'the number is tidied up');
  assert.equal(me.verified, false);
  assert.equal((await t.api.get('/api/me').set(doctor)).body.doctor_status, 'pending');

  // The doctor can already set up a chamber while waiting.
  const chamber = await t.api.post('/api/chambers').set(doctor).send({ name: 'Arif ENT Care', area: 'Bogura', fee: 600 });
  assert.equal(chamber.status, 201);
  await t.api.put(`/api/chambers/${chamber.body.id}/schedules`).set(doctor)
    .send([{ day_of_week: 5, start_time: '10:00', end_time: '13:00', max_patients: 20 }]);
  assert.equal((await t.api.get(`/api/chambers?doctor_id=${id}`).set(doctor)).body.length, 1);

  // Patients cannot see or book them.
  assert.equal((await t.api.get('/api/doctors?q=Arif')).body.length, 0);
  assert.equal((await t.api.get(`/api/doctors/${id}`)).status, 404);
  assert.deepEqual((await t.api.get(`/api/chambers?doctor_id=${id}`)).body, []);
  assert.equal((await t.api.get(`/api/chambers/${chamber.body.id}`)).status, 404);
  assert.equal((await t.api.get(`/api/doctors/${id}/slots?date=${FRIDAY}`)).status, 404);
  const p = await patient();
  const book = await t.api.post('/api/appointments').set(p).send({ chamber_id: chamber.body.id, date: FRIDAY });
  assert.equal(book.body.error, 'DOCTOR_NOT_FOUND');
  assert.equal((await t.api.get('/api/stats')).body.doctors, 8);

  // Approved: public, with the Verified badge, and bookable.
  const admin = (await t.login('01700000000', 'admin123')).auth;
  const ok = await t.api.post(`/api/admin/doctors/${id}/approve`).set(admin);
  assert.equal(ok.body.status, 'approved');
  const found = (await t.api.get('/api/doctors?q=Arif')).body;
  assert.equal(found.length, 1);
  assert.equal(found[0].verified, true);
  assert.equal(found[0].experience_years, 8);
  assert.equal(found[0].status, undefined, 'verification details stay private');
  const booked = await t.api.post('/api/appointments').set(p).send({ chamber_id: chamber.body.id, date: FRIDAY });
  assert.equal(booked.status, 201);
  assert.equal((await t.api.get('/api/stats')).body.doctors, 9);

  // A verified BMDC number is locked; other fields can still change.
  const locked = await t.api.put('/api/doctors/me').set(doctor).send({ bmdc_no: 'A-11111' });
  assert.equal(locked.body.error, 'BMDC_LOCKED');
  const edited = await t.api.put('/api/doctors/me').set(doctor).send({ about: 'Ear, nose and throat.', name: 'Dr. Arif H. Chowdhury' });
  assert.equal(edited.body.about, 'Ear, nose and throat.');
  assert.equal(edited.body.name, 'Dr. Arif H. Chowdhury');
  assert.equal(edited.body.status, 'approved');
});

test('the admin works the verification queue; a rejected doctor fixes and resubmits', async () => {
  const res = await signup();
  const doctor = { Authorization: `Bearer ${res.body.token}` };
  const id = res.body.user.doctor_id;
  const admin = (await t.login('01700000000', 'admin123')).auth;

  const queue = (await t.api.get('/api/admin/verifications').set(admin)).body;
  assert.equal(queue.counts.pending, 2, 'the new doctor and Dr. Shirin Akhter from the demo data');
  assert.equal(queue.counts.approved, 8);
  const item = queue.items.find((d) => d.id === id);
  assert.equal(item.phone, '01611111111');
  assert.equal(item.bmdc_no, 'A-54321');
  assert.deepEqual(item.history.map((h) => h.action), ['signed_up']);

  for (const who of [doctor, await patient(), (await t.login('01800000001', 'staff123')).auth]) {
    assert.equal((await t.api.get('/api/admin/verifications').set(who)).status, 403);
    assert.equal((await t.api.post(`/api/admin/doctors/${id}/approve`).set(who)).status, 403);
  }

  const noReason = await t.api.post(`/api/admin/doctors/${id}/reject`).set(admin).send({});
  assert.equal(noReason.body.error, 'MISSING_FIELD');
  const rejected = await t.api.post(`/api/admin/doctors/${id}/reject`).set(admin)
    .send({ reason: 'BMDC register shows a different name. Please check the number.' });
  assert.equal(rejected.body.status, 'rejected');

  const login = await t.login('01611111111', 'secret1');
  assert.equal(login.user.doctor_status, 'rejected');
  const me = (await t.api.get('/api/doctors/me').set(doctor)).body;
  assert.match(me.rejection_reason, /different name/);

  // Fixing the profile sends it back to the queue, with the reason cleared.
  const fixed = await t.api.put('/api/doctors/me').set(doctor).send({ bmdc_no: 'A-54322' });
  assert.equal(fixed.body.status, 'pending');
  assert.equal(fixed.body.bmdc_no, 'A-54322');
  assert.equal(fixed.body.rejection_reason, null);
  const again = (await t.api.get('/api/admin/verifications').set(admin)).body.items.find((d) => d.id === id);
  assert.deepEqual(again.history.map((h) => h.action), ['resubmitted', 'rejected', 'signed_up']);
  assert.equal(again.history[1].by, 'Admin');
  assert.equal((await t.api.get('/api/admin/verifications?status=rejected').set(admin)).body.items.length, 0);

  // A doctor added by the admin is approved straight away.
  const added = await t.api.post('/api/admin/doctors').set(admin)
    .send({ name: 'Dr. Direct', phone: '01633333333', password: 'doctor123', specialty: 'ENT', bmdc_no: 'A-77777' });
  assert.equal(added.body.status, 'approved');
  assert.equal(added.body.verified, true);
  const dup = await t.api.post('/api/admin/doctors').set(admin)
    .send({ name: 'Dr. Copy', phone: '01644444444', password: 'doctor123', bmdc_no: 'A-77777' });
  assert.equal(dup.body.error, 'BMDC_TAKEN');

  // The waiting demo doctor does not count on the hospital page.
  const shapla = (await t.api.get('/api/hospitals?q=Shapla')).body.items[0];
  assert.equal(shapla.doctors_count, 2);
});
