// F7 + F13 hospital half (docs/SAAS-FEATURE-PLAN.md): districts, and "add a missing hospital"
// that waits for the admin, who approves, rejects or merges it.
// The demo data has one request waiting: Green Leaf Clinic, from Dr. Shirin Akhter.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const rahim = () => t.login('01711111111', 'doctor123');
const hasan = () => t.login('01755555551', 'doctor123');
const admin = () => t.login('01700000000', 'admin123');

async function hospitalId(name) {
  return (await t.db('hospitals').where({ name }).first()).id;
}

test('all 64 districts by division, with hospital counts', async () => {
  const res = await t.api.get('/api/hospitals/meta/districts');
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 8);
  assert.equal(res.body.reduce((n, v) => n + v.districts.length, 0), 64);
  const rajshahi = res.body.find((v) => v.name === 'Rajshahi');
  assert.equal(rajshahi.name_bn, 'রাজশাহী');
  // Padma, Shapla and Nobanno; the pending Green Leaf Clinic is not counted.
  assert.equal(rajshahi.districts.find((d) => d.name === 'Rajshahi').count, 3);

  // Filter by district, old spellings too; by division.
  const dhaka = await t.api.get('/api/hospitals?district=Dhaka');
  assert.deepEqual(dhaka.body.items.map((h) => h.name), ['Meghna City Hospital']);
  assert.equal(dhaka.body.items[0].division, 'Dhaka');
  const byDivision = await t.api.get('/api/hospitals?division=Rajshahi');
  assert.equal(byDivision.body.total, 3);
});

test('a doctor adds a missing hospital: it waits for the admin but they can use it at once', async () => {
  const doc = await rahim();
  const add = (body) => t.api.post('/api/hospitals').set(doc.auth).send(body);

  assert.equal((await add({ name: 'Sunrise Clinic' })).body.error, 'MISSING_FIELD'); // district needed
  assert.equal((await add({ name: 'Sunrise Clinic', district: 'Atlantis' })).body.error, 'INVALID_DISTRICT');
  const same = await add({ name: 'padma general hospital', district: 'Rajshahi' });
  assert.equal(same.status, 409);
  assert.equal(same.body.error, 'HOSPITAL_EXISTS');
  assert.equal(same.body.hospital_id, await hospitalId('Padma General Hospital'));

  const res = await add({ name: 'Sunrise Clinic', type: 'clinic', district: 'Bogra', address: 'Satmatha, Bogura' });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, 'pending');
  assert.equal(res.body.area, 'Bogura'); // old spelling tidied
  assert.equal(res.body.division, 'Rajshahi');
  const id = res.body.id;

  // Not public yet; the doctor who asked sees it in their picker and their requests.
  assert.ok(!(await t.api.get('/api/hospitals?q=Sunrise')).body.items.length);
  assert.equal((await t.api.get(`/api/hospitals/${id}`)).status, 404);
  assert.equal((await t.api.get(`/api/hospitals/${id}`).set(doc.auth)).status, 200);
  assert.equal((await t.api.get('/api/hospitals?q=Sunrise&mine=1').set(doc.auth)).body.items.length, 1);
  const mine = await t.api.get('/api/hospitals/mine/requests').set(doc.auth);
  assert.deepEqual(mine.body.map((h) => [h.name, h.status]), [['Sunrise Clinic', 'pending']]);

  // They can sit there already; another doctor cannot pick it until it is approved.
  const chamber = await t.api.post('/api/chambers').set(doc.auth).send({ hospital_id: id, fee: 500 });
  assert.equal(chamber.status, 201);
  assert.equal(chamber.body.hospital.status, 'pending');
  const other = await t.api.post('/api/chambers').set((await hasan()).auth).send({ hospital_id: id });
  assert.equal(other.status, 409);
  assert.equal(other.body.error, 'HOSPITAL_NOT_APPROVED');

  // Patients can't add hospitals.
  const p = await t.login('01900000001', 'patient123');
  assert.equal((await t.api.post('/api/hospitals').set(p.auth).send({ name: 'X Clinic', district: 'Dhaka' })).status, 403);

  // At most 5 waiting per doctor.
  for (let i = 2; i <= 5; i += 1) assert.equal((await add({ name: `Test Clinic ${i}`, district: 'Dhaka' })).status, 201);
  assert.equal((await add({ name: 'Test Clinic 6', district: 'Dhaka' })).status, 429);
});

test('the admin approves, rejects or merges hospital requests', async () => {
  const doc = await rahim();
  const a = await admin();
  const add = async (name) => (await t.api.post('/api/hospitals').set(doc.auth).send({ name, district: 'Rajshahi', address: 'Station Road' })).body.id;
  const sunrise = await add('Sunrise Clinic');
  const fake = await add('Not A Real Clinic');
  const annex = await add('Padma Hospital Annex');
  const chamberAt = async (hid) => (await t.api.post('/api/chambers').set(doc.auth).send({ hospital_id: hid })).body.id;
  const fakeChamber = await chamberAt(fake);
  const annexChamber = await chamberAt(annex);

  const queue = await t.api.get('/api/admin/hospital-requests').set(a.auth);
  assert.equal(queue.status, 200);
  assert.equal(queue.body.counts.pending, 4); // 3 new + the demo Green Leaf Clinic
  const item = queue.body.items.find((h) => h.id === annex);
  assert.equal(item.added_by.name, 'Dr. Abdur Rahim');
  assert.equal(item.chambers.length, 1);
  assert.deepEqual(item.possible_duplicates.map((h) => h.name), ['Padma General Hospital']);
  assert.equal((await t.api.get('/api/admin/hospital-requests').set(doc.auth)).status, 403);

  // Approve: listed for everyone.
  assert.equal((await t.api.post(`/api/admin/hospitals/${sunrise}/approve`).set(a.auth)).status, 200);
  assert.equal((await t.api.get('/api/hospitals?q=Sunrise')).body.items.length, 1);

  // Reject: needs a reason; the chamber stays as a private chamber with the same name and address.
  assert.equal((await t.api.post(`/api/admin/hospitals/${fake}/reject`).set(a.auth).send({})).body.error, 'MISSING_FIELD');
  assert.equal((await t.api.post(`/api/admin/hospitals/${fake}/reject`).set(a.auth).send({ reason: 'Could not find this clinic' })).status, 200);
  const detached = await t.api.get(`/api/chambers/${fakeChamber}`);
  assert.equal(detached.body.hospital, null);
  assert.equal(detached.body.name, 'Not A Real Clinic');
  assert.equal(detached.body.address, 'Station Road');
  const mine = await t.api.get('/api/hospitals/mine/requests').set(doc.auth);
  assert.equal(mine.body.find((h) => h.id === fake).rejection_reason, 'Could not find this clinic');

  // Merge: the annex is really Padma General Hospital. The chamber moves there and the copy is deleted.
  const padma = await hospitalId('Padma General Hospital');
  const merged = await t.api.post(`/api/admin/hospitals/${annex}/merge`).set(a.auth).send({ into_id: padma });
  assert.equal(merged.status, 200);
  assert.equal(merged.body.chambers_moved, 1);
  const moved = await t.api.get(`/api/chambers/${annexChamber}`);
  assert.equal(moved.body.hospital.id, padma);
  assert.equal(moved.body.name, 'Padma General Hospital');
  assert.equal((await t.api.get(`/api/hospitals/${annex}`).set(a.auth)).status, 404);
  // An imported or listed hospital can't be merged away by mistake into a pending one.
  const green = await hospitalId('Green Leaf Clinic');
  assert.equal((await t.api.post(`/api/admin/hospitals/${padma}/merge`).set(a.auth).send({ into_id: green })).status, 409);

  const after = await t.api.get('/api/admin/hospital-requests').set(a.auth);
  assert.equal(after.body.counts.pending, 1);
  const log = await t.db('audit_log').where({ target_type: 'hospital' }).pluck('action');
  for (const action of ['requested', 'approved', 'rejected', 'merged']) assert.ok(log.includes(action), action);
});
