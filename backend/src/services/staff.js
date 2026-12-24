// F8: doctors invite and remove their own assistants (staff), without the admin.
//
// The doctor enters the assistant's name and phone and gets a 6-digit code, valid 7 days, to give
// them in person. The assistant opens "Join as an assistant", enters phone and code, and either
// creates their login or (if that phone already has a patient account) confirms its password.
// Five wrong codes for a phone cancel its invites, so a code can't be guessed.
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { HttpError, PHONE_RE, requireFields, todayIn } = require('../lib/util');

const MAX_STAFF = 5; // assistants plus open invites, per doctor
const MAX_TRIES = 5;
const VALID_DAYS = 7;

const hashCode = (inviteId, code) => crypto.createHash('sha256').update(`${inviteId}:${code}`).digest('hex');
const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

async function audit(db, { userId, action, targetId, note = null, now }) {
  await db('audit_log').insert({ user_id: userId, action, target_type: 'staff', target_id: targetId, note, created_at: now });
}

function formatInvite(i, now) {
  const expired = i.status === 'pending' && new Date(i.expires_at) <= now;
  return {
    id: i.id,
    name: i.name,
    phone: i.phone,
    status: expired ? 'expired' : i.status,
    created_at: new Date(i.created_at).toISOString(),
    expires_at: new Date(i.expires_at).toISOString(),
  };
}

/** The doctor's assistants and open invites. */
async function list(ctx, doctorId) {
  const now = ctx.now();
  const staff = await ctx.db('users').where({ role: 'staff', doctor_id: doctorId }).orderBy('name')
    .select('id', 'name', 'phone', 'created_at');
  const invites = await ctx.db('staff_invites').where({ doctor_id: doctorId, status: 'pending' }).orderBy('created_at', 'desc');
  return {
    max: MAX_STAFF,
    staff: staff.map((s) => ({ ...s, created_at: new Date(s.created_at).toISOString() })),
    invites: invites.map((i) => formatInvite(i, now)),
  };
}

async function assertApproved(db, doctorId) {
  const d = await db('doctors').where({ id: doctorId }).first();
  if (!d || d.status !== 'approved') {
    throw new HttpError(403, 'NOT_VERIFIED', 'You can add assistants after the admin verifies your profile');
  }
}

/** A new invite. Returns { invite, code }: the code is shown to the doctor once. */
async function invite(ctx, { user, body }) {
  requireFields(body, ['name', 'phone']);
  const name = String(body.name).trim();
  const phone = String(body.phone).trim();
  if (!name || name.length > 100) throw new HttpError(400, 'INVALID_FIELD', 'Name is not valid');
  if (!PHONE_RE.test(phone)) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number like 01712345678');
  const doctorId = user.doctor_id;
  await assertApproved(ctx.db, doctorId);
  return ctx.db.transaction(async (trx) => {
    const now = ctx.now();
    const existing = await trx('users').where({ phone }).first();
    if (existing && existing.role === 'staff' && existing.doctor_id === doctorId) {
      throw new HttpError(409, 'ALREADY_STAFF', `${existing.name} is already your assistant`);
    }
    if (existing && existing.role !== 'patient') {
      throw new HttpError(409, 'PHONE_TAKEN', 'This number belongs to another doctor, assistant or admin account');
    }
    // Inviting the same phone again replaces the old invite.
    await trx('staff_invites').where({ doctor_id: doctorId, phone, status: 'pending' }).update({ status: 'cancelled' });
    const staffCount = Number((await trx('users').where({ role: 'staff', doctor_id: doctorId }).count({ n: '*' }).first()).n);
    const openCount = Number((await trx('staff_invites').where({ doctor_id: doctorId, status: 'pending' })
      .where('expires_at', '>', now).count({ n: '*' }).first()).n);
    if (staffCount + openCount >= MAX_STAFF) {
      throw new HttpError(409, 'TOO_MANY_STAFF', `You can have up to ${MAX_STAFF} assistants (including open invites)`);
    }
    const code = newCode();
    const [id] = await trx('staff_invites').insert({
      doctor_id: doctorId, name, phone, code_hash: 'x', created_at: now,
      expires_at: new Date(now.getTime() + VALID_DAYS * 86400000),
    });
    await trx('staff_invites').where({ id }).update({ code_hash: hashCode(id, code) });
    await audit(trx, { userId: user.id, action: 'invited', targetId: id, note: phone, now });
    return { invite: formatInvite(await trx('staff_invites').where({ id }).first(), now), code };
  });
}

async function ownInvite(db, doctorId, inviteId) {
  const i = await db('staff_invites').where({ id: inviteId, doctor_id: doctorId }).first();
  if (!i) throw new HttpError(404, 'INVITE_NOT_FOUND', 'Invite not found');
  return i;
}

/** A fresh code (the old one stops working), valid another 7 days. */
async function renewCode(ctx, { user, inviteId }) {
  const i = await ownInvite(ctx.db, user.doctor_id, inviteId);
  if (i.status !== 'pending') throw new HttpError(409, 'INVITE_CLOSED', 'This invite is no longer open');
  const now = ctx.now();
  const code = newCode();
  await ctx.db('staff_invites').where({ id: i.id }).update({
    code_hash: hashCode(i.id, code), tries: 0, expires_at: new Date(now.getTime() + VALID_DAYS * 86400000),
  });
  return { invite: formatInvite(await ctx.db('staff_invites').where({ id: i.id }).first(), now), code };
}

async function cancelInvite(ctx, { user, inviteId }) {
  const i = await ownInvite(ctx.db, user.doctor_id, inviteId);
  if (i.status === 'pending') await ctx.db('staff_invites').where({ id: i.id }).update({ status: 'cancelled' });
}

/** The assistant leaves this doctor; their login stays, as a patient account. */
async function remove(ctx, { user, staffUserId }) {
  const s = await ctx.db('users').where({ id: staffUserId, role: 'staff', doctor_id: user.doctor_id }).first();
  if (!s) throw new HttpError(404, 'STAFF_NOT_FOUND', 'This person is not your assistant');
  await ctx.db('users').where({ id: s.id }).update({ role: 'patient', doctor_id: null });
  await audit(ctx.db, { userId: user.id, action: 'removed', targetId: s.id, note: s.phone, now: ctx.now() });
}

/**
 * The assistant joins with phone + code. New phone: give name and password to create the login.
 * Phone with a patient account: give that account's password; it becomes the assistant login.
 * Returns the user row.
 */
async function join(ctx, body) {
  requireFields(body, ['phone', 'code', 'password']);
  const phone = String(body.phone).trim();
  const code = String(body.code).trim();
  const password = String(body.password);
  const now = ctx.now();
  const open = await ctx.db('staff_invites').where({ phone, status: 'pending' }).where('expires_at', '>', now);
  const match = open.find((i) => crypto.timingSafeEqual(Buffer.from(i.code_hash), Buffer.from(hashCode(i.id, code))));
  if (!match) {
    // Count the wrong try (outside any transaction, so it is kept) and close the invites after too many.
    if (open.length) {
      const ids = open.map((i) => i.id);
      await ctx.db('staff_invites').whereIn('id', ids).increment('tries', 1);
      await ctx.db('staff_invites').whereIn('id', ids).where('tries', '>=', MAX_TRIES).update({ status: 'cancelled' });
    }
    throw new HttpError(400, 'BAD_CODE', 'Wrong or expired code. Ask the doctor for a new one.');
  }

  return ctx.db.transaction(async (trx) => {
    const still = await trx('staff_invites').where({ id: match.id, status: 'pending' }).first();
    if (!still) throw new HttpError(400, 'BAD_CODE', 'Wrong or expired code. Ask the doctor for a new one.');
    let user = await trx('users').where({ phone }).first();
    if (user) {
      if (!(await bcrypt.compare(password, user.password))) {
        throw new HttpError(401, 'BAD_LOGIN', 'This number already has an account: enter its password');
      }
      if (user.role !== 'patient') throw new HttpError(409, 'PHONE_TAKEN', 'This number belongs to another doctor, assistant or admin account');
      const upcoming = await trx('appointments').where({ patient_id: user.id }).whereIn('status', ['booked', 'waiting', 'in_progress'])
        .where('date', '>=', todayIn(ctx.tz, now)).first();
      if (upcoming) throw new HttpError(409, 'HAS_BOOKINGS', 'This account has upcoming bookings as a patient: cancel them first, or use another number');
      await trx('users').where({ id: user.id }).update({ role: 'staff', doctor_id: match.doctor_id });
    } else {
      requireFields(body, ['name']);
      const name = String(body.name).trim();
      if (!name || name.length > 100) throw new HttpError(400, 'INVALID_FIELD', 'Name is not valid');
      if (password.length < 6) throw new HttpError(400, 'WEAK_PASSWORD', 'Password must be at least 6 characters');
      const [id] = await trx('users').insert({
        name, phone, password: await bcrypt.hash(password, 10), role: 'staff', doctor_id: match.doctor_id, created_at: now,
      });
      user = { id };
    }
    await trx('staff_invites').where({ id: match.id }).update({ status: 'accepted', accepted_at: now, user_id: user.id });
    await trx('staff_invites').where({ phone, status: 'pending' }).update({ status: 'cancelled' });
    await audit(trx, { userId: user.id, action: 'joined', targetId: match.id, now });
    return trx('users').where({ id: user.id }).first();
  });
}

module.exports = { MAX_STAFF, list, invite, renewCode, cancelInvite, remove, join };
