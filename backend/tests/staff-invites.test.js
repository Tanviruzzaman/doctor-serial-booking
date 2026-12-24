// F8 (docs/SAAS-FEATURE-PLAN.md): a doctor invites their own assistant with a 6-digit code,
// and can remove them. Dr. Abdur Rahim already has one assistant (01800000001) in the demo data.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

let t;
beforeEach(async () => { t = await setup(); });
afterEach(async () => { await t.close(); });

const rahim = () => t.login('01711111111', 'doctor123');

test('a doctor invites an assistant, who joins with the code and runs the queue', async () => {
  const doc = await rahim();
  const list0 = await t.api.get('/api/staff').set(doc.auth);
  assert.deepEqual(list0.body.staff.map((s) => s.phone), ['01800000001']);

  // Form checks; a doctor's or admin's number can't be invited; an existing assistant neither.
  assert.equal((await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'X', phone: '123' })).body.error, 'INVALID_PHONE');
  assert.equal((await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'X', phone: '01700000000' })).body.error, 'PHONE_TAKEN');
  assert.equal((await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'X', phone: '01800000001' })).body.error, 'ALREADY_STAFF');

  const inv = await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'Rina Begum', phone: '01633333333' });
  assert.equal(inv.status, 201);
  assert.match(inv.body.code, /^\d{6}$/);
  assert.equal(inv.body.invite.status, 'pending');
  const listed = await t.api.get('/api/staff').set(doc.auth);
  assert.equal(listed.body.invites.length, 1);
  assert.equal(listed.body.invites[0].code, undefined); // the code is never shown again

  // Wrong code: refused. Right code: a new staff login for this doctor.
  assert.equal((await t.api.post('/api/staff/join').send({ phone: '01633333333', code: '000000', name: 'Rina', password: 'secret1' })).body.error, 'BAD_CODE');
  const joined = await t.api.post('/api/staff/join').send({ phone: '01633333333', code: inv.body.code, name: 'Rina Begum', password: 'secret1' });
  assert.equal(joined.status, 201);
  assert.equal(joined.body.user.role, 'staff');
  assert.equal(joined.body.user.doctor_id, doc.user.doctor_id);
  // The code works once.
  assert.equal((await t.api.post('/api/staff/join').send({ phone: '01633333333', code: inv.body.code, password: 'secret1' })).status, 400);

  // The new assistant can call the next patient for this doctor, not for another one.
  const rina = { Authorization: `Bearer ${joined.body.token}` };
  const chamber = (await t.api.get(`/api/chambers?doctor_id=${doc.user.doctor_id}`)).body[0];
  assert.equal((await t.api.get(`/api/queue/${doc.user.doctor_id}/list?chamber_id=${chamber.id}`).set(rina)).status, 200);
  const other = (await t.api.get('/api/doctors')).body.find((d) => d.id !== doc.user.doctor_id);
  assert.equal((await t.api.get(`/api/queue/${other.id}/list`).set(rina)).status, 403);

  // The doctor removes her: her login becomes a patient account, and loses the queue.
  const after = await t.api.get('/api/staff').set(doc.auth);
  const rinaRow = after.body.staff.find((s) => s.phone === '01633333333');
  assert.equal((await t.api.delete(`/api/staff/${rinaRow.id}`).set(doc.auth)).status, 200);
  const relog = await t.login('01633333333', 'secret1');
  assert.equal(relog.user.role, 'patient');
  assert.equal((await t.api.get(`/api/queue/${doc.user.doctor_id}/list?chamber_id=${chamber.id}`).set(relog.auth)).status, 403);
  // A doctor can't remove someone else's assistant.
  const hasan = await t.login('01755555551', 'doctor123');
  const rahimStaff = after.body.staff.find((s) => s.phone === '01800000001');
  assert.equal((await t.api.delete(`/api/staff/${rahimStaff.id}`).set(hasan.auth)).status, 404);
});

test('a patient account joins as an assistant with its own password', async () => {
  const doc = await rahim();
  const inv = await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'Patient Two', phone: '01900000002' });
  assert.equal(inv.status, 201);
  const wrong = await t.api.post('/api/staff/join').send({ phone: '01900000002', code: inv.body.code, password: 'nope123' });
  assert.equal(wrong.body.error, 'BAD_LOGIN');
  const ok = await t.api.post('/api/staff/join').send({ phone: '01900000002', code: inv.body.code, password: 'patient123' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.role, 'staff');
  assert.equal(ok.body.user.name, 'Patient Two'); // the account keeps its name
});

test('codes can be renewed and cancelled; five wrong tries close the invite; limits apply', async () => {
  const doc = await rahim();
  const inv = (await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'A', phone: '01644444444' })).body;
  const renewed = await t.api.post(`/api/staff/invites/${inv.invite.id}/code`).set(doc.auth);
  assert.equal(renewed.status, 200);
  const join = (code) => t.api.post('/api/staff/join').send({ phone: '01644444444', code, name: 'A', password: 'secret1' });
  if (renewed.body.code !== inv.code) assert.equal((await join(inv.code)).body.error, 'BAD_CODE'); // old code stops working

  for (let i = 0; i < 5; i += 1) await join('999999');
  assert.equal((await join(renewed.body.code)).body.error, 'BAD_CODE'); // closed after 5 wrong tries
  assert.equal((await t.api.get('/api/staff').set(doc.auth)).body.invites.length, 0);

  // Cancel.
  const inv2 = (await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'B', phone: '01655555555' })).body;
  assert.equal((await t.api.delete(`/api/staff/invites/${inv2.invite.id}`).set(doc.auth)).status, 200);
  assert.equal((await t.api.post('/api/staff/join').send({ phone: '01655555555', code: inv2.code, name: 'B', password: 'secret1' })).status, 400);

  // Expired after 7 days.
  const inv3 = (await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'C', phone: '01666666666' })).body;
  t.clock.addMinutes(8 * 24 * 60);
  assert.equal((await t.api.post('/api/staff/join').send({ phone: '01666666666', code: inv3.code, name: 'C', password: 'secret1' })).status, 400);

  // Up to 5 assistants and open invites (Rahim has 1 assistant).
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await t.api.post('/api/staff/invites').set(doc.auth).send({ name: `S${i}`, phone: `0167000000${i}` })).status, 201);
  }
  assert.equal((await t.api.post('/api/staff/invites').set(doc.auth).send({ name: 'S9', phone: '01670000009' })).body.error, 'TOO_MANY_STAFF');

  // A doctor still waiting for verification can't invite.
  const pending = await t.login('01799999991', 'doctor123');
  assert.equal((await t.api.post('/api/staff/invites').set(pending.auth).send({ name: 'Z', phone: '01688888888' })).body.error, 'NOT_VERIFIED');
  // Patients and staff can't use these routes.
  const p = await t.login('01900000001', 'patient123');
  assert.equal((await t.api.get('/api/staff').set(p.auth)).status, 403);
});
