const { isMysql } = require('../db');
const { HttpError, round2, toDate, toIso, todayIn, dayOfWeek, daysBetween } = require('../lib/util');

// Statuses of a patient still waiting to be seen (counted as "before you").
const ACTIVE = ['booked', 'waiting', 'in_progress'];
const WAITING = ['booked', 'waiting'];

// Weight of the newest measured gap in the moving average of minutes per patient.
const AVG_WEIGHT = 0.3;
// Gaps outside this range (staff forgot to press "Next", or double-pressed) are not measured.
const MIN_GAP_MIN = 1;
const MAX_GAP_MIN = 120;

function forUpdate(ctx, query) {
  return isMysql(ctx.db) ? query.forUpdate() : query;
}

/** Makes sure the queue row for (doctor, date) exists and locks it until the transaction ends. */
async function lockQueue(ctx, trx, doctorId, date) {
  const select = () => forUpdate(ctx, trx('queue_status').where({ doctor_id: doctorId, date })).first();
  const row = await select();
  if (row) return row;
  const insert = trx('queue_status').insert({ doctor_id: doctorId, date });
  await (isMysql(ctx.db) ? insert.onConflict().ignore() : insert.onConflict(['doctor_id', 'date']).ignore());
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

async function getSchedule(ctx, doctorId, date, trx = ctx.db) {
  return trx('schedules').where({ doctor_id: doctorId, day_of_week: dayOfWeek(date) }).first();
}

async function countActiveBookings(trx, doctorId, date) {
  const row = await trx('appointments')
    .where({ doctor_id: doctorId, date })
    .whereNot('status', 'cancelled')
    .count({ n: '*' })
    .first();
  return Number(row.n);
}

async function nextSerial(trx, doctorId, date) {
  const row = await trx('appointments').where({ doctor_id: doctorId, date }).max({ m: 'serial_no' }).first();
  return Number(row.m || 0) + 1;
}

/** Free serials for a doctor on a date. */
async function slots(ctx, doctorId, date) {
  await getDoctor(ctx, doctorId);
  const schedule = await getSchedule(ctx, doctorId, date);
  const today = todayIn(ctx.tz, ctx.now());
  const ahead = daysBetween(today, date);
  let reason = null;
  if (ahead < 0) reason = 'DATE_IN_PAST';
  else if (ahead > ctx.maxBookingDaysAhead) reason = 'DATE_TOO_FAR';
  else if (!schedule) reason = 'NO_SCHEDULE';
  const booked = await countActiveBookings(ctx.db, doctorId, date);
  const max = schedule ? schedule.max_patients : 0;
  if (!reason && booked >= max) reason = 'FULL';
  return {
    doctor_id: doctorId,
    date,
    available: reason === null,
    reason,
    schedule: schedule
      ? { start_time: schedule.start_time, end_time: schedule.end_time, max_patients: max }
      : null,
    booked,
    remaining: Math.max(0, max - booked),
  };
}

/**
 * Books the next serial. Runs in one transaction with the queue row locked,
 * so two patients booking at the same moment never get the same number
 * (the UNIQUE key one_serial is the second line of defence).
 */
async function book(ctx, { patientId, doctorId, date }) {
  return transaction(ctx, async (trx) => {
    await getDoctor(ctx, doctorId, trx);
    const today = todayIn(ctx.tz, ctx.now());
    const ahead = daysBetween(today, date);
    if (ahead < 0) throw new HttpError(400, 'DATE_IN_PAST', 'This date has passed');
    if (ahead > ctx.maxBookingDaysAhead) {
      throw new HttpError(400, 'DATE_TOO_FAR', `You can book at most ${ctx.maxBookingDaysAhead} days ahead`);
    }
    const schedule = await getSchedule(ctx, doctorId, date, trx);
    if (!schedule) throw new HttpError(400, 'NO_SCHEDULE', 'The doctor does not sit on this day');

    await lockQueue(ctx, trx, doctorId, date);

    const existing = await trx('appointments')
      .where({ patient_id: patientId, doctor_id: doctorId, date })
      .whereNot('status', 'cancelled')
      .first();
    if (existing) throw new HttpError(409, 'ALREADY_BOOKED', 'You already have a serial with this doctor on this date');

    const booked = await countActiveBookings(trx, doctorId, date);
    if (booked >= schedule.max_patients) throw new HttpError(409, 'FULL', 'No serial left');

    const serialNo = await nextSerial(trx, doctorId, date);
    const [id] = await trx('appointments').insert({
      patient_id: patientId,
      doctor_id: doctorId,
      date,
      serial_no: serialNo,
      status: 'booked',
      is_walk_in: false,
      booked_at: ctx.now(),
    });
    return getAppointment(ctx, id, trx);
  });
}

/** Staff adds a walk-in patient for today. The daily limit does not apply: staff decide at the desk. */
async function addWalkIn(ctx, { doctorId, name, phone }) {
  const date = todayIn(ctx.tz, ctx.now());
  return transaction(ctx, async (trx) => {
    await getDoctor(ctx, doctorId, trx);
    await lockQueue(ctx, trx, doctorId, date);
    const user = phone ? await trx('users').where({ phone }).first() : null;
    const serialNo = await nextSerial(trx, doctorId, date);
    const [id] = await trx('appointments').insert({
      patient_id: user ? user.id : null,
      patient_name: name,
      patient_phone: phone || null,
      doctor_id: doctorId,
      date,
      serial_no: serialNo,
      status: 'booked',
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
    .select(
      'a.*',
      'p.name as account_name',
      'p.phone as account_phone',
      'du.name as doctor_name',
      'd.specialty',
      'd.chamber'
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
    chamber: row.chamber,
    patient_id: row.patient_id,
    patient_name: row.patient_name || row.account_name || null,
    patient_phone: row.patient_phone || row.account_phone || null,
    date: row.date,
    serial_no: row.serial_no,
    status: row.status,
    is_walk_in: !!row.is_walk_in,
    booked_at: toIso(row.booked_at),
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
  await ctx.db('appointments').where({ id: appointmentId }).update({ status: 'cancelled' });
  return getAppointment(ctx, appointmentId);
}

function formatQueue(q) {
  return {
    current_serial: q ? q.current_serial : 0,
    is_paused: q ? !!q.is_paused : false,
    avg_minutes_per_patient: q ? Number(q.avg_minutes_per_patient) : 10,
  };
}

/** Live queue: now serving, counts, and (for a logged-in patient) their own place and estimated wait. */
async function queueView(ctx, { doctorId, date, user }) {
  await getDoctor(ctx, doctorId);
  const q = await ctx.db('queue_status').where({ doctor_id: doctorId, date }).first();
  const status = formatQueue(q);
  const appts = await ctx.db('appointments')
    .select('id', 'patient_id', 'serial_no', 'status')
    .where({ doctor_id: doctorId, date })
    .orderBy('serial_no');

  const nowServing = appts.find((a) => a.status === 'in_progress') || null;
  const waiting = appts.filter((a) => WAITING.includes(a.status));

  let mine = null;
  if (user && user.role === 'patient') {
    const a = appts.find((x) => x.patient_id === user.id && x.status !== 'cancelled');
    if (a) {
      const isActive = WAITING.includes(a.status);
      const before = isActive
        ? appts.filter((x) => ACTIVE.includes(x.status) && x.serial_no < a.serial_no).length
        : 0;
      mine = {
        appointment_id: a.id,
        serial_no: a.serial_no,
        status: a.status,
        patients_before_you: before,
        estimated_wait_minutes: isActive ? Math.round(before * status.avg_minutes_per_patient) : 0,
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
    mine,
  };
}

/** Full patient list for staff and doctors. */
async function queueList(ctx, { doctorId, date }) {
  await getDoctor(ctx, doctorId);
  const q = await ctx.db('queue_status').where({ doctor_id: doctorId, date }).first();
  const rows = await ctx.db('appointments as a')
    .leftJoin('users as p', 'p.id', 'a.patient_id')
    .join('doctors as d', 'd.id', 'a.doctor_id')
    .join('users as du', 'du.id', 'd.user_id')
    .select('a.*', 'p.name as account_name', 'p.phone as account_phone', 'du.name as doctor_name', 'd.specialty', 'd.chamber')
    .where({ 'a.doctor_id': doctorId, 'a.date': date })
    .orderBy('a.serial_no');
  return { doctor_id: doctorId, date, ...formatQueue(q), appointments: rows.map(formatAppointment) };
}

/**
 * "Next patient": the patient being seen is done, the lowest waiting serial is called.
 * The real gap since the last call updates the average minutes per patient.
 */
async function callNext(ctx, { doctorId }) {
  const date = todayIn(ctx.tz, ctx.now());
  const now = ctx.now();
  await transaction(ctx, async (trx) => {
    await getDoctor(ctx, doctorId, trx);
    const q = await lockQueue(ctx, trx, doctorId, date);
    if (q.is_paused) throw new HttpError(409, 'QUEUE_PAUSED', 'Resume the queue first');

    await trx('appointments')
      .where({ doctor_id: doctorId, date, status: 'in_progress' })
      .update({ status: 'done', done_at: now });

    const next = await trx('appointments')
      .where({ doctor_id: doctorId, date })
      .whereIn('status', WAITING)
      .orderBy('serial_no')
      .first();

    let avg = Number(q.avg_minutes_per_patient);
    const last = toDate(q.last_called_at);
    if (last) {
      const gap = (now.getTime() - last.getTime()) / 60000;
      if (gap >= MIN_GAP_MIN && gap <= MAX_GAP_MIN) avg = round2((1 - AVG_WEIGHT) * avg + AVG_WEIGHT * gap);
    }

    if (next) {
      await trx('appointments').where({ id: next.id }).update({ status: 'in_progress', called_at: now });
    }
    await trx('queue_status')
      .where({ doctor_id: doctorId, date })
      .update({
        current_serial: next ? next.serial_no : q.current_serial,
        avg_minutes_per_patient: avg,
        last_called_at: next ? now : null,
      });
  });
  return queueList(ctx, { doctorId, date });
}

/** Pausing (e.g. the doctor is late) stops "Next". Resuming does not count the pause as a patient's time. */
async function setPaused(ctx, { doctorId, paused }) {
  const date = todayIn(ctx.tz, ctx.now());
  await transaction(ctx, async (trx) => {
    await getDoctor(ctx, doctorId, trx);
    await lockQueue(ctx, trx, doctorId, date);
    const update = { is_paused: paused };
    if (!paused) update.last_called_at = null;
    await trx('queue_status').where({ doctor_id: doctorId, date }).update(update);
  });
  return queueList(ctx, { doctorId, date });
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

module.exports = {
  slots,
  book,
  addWalkIn,
  cancel,
  getAppointment,
  formatAppointment,
  queueView,
  queueList,
  callNext,
  setPaused,
  mark,
};
