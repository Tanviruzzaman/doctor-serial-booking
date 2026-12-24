class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.details = details; // extra fields for the client, e.g. which hospital already exists
  }
}

const PHONE_RE = /^01[3-9]\d{8}$/; // Bangladesh mobile number, 11 digits
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Today's date as YYYY-MM-DD in the clinic's time zone. */
function todayIn(tz, now) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date. */
function dayOfWeek(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

/** Whole days from date a to date b (both YYYY-MM-DD). */
function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}

/** MySQL returns Date objects, SQLite returns epoch milliseconds. */
function toDate(v) {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'number') return new Date(v);
  const d = new Date(String(v).includes('T') ? v : `${String(v).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toIso(v) {
  const d = toDate(v);
  return d ? d.toISOString() : null;
}

/** Milliseconds the time zone is ahead of UTC at this instant (Asia/Dhaka: +6 h). */
function tzOffsetMs(tz, instant) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(instant).map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** The instant of a clock time (HH:MM) on a date (YYYY-MM-DD) in the time zone. */
function zonedTime(dateStr, time, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [h, min] = String(time).split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, min);
  return new Date(guess - tzOffsetMs(tz, new Date(guess)));
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function requireFields(body, fields) {
  for (const f of fields) {
    if (body[f] === undefined || body[f] === null || body[f] === '') {
      throw new HttpError(400, 'MISSING_FIELD', `${f} is required`);
    }
  }
}

function toId(v, name = 'id') {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'INVALID_FIELD', `${name} is not valid`);
  return n;
}

module.exports = {
  HttpError,
  PHONE_RE,
  TIME_RE,
  todayIn,
  isValidDate,
  dayOfWeek,
  daysBetween,
  toDate,
  toIso,
  zonedTime,
  round2,
  requireFields,
  toId,
};
