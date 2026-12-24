const notify = require('./notify');
const crypto = require('node:crypto');
const { isMysql } = require('../db');
const {
  HttpError, round2, toDate, toIso, todayIn, dayOfWeek, daysBetween, zonedTime,
} = require('../lib/util');

// Statuses of a patient still waiting to be seen (counted as "before you").
const ACTIVE = ['booked', 'waiting', 'in_progress'];
// 'booked' = has a serial, not arrived yet. 'waiting' = checked in at the chamber.
const WAITING = ['booked', 'waiting'];

// Weight of the newest measured gap in the moving average of minutes per patient.
const AVG_WEIGHT = 0.3;
// Gaps outside this range (staff forgot to press "Next", or double-pressed) are not measured.
const MIN_GAP_MIN = 1;
const MAX_GAP_MIN = 120;
const DEFAULT_AVG = 10;
// A skipped patient who checks in later is called after at most this many more patients.
const REJOIN_AFTER = 2;
// Extra minutes added to the travel time for "leave home by".
const LEAVE_BUFFER_MIN = 10;
const MAX_DELAY_MIN = 240;

function forUpdate(ctx, query) {
  return isMysql(ctx.db) ? query.forUpdate() : query;
}

/** The chamber's most recent measured minutes per patient, so a new day starts from real data. */
async function latestAvg(trx, chamberId) {
  const row = await trx('queue_status')
    .where({ chamber_id: chamberId })
    .orderBy('date', 'desc')
    .first('avg_minutes_per_patient');
  return row ? Number(row.avg_minutes_per_patient) : DEFAULT_AVG;
}

/** Makes sure the queue row for (chamber, date) exists and locks it until the transaction ends. */
async function lockQueue(ctx, trx, chamber, date) {
  const select = () => forUpdate(ctx, trx('queue_status').where({ chamber_id: chamber.id, date })).first();
  const row = await select();
  if (row) return row;
  const insert = trx('queue_status').insert({
    chamber_id: chamber.id,
    doctor_id: chamber.doctor_id,
    date,
    avg_minutes_per_patient: await latestAvg(trx, chamber.id),
  });
  await (isMysql(ctx.db) ? insert.onConflict().ignore() : insert.onConflict(['chamber_id', 'date']).ignore());
  return select();
}

/**
 * Runs fn in a transaction.
 *
 * MySQL uses READ COMMITTED here. Under its default (REPEATABLE READ) a
 * transaction keeps reading the snapshot taken at its first query, so after
 * waiting for the queue lock it would still see the old highest serial and
 * try to insert a serial that another booking had just taken.
 *
 * If MySQL picks the transaction as a deadlock victim (two first bookings of a
 * day racing to create the queue row), it is safe to run it again.
 */
async function transaction(ctx, fn) {
  const options = isMysql(ctx.db) ? { isolationLevel: 'read committed' } : undefined;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await ctx.db.transaction(fn, options);
    } catch (err) {
      const retryable = err && (err.code === 'ER_LOCK_DEADLOCK' || err.code === 'ER_LOCK_WAIT_TIMEOUT');
      if (!retryable || attempt >= 3) throw err;
    }
  }
}

async function getDoctor(ctx, doctorId, trx = ctx.db) {
  const doctor = await trx('doctors').where({ id: doctorId }).first();
  if (!doctor || !doctor.active) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
  return doctor;
}

/** Patients can book only doctors whose BMDC number the admin has verified (F6, F13). */
function assertVerified(doctor) {
  if (doctor.status !== 'approved') {
    throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'This doctor is not taking serials yet (waiting for verification)');
  }
  return doctor;
}

async function getSchedule(ctx, chamberId, date, trx = ctx.db) {
  return trx('schedules').where({ chamber_id: chamberId, day_of_week: dayOfWeek(date) }).first();
}

/** The chamber again inside a transaction (it may have been switched off meanwhile). */
async function getChamber(trx, chamberId) {
  const c = await trx('chambers').where({ id: chamberId }).first();
  if (!c || !c.active) throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'Chamber not found');
  return c;
}

/** The doctor's leave that covers this date, or undefined. */
async function leaveOn(trx, doctorId, date) {
  return trx('doctor_leaves')
    .where({ doctor_id: doctorId })
    .where('from_date', '<=', date)
    .where('to_date', '>=', date)
    .first();
}

async function countActiveBookings(trx, chamberId, date) {
  const row = await trx('appointments')
    .where({ chamber_id: chamberId, date })
    .whereNot('status', 'cancelled')
    .count({ n: '*' })
    .first();
  return Number(row.n);
}

async function nextSerial(trx, chamberId, date) {
  const row = await trx('appointments').where({ chamber_id: chamberId, date }).max({ m: 'serial_no' }).first();
  return Number(row.m || 0) + 1;
}

// ---------------------------------------------------------------------------
// Call order and expected time (F1, F2)
// ---------------------------------------------------------------------------

/**
 * Patients are called in this order. Normally it is the serial number. A skipped patient who
 * rejoins gets rejoin_after + 0.5: after the patient with serial rejoin_after, before the next one.
 */
function callKey(a) {
  return a.rejoin_after !== null && a.rejoin_after !== undefined ? a.rejoin_after + 0.5 : a.serial_no;
}

/** Skipped = passed by "Next" while not checked in. Not counted until they check in. */
function isSkipped(a) {
  return a.status === 'booked' && !!a.skipped_at;
}

/** How many patients will be seen before `target` (the one with the doctor counts too). */
function patientsAhead(appts, target) {
  return appts.filter((x) => {
    if (x.id === target.id) return false;
    if (x.status === 'in_progress') return true;
    if (!WAITING.includes(x.status) || isSkipped(x)) return false;
    return callKey(x) < callKey(target);
  }).length;
}

/** Running-late notice, if one is set: { minutes, note, until }. */
function activeDelay(q, sessionStart) {
  if (!q || !(Number(q.delay_minutes) > 0)) return null;
  const setAt = toDate(q.delay_set_at) || new Date();
  // "30 minutes late" said before the session starts means 30 minutes after the start time.
  const from = sessionStart && !(q.current_serial > 0) && sessionStart > setAt ? sessionStart : setAt;
  return {
    minutes: Number(q.delay_minutes),
    note: q.delay_note || null,
    until: new Date(from.getTime() + Number(q.delay_minutes) * 60000),
  };
}

/**
 * When the next patient will be called: now if the queue is running, otherwise the session
 * start time, moved later by a running-late notice. Null for past dates.
 */
function queueStart(ctx, { date, schedule, q }) {
  const now = ctx.now();
  const today = todayIn(ctx.tz, now);
  if (date < today) return { start: null, delay: null, sessionStart: null };
  const sessionStart = schedule ? zonedTime(date, String(schedule.start_time).slice(0, 5), ctx.tz) : null;
  const started = !!(q && q.current_serial > 0);
  let start;
  if (date > today) start = sessionStart || now;
  else if (started || !sessionStart) start = now;
  else start = sessionStart > now ? sessionStart : now;
  const delay = activeDelay(q, sessionStart);
  if (delay && delay.until > start) start = delay.until;
  return { start, delay, sessionStart };
}

function addMinutes(date, minutes) {
  return new Date(date.getTime() + Math.round(minutes) * 60000);
}

/** Expected call time for a patient with `ahead` patients before them. */
function expectedTime(start, ahead, avg) {
  return start ? addMinutes(start, ahead * avg) : null;
}

/** The queue's average minutes per patient, or the chamber's last measured one for a day not started. */
async function avgFor(trx, chamberId, q) {
  return q ? Number(q.avg_minutes_per_patient) : latestAvg(trx, chamberId);
}

/** The 4-digit code shown at the chamber desk. A patient needs it to check in from their phone. */
function checkinCode(ctx, chamberId, date) {
  const hex = crypto.createHmac('sha256', ctx.jwtSecret).update(`checkin:chamber:${chamberId}:${date}`).digest('hex');
  return String(parseInt(hex.slice(0, 8), 16) % 10000).padStart(4, '0');
}

// ---------------------------------------------------------------------------
// Booking
// ---------------------------------------------------------------------------

/** Free serials in a chamber on a date, and the expected time if you book now. */
async function slots(ctx, chamber, date) {
  const doctorId = chamber.doctor_id;
  assertVerified(await getDoctor(ctx, doctorId));
  const schedule = await getSchedule(ctx, chamber.id, date);
  const today = todayIn(ctx.tz, ctx.now());
  const ahead = daysBetween(today, date);
  const leave = await leaveOn(ctx.db, doctorId, date);
  let reason = null;
  if (ahead < 0) reason = 'DATE_IN_PAST';
  else if (ahead > ctx.maxBookingDaysAhead) reason = 'DATE_TOO_FAR';
  else if (leave) reason = 'ON_LEAVE';
  else if (!schedule) reason = 'NO_SCHEDULE';
  const booked = await countActiveBookings(ctx.db, chamber.id, date);
  const max = schedule ? schedule.max_patients : 0;
  if (!reason && booked >= max) reason = 'FULL';

  let expectedIfBookedNow = null;
  if (!reason) {
    const q = await ctx.db('queue_status').where({ chamber_id: chamber.id, date }).first();
    const appts = await ctx.db('appointments').where({ chamber_id: chamber.id, date }).whereIn('status', ACTIVE);
    const ahead2 = appts.filter((a) => !isSkipped(a)).length;
    const { start } = queueStart(ctx, { date, schedule, q });
    expectedIfBookedNow = toIso(expectedTime(start, ahead2, await avgFor(ctx.db, chamber.id, q)));
  }

  return {
    doctor_id: doctorId,
    chamber_id: chamber.id,
    chamber_name: chamber.name,
    date,
    available: reason === null,
    reason,
    leave: leave ? { from_date: leave.from_date, to_date: leave.to_date, reason: leave.reason } : null,
    schedule: schedule
      ? { start_time: String(schedule.start_time).slice(0, 5), end_time: String(schedule.end_time).slice(0, 5), max_patients: max }
      : null,
    booked,
    remaining: Math.max(0, max - booked),
    expected_at_if_booked_now: expectedIfBookedNow,
  };
}

/**
 * Books the next serial. Runs in one transaction with the queue row locked,
 * so two patients booking at the same moment never get the same number
 * (the UNIQUE key one_serial is the second line of defence).
 * The expected time is saved with the booking (F1), to measure accuracy later.
 */
async function book(ctx, { patientId, chamber: picked, date }) {
  const doctorId = picked.doctor_id;
  return transaction(ctx, async (trx) => {
    assertVerified(await getDoctor(ctx, doctorId, trx));
    const chamber = await getChamber(trx, picked.id);
    const today = todayIn(ctx.tz, ctx.now());
    const ahead = daysBetween(today, date);
    if (ahead < 0) throw new HttpError(400, 'DATE_IN_PAST', 'This date has passed');
    if (ahead > ctx.maxBookingDaysAhead) {
      throw new HttpError(400, 'DATE_TOO_FAR', `You can book at most ${ctx.maxBookingDaysAhead} days ahead`);
    }
    if (await leaveOn(trx, doctorId, date)) throw new HttpError(409, 'ON_LEAVE', 'The doctor is on leave on this date');
    const schedule = await getSchedule(ctx, chamber.id, date, trx);
    if (!schedule) throw new HttpError(400, 'NO_SCHEDULE', 'The doctor does not sit in this chamber on this day');

    const q = await lockQueue(ctx, trx, chamber, date);

    // One active serial per patient per doctor per day, whichever chamber.
    const existing = await trx('appointments')
      .where({ patient_id: patientId, doctor_id: doctorId, date })
      .whereNot('status', 'cancelled')
      .first();
    if (existing) throw new HttpError(409, 'ALREADY_BOOKED', 'You already have a serial with this doctor on this date');

    const booked = await countActiveBookings(trx, chamber.id, date);
    if (booked >= schedule.max_patients) throw new HttpError(409, 'FULL', 'No serial left');

    const serialNo = await nextSerial(trx, chamber.id, date);
    const appts = await trx('appointments').where({ chamber_id: chamber.id, date }).whereIn('status', ACTIVE);
    const { start } = queueStart(ctx, { date, schedule, q });
    const expected = expectedTime(start, appts.filter((a) => !isSkipped(a)).length, Number(q.avg_minutes_per_patient));

    const [id] = await trx('appointments').insert({
      patient_id: patientId,
      doctor_id: doctorId,
      chamber_id: chamber.id,
      date,
      serial_no: serialNo,
      status: 'booked',
      is_walk_in: false,
      booked_at: ctx.now(),
      expected_at: expected,
    });
    await notify.booked(ctx, trx, id); // F14: "Serial #12 booked, about 7:40 PM"
    return getAppointment(ctx, id, trx);
  });
}

/** Staff adds a walk-in patient for today. The daily limit does not apply: staff decide at the desk. */
async function addWalkIn(ctx, { chamber: picked, name, phone }) {
  const date = todayIn(ctx.tz, ctx.now());
  return transaction(ctx, async (trx) => {
    assertVerified(await getDoctor(ctx, picked.doctor_id, trx));
    const chamber = await getChamber(trx, picked.id);
    await lockQueue(ctx, trx, chamber, date);
    const user = phone ? await trx('users').where({ phone }).first() : null;
    const serialNo = await nextSerial(trx, chamber.id, date);
    const [id] = await trx('appointments').insert({
      patient_id: user ? user.id : null,
      patient_name: name,
      patient_phone: phone || null,
      doctor_id: chamber.doctor_id,
      chamber_id: chamber.id,
      date,
      serial_no: serialNo,
      // A walk-in is standing at the desk, so they are already checked in.
      status: 'waiting',
      checked_in_at: ctx.now(),
      is_walk_in: true,
      booked_at: ctx.now(),
    });
    return getAppointment(ctx, id, trx);
  });
}

async function getAppointment(ctx, id, trx = ctx.db) {
  const row = await trx('appointments as a')
    .leftJoin('users as p', 'p.id', 'a.patient_id')
    .join('doctors as d', 'd.id', 'a.doctor_id')
    .join('users as du', 'du.id', 'd.user_id')
    .leftJoin('chambers as c', 'c.id', 'a.chamber_id')
    .select(
      'a.*',
      'p.name as account_name',
      'p.phone as account_phone',
      'du.name as doctor_name',
      'd.specialty',
      'c.name as chamber',
      'c.room as chamber_room'
    )
    .where('a.id', id)
    .first();
  return row ? formatAppointment(row) : null;
}

function formatAppointment(row) {
  return {
    id: row.id,
    doctor_id: row.doctor_id,
    doctor_name: row.doctor_name,
    specialty: row.specialty,
    chamber_id: row.chamber_id,
    chamber: row.chamber,
    chamber_room: row.chamber_room || null,
    patient_id: row.patient_id,
    patient_name: row.patient_name || row.account_name || null,
    patient_phone: row.patient_phone || row.account_phone || null,
    date: row.date,
    serial_no: row.serial_no,
    status: row.status,
    skipped: isSkipped(row),
    is_walk_in: !!row.is_walk_in,
    cancel_reason: row.cancel_reason || null,
    booked_at: toIso(row.booked_at),
    expected_at: toIso(row.expected_at),
    checked_in_at: toIso(row.checked_in_at),
    called_at: toIso(row.called_at),
    done_at: toIso(row.done_at),
  };
}

async function cancel(ctx, { appointmentId, patientId }) {
  const appt = await ctx.db('appointments').where({ id: appointmentId }).first();
  if (!appt || appt.patient_id !== patientId) {
    throw new HttpError(404, 'APPOINTMENT_NOT_FOUND', 'Booking not found');
  }
  if (appt.status !== 'booked' && appt.status !== 'waiting') {
    throw new HttpError(409, 'CANNOT_CANCEL', `A booking that is ${appt.status} cannot be cancelled`);
  }
  await ctx.db('appointments').where({ id: appointmentId }).update({ status: 'cancelled', cancel_reason: 'patient' });
  return getAppointment(ctx, appointmentId);
}

// ---------------------------------------------------------------------------
// Check-in, skip and rejoin (F2)
// ---------------------------------------------------------------------------

/**
 * Marks a patient as arrived. A patient checks in with the code shown at the desk; staff need no code.
 * A skipped patient rejoins: they are called after at most REJOIN_AFTER more patients.
 */
async function checkIn(ctx, { appointmentId, user, code, assertCanManage }) {
  return transaction(ctx, async (trx) => {
    const appt = await trx('appointments').where({ id: appointmentId }).first();
    if (!appt) throw new HttpError(404, 'APPOINTMENT_NOT_FOUND', 'Booking not found');
    if (user.role === 'patient') {
      if (appt.patient_id !== user.id) throw new HttpError(404, 'APPOINTMENT_NOT_FOUND', 'Booking not found');
      if (String(code || '').trim() !== checkinCode(ctx, appt.chamber_id, appt.date)) {
        throw new HttpError(400, 'WRONG_CODE', 'Wrong check-in code. Ask the staff at the desk for today\'s code.');
      }
    } else {
      assertCanManage(user, appt.doctor_id);
    }
    if (appt.date !== todayIn(ctx.tz, ctx.now())) {
      throw new HttpError(409, 'NOT_TODAY', 'You can check in only on the day of your serial');
    }
    if (appt.status === 'waiting') return getAppointment(ctx, appt.id, trx);
    if (appt.status !== 'booked') {
      throw new HttpError(409, 'INVALID_STATUS', `A booking that is ${appt.status} cannot check in`);
    }

    const q = await lockQueue(ctx, trx, { id: appt.chamber_id, doctor_id: appt.doctor_id }, appt.date);
    const update = { status: 'waiting', checked_in_at: ctx.now() };
    if (appt.skipped_at) {
      const current = await trx('appointments')
        .where({ chamber_id: appt.chamber_id, date: appt.date, status: 'in_progress' })
        .first();
      const currentKey = current ? Math.floor(callKey(current)) : q.current_serial;
      update.rejoin_after = currentKey + REJOIN_AFTER;
    }
    await trx('appointments').where({ id: appt.id }).update(update);
    return getAppointment(ctx, appt.id, trx);
  });
}

// ---------------------------------------------------------------------------
// Live queue
// ---------------------------------------------------------------------------

function formatQueue(q, chamber) {
  return {
    chamber_id: chamber.id,
    chamber_name: chamber.name,
    chamber_room: chamber.room || null,
    current_serial: q ? q.current_serial : 0,
    is_paused: q ? !!q.is_paused : false,
    avg_minutes_per_patient: q ? Number(q.avg_minutes_per_patient) : DEFAULT_AVG,
    require_checkin: !!chamber.require_checkin,
  };
}

function formatDelay(delay) {
  return delay ? { minutes: delay.minutes, note: delay.note, until: toIso(delay.until) } : null;
}

/**
 * Live queue: now serving, counts, running-late and leave notices, and (for a logged-in patient)
 * their own place, expected time and "leave home by" time.
 */
async function queueView(ctx, { chamber, date, user }) {
  const doctorId = chamber.doctor_id;
  await getDoctor(ctx, doctorId);
  const q = await ctx.db('queue_status').where({ chamber_id: chamber.id, date }).first();
  const schedule = await getSchedule(ctx, chamber.id, date);
  const leave = await leaveOn(ctx.db, doctorId, date);
  const status = formatQueue(q, chamber);
  const avg = await avgFor(ctx.db, chamber.id, q);
  const appts = await ctx.db('appointments')
    .select('id', 'patient_id', 'serial_no', 'status', 'skipped_at', 'rejoin_after', 'checked_in_at', 'expected_at')
    .where({ chamber_id: chamber.id, date })
    .orderBy('serial_no');
  const { start, delay } = queueStart(ctx, { date, schedule, q });
  const now = ctx.now();
  const today = todayIn(ctx.tz, now);

  const nowServing = appts.find((a) => a.status === 'in_progress') || null;
  const waiting = appts.filter((a) => WAITING.includes(a.status) && !isSkipped(a));

  let mine = null;
  if (user && user.role === 'patient') {
    const a = appts.find((x) => x.patient_id === user.id && x.status !== 'cancelled');
    if (a) {
      const isActive = WAITING.includes(a.status);
      const before = isActive ? patientsAhead(appts, a) : 0;
      const expected = isActive && !isSkipped(a) ? expectedTime(start, before, avg) : null;
      const travel = Number(user.travel_minutes ?? 30);
      const leaveBy = expected ? addMinutes(expected, -(travel + LEAVE_BUFFER_MIN)) : null;
      const delayLeft = delay && delay.until > now ? Math.round((delay.until - now) / 60000) : 0;
      mine = {
        appointment_id: a.id,
        serial_no: a.serial_no,
        status: a.status,
        skipped: isSkipped(a),
        checked_in: a.status === 'waiting' || !!a.checked_in_at,
        can_check_in: a.status === 'booked' && date === today,
        patients_before_you: before,
        estimated_wait_minutes: isActive ? Math.round(before * avg) + delayLeft : 0,
        expected_at: toIso(expected),
        booked_expected_at: toIso(a.expected_at),
        travel_minutes: travel,
        leave_by: toIso(leaveBy),
        leave_now: !!leaveBy && leaveBy <= now,
      };
    }
  }

  return {
    doctor_id: doctorId,
    date,
    ...status,
    now_serving: nowServing ? nowServing.serial_no : null,
    waiting_count: waiting.length,
    total: appts.filter((a) => a.status !== 'cancelled').length,
    session: schedule
      ? { start_time: String(schedule.start_time).slice(0, 5), end_time: String(schedule.end_time).slice(0, 5) }
      : null,
    next_call_at: toIso(start),
    delay: formatDelay(delay),
    leave: leave ? { from_date: leave.from_date, to_date: leave.to_date, reason: leave.reason } : null,
    mine,
  };
}

/** Full patient list for staff and doctors, with today's check-in code. */
async function queueList(ctx, { chamber: picked, date }) {
  const doctorId = picked.doctor_id;
  await getDoctor(ctx, doctorId);
  const chamber = await ctx.db('chambers').where({ id: picked.id }).first();
  const q = await ctx.db('queue_status').where({ chamber_id: chamber.id, date }).first();
  const schedule = await getSchedule(ctx, chamber.id, date);
  const rows = await ctx.db('appointments as a')
    .leftJoin('users as p', 'p.id', 'a.patient_id')
    .join('doctors as d', 'd.id', 'a.doctor_id')
    .join('users as du', 'du.id', 'd.user_id')
    .leftJoin('chambers as c', 'c.id', 'a.chamber_id')
    .select('a.*', 'p.name as account_name', 'p.phone as account_phone', 'du.name as doctor_name', 'd.specialty',
      'c.name as chamber', 'c.room as chamber_room')
    .where({ 'a.chamber_id': chamber.id, 'a.date': date })
    .orderBy('a.serial_no');
  const { delay } = queueStart(ctx, { date, schedule, q });
  const appointments = rows
    .sort((x, y) => callKey(x) - callKey(y))
    .map(formatAppointment);
  return {
    doctor_id: doctorId,
    date,
    ...formatQueue(q, chamber),
    session: schedule
      ? { start_time: String(schedule.start_time).slice(0, 5), end_time: String(schedule.end_time).slice(0, 5) }
      : null,
    delay: formatDelay(delay),
    checkin_code: checkinCode(ctx, chamber.id, date),
    appointments,
  };
}

/**
 * "Next patient": the patient being seen is done, the next patient in call order is called.
 * With check-in turned on, only checked-in patients are called; anyone before them who has
 * not arrived is skipped (they rejoin when they check in).
 * The real gap since the last call updates the average minutes per patient.
 * Pressing Next also clears a running-late notice: the doctor is here.
 */
async function callNext(ctx, { chamber: picked }) {
  const date = todayIn(ctx.tz, ctx.now());
  const now = ctx.now();
  await transaction(ctx, async (trx) => {
    await getDoctor(ctx, picked.doctor_id, trx);
    const chamber = await getChamber(trx, picked.id);
    const q = await lockQueue(ctx, trx, chamber, date);
    if (q.is_paused) throw new HttpError(409, 'QUEUE_PAUSED', 'Resume the queue first');

    await trx('appointments')
      .where({ chamber_id: chamber.id, date, status: 'in_progress' })
      .update({ status: 'done', done_at: now });

    const open = (await trx('appointments').where({ chamber_id: chamber.id, date }).whereIn('status', WAITING))
      .sort((x, y) => callKey(x) - callKey(y));
    const next = chamber.require_checkin
      ? open.find((a) => a.status === 'waiting')
      : open[0];

    if (next && chamber.require_checkin) {
      const skip = open
        .filter((a) => a.status === 'booked' && !a.skipped_at && callKey(a) < callKey(next))
        .map((a) => a.id);
      if (skip.length) await trx('appointments').whereIn('id', skip).update({ skipped_at: now });
    }

    let avg = Number(q.avg_minutes_per_patient);
    const last = toDate(q.last_called_at);
    if (last) {
      const gap = (now.getTime() - last.getTime()) / 60000;
      if (gap >= MIN_GAP_MIN && gap <= MAX_GAP_MIN) avg = round2((1 - AVG_WEIGHT) * avg + AVG_WEIGHT * gap);
    }

    if (next) {
      await trx('appointments').where({ id: next.id }).update({ status: 'in_progress', called_at: now });
      // F14: "you're next" and "3 patients before you, start coming".
      const rest = open.filter((a) => a.id !== next.id);
      const order = chamber.require_checkin
        ? [...rest.filter((a) => a.status === 'waiting'), ...rest.filter((a) => a.status !== 'waiting')]
        : rest;
      await notify.afterNext(ctx, trx, order);
    }
    await trx('queue_status')
      .where({ chamber_id: chamber.id, date })
      .update({
        current_serial: next ? next.serial_no : q.current_serial,
        avg_minutes_per_patient: avg,
        last_called_at: next ? now : null,
        delay_minutes: 0,
        delay_note: null,
        delay_set_at: null,
      });
  });
  return queueList(ctx, { chamber: picked, date });
}

/** Pausing (e.g. the doctor stepped out) stops "Next". Resuming does not count the pause as a patient's time. */
async function setPaused(ctx, { chamber, paused }) {
  const date = todayIn(ctx.tz, ctx.now());
  await transaction(ctx, async (trx) => {
    await getDoctor(ctx, chamber.doctor_id, trx);
    await lockQueue(ctx, trx, chamber, date);
    const update = { is_paused: paused };
    if (!paused) update.last_called_at = null;
    await trx('queue_status').where({ chamber_id: chamber.id, date }).update(update);
  });
  return queueList(ctx, { chamber, date });
}

/** "Doctor running late by N minutes" for today (F3). 0 minutes clears it. */
async function setDelay(ctx, { chamber, minutes, note }) {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_DELAY_MIN) {
    throw new HttpError(400, 'INVALID_FIELD', `minutes must be 0-${MAX_DELAY_MIN}`);
  }
  const text = note ? String(note).trim().slice(0, 200) : null;
  const date = todayIn(ctx.tz, ctx.now());
  await transaction(ctx, async (trx) => {
    await getDoctor(ctx, chamber.doctor_id, trx);
    await lockQueue(ctx, trx, chamber, date);
    await trx('queue_status').where({ chamber_id: chamber.id, date }).update(
      minutes > 0
        ? { delay_minutes: minutes, delay_note: text || null, delay_set_at: ctx.now() }
        : { delay_minutes: 0, delay_note: null, delay_set_at: null }
    );
    if (minutes > 0) await notify.late(ctx, trx, { chamberId: chamber.id, date, minutes }); // F14
  });
  return queueList(ctx, { chamber, date });
}

/** Turns check-in (with skip and rejoin) on or off for a chamber. */
async function setRequireCheckin(ctx, { chamber, requireCheckin }) {
  await getDoctor(ctx, chamber.doctor_id);
  await ctx.db('chambers').where({ id: chamber.id }).update({ require_checkin: requireCheckin });
  return queueList(ctx, { chamber, date: todayIn(ctx.tz, ctx.now()) });
}

const MARKABLE = {
  done: ['booked', 'waiting', 'in_progress'],
  no_show: ['booked', 'waiting', 'in_progress'],
};

async function mark(ctx, { appointmentId, status, user, assertCanManage }) {
  const appt = await ctx.db('appointments').where({ id: appointmentId }).first();
  if (!appt) throw new HttpError(404, 'APPOINTMENT_NOT_FOUND', 'Booking not found');
  assertCanManage(user, appt.doctor_id);
  if (!MARKABLE[status].includes(appt.status)) {
    throw new HttpError(409, 'INVALID_STATUS', `A booking that is ${appt.status} cannot be marked ${status}`);
  }
  const update = { status };
  if (status === 'done') update.done_at = ctx.now();
  await ctx.db('appointments').where({ id: appointmentId }).update(update);
  return getAppointment(ctx, appointmentId);
}

// ---------------------------------------------------------------------------
// Leave (F4)
// ---------------------------------------------------------------------------

function formatLeave(l) {
  return { id: l.id, doctor_id: l.doctor_id, from_date: l.from_date, to_date: l.to_date, reason: l.reason || null };
}

/** Leaves that have not ended yet. */
async function listLeaves(ctx, doctorId) {
  const today = todayIn(ctx.tz, ctx.now());
  const rows = await ctx.db('doctor_leaves')
    .where({ doctor_id: doctorId })
    .where('to_date', '>=', today)
    .orderBy('from_date');
  return rows.map(formatLeave);
}

/**
 * Blocks the dates and cancels every booking in them, in one transaction.
 * Patients see "Cancelled: doctor on leave" in My bookings.
 */
async function addLeave(ctx, { doctorId, fromDate, toDate, reason }) {
  const today = todayIn(ctx.tz, ctx.now());
  if (fromDate > toDate) throw new HttpError(400, 'INVALID_FIELD', 'The first day must be before the last day');
  if (fromDate < today) throw new HttpError(400, 'DATE_IN_PAST', 'This date has passed');
  if (daysBetween(fromDate, toDate) > 90) throw new HttpError(400, 'INVALID_FIELD', 'A leave can be at most 90 days');
  return transaction(ctx, async (trx) => {
    await getDoctor(ctx, doctorId, trx);
    const [id] = await trx('doctor_leaves').insert({
      doctor_id: doctorId,
      from_date: fromDate,
      to_date: toDate,
      reason: reason ? String(reason).trim().slice(0, 200) || null : null,
      created_at: ctx.now(),
    });
    const ids = await trx('appointments')
      .where({ doctor_id: doctorId })
      .whereBetween('date', [fromDate, toDate])
      .whereIn('status', WAITING)
      .pluck('id');
    const cancelled = ids.length
      ? await trx('appointments').whereIn('id', ids).update({ status: 'cancelled', cancel_reason: 'doctor_leave' })
      : 0;
    await notify.leave(ctx, trx, ids); // F14: "doctor on leave, your serial is cancelled"
    const leave = await trx('doctor_leaves').where({ id }).first();
    return { leave: formatLeave(leave), cancelled_bookings: Number(cancelled) };
  });
}

/** Removes a leave. Bookings it cancelled stay cancelled; patients book again. */
async function removeLeave(ctx, { doctorId, leaveId }) {
  const n = await ctx.db('doctor_leaves').where({ id: leaveId, doctor_id: doctorId }).del();
  if (!n) throw new HttpError(404, 'LEAVE_NOT_FOUND', 'Leave not found');
}

module.exports = {
  slots,
  book,
  addWalkIn,
  cancel,
  checkIn,
  getAppointment,
  formatAppointment,
  queueView,
  queueList,
  callNext,
  setPaused,
  setDelay,
  setRequireCheckin,
  mark,
  listLeaves,
  addLeave,
  removeLeave,
  checkinCode,
};
