// F10: log in (or sign up) with a 6-digit code sent by SMS, no password needed.
// Rules (docs/SYSTEM-DESIGN.md, section 14): 6 digits, only a hash stored, valid 5 minutes,
// 5 wrong tries end the code, at most 3 codes per phone per hour, and 60 seconds between codes.
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { HttpError, PHONE_RE, requireFields } = require('../lib/util');

const VALID_MIN = 5;
const MAX_TRIES = 5;
const MAX_PER_HOUR = 3;
const RESEND_SECONDS = 60;
const PURPOSES = ['login', 'register'];

const hash = (ctx, phone, code) => crypto.createHmac('sha256', ctx.jwtSecret).update(`${phone}:${code}`).digest('hex');

function checkPhone(phone) {
  if (!PHONE_RE.test(phone)) throw new HttpError(400, 'INVALID_PHONE', 'Use an 11-digit mobile number like 01712345678');
}

/** Sends a code. Returns { expires_in, dev_code? }: dev_code only in test mode, outside production. */
async function sendCode(ctx, body) {
  requireFields(body, ['phone']);
  const phone = String(body.phone).trim();
  const purpose = body.purpose || 'login';
  checkPhone(phone);
  if (!PURPOSES.includes(purpose)) throw new HttpError(400, 'INVALID_FIELD', 'purpose must be login or register');

  const user = await ctx.db('users').where({ phone }).first();
  if (purpose === 'login' && !user) throw new HttpError(404, 'NO_ACCOUNT', 'No account with this number. Create one first.');
  if (purpose === 'register' && user) throw new HttpError(409, 'PHONE_TAKEN', 'This number already has an account: log in instead');

  const now = ctx.now();
  const recent = await ctx.db('otp_codes').where({ phone }).where('created_at', '>', new Date(now.getTime() - 3600000))
    .orderBy('created_at', 'desc');
  if (recent.length >= MAX_PER_HOUR) {
    throw new HttpError(429, 'TOO_MANY_CODES', 'Too many codes for this number. Try again in an hour, or use your password.');
  }
  if (recent[0] && now.getTime() - new Date(recent[0].created_at).getTime() < RESEND_SECONDS * 1000) {
    throw new HttpError(429, 'WAIT', `Wait ${RESEND_SECONDS} seconds before asking for another code`);
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  // A new code replaces older ones for this phone.
  await ctx.db('otp_codes').where({ phone }).whereNull('used_at').update({ used_at: now });
  await ctx.db('otp_codes').insert({
    phone, purpose, code_hash: hash(ctx, phone, code), expires_at: new Date(now.getTime() + VALID_MIN * 60000), created_at: now,
  });
  // Sent straight away (not through the outbox), so the code never sits in a table.
  try {
    await ctx.sms.send(phone, `DoctorSerial কোড: ${code}। ${VALID_MIN} মিনিট কার্যকর। কাউকে বলবেন না।`);
  } catch (err) {
    console.error(`OTP SMS to ${phone} failed: ${err.message}`);
    throw new HttpError(502, 'SMS_FAILED', 'Could not send the SMS. Try again, or log in with your password.');
  }
  const out = { sent: true, expires_in: VALID_MIN * 60 };
  if (ctx.sms.testMode && ctx.showTestCodes) out.dev_code = code;
  return out;
}

/** Checks a code and uses it up. Throws BAD_CODE when wrong, expired or tried too often. */
async function useCode(ctx, { phone, code, purpose }) {
  const now = ctx.now();
  const row = await ctx.db('otp_codes').where({ phone, purpose }).whereNull('used_at').where('expires_at', '>', now)
    .orderBy('created_at', 'desc').first();
  const given = String(code || '').trim();
  if (!row || !/^\d{6}$/.test(given)) throw new HttpError(400, 'BAD_CODE', 'Wrong or expired code. Ask for a new one.');
  const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(hash(ctx, phone, given)));
  if (!ok) {
    const tries = row.tries + 1;
    await ctx.db('otp_codes').where({ id: row.id }).update({ tries, ...(tries >= MAX_TRIES ? { used_at: now } : {}) });
    throw new HttpError(400, 'BAD_CODE', tries >= MAX_TRIES ? 'Too many wrong tries. Ask for a new code.' : 'Wrong code. Check the SMS and try again.');
  }
  const n = await ctx.db('otp_codes').where({ id: row.id }).whereNull('used_at').update({ used_at: now });
  if (!n) throw new HttpError(400, 'BAD_CODE', 'This code was already used. Ask for a new one.');
}

/** Log in with phone + code. Returns the user row; the number counts as verified. */
async function login(ctx, body) {
  requireFields(body, ['phone', 'code']);
  const phone = String(body.phone).trim();
  checkPhone(phone);
  await useCode(ctx, { phone, code: body.code, purpose: 'login' });
  await ctx.db('users').where({ phone }).update({ phone_verified_at: ctx.now() });
  return ctx.db('users').where({ phone }).first();
}

/**
 * Create a patient account with phone + code + name, no password. (A random password hash is
 * stored, so password login stays closed until they set one.)
 */
async function register(ctx, body) {
  requireFields(body, ['phone', 'code', 'name']);
  const phone = String(body.phone).trim();
  const name = String(body.name).trim();
  checkPhone(phone);
  if (!name || name.length > 100) throw new HttpError(400, 'INVALID_FIELD', 'Name is not valid');
  await useCode(ctx, { phone, code: body.code, purpose: 'register' });
  if (await ctx.db('users').where({ phone }).first()) throw new HttpError(409, 'PHONE_TAKEN', 'This number already has an account');
  const now = ctx.now();
  const [id] = await ctx.db('users').insert({
    name, phone, password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), role: 'patient',
    phone_verified_at: now, created_at: now,
  });
  return ctx.db('users').where({ id }).first();
}

module.exports = { sendCode, login, register, VALID_MIN, MAX_TRIES, MAX_PER_HOUR };
