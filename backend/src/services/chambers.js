// Chambers (F5): where and when a doctor sits. Each has its own fee, schedule, serials and queue.
const { HttpError, TIME_RE, dayOfWeek, toId } = require('../lib/util');

function chamberQuery(db) {
  return db('chambers as c')
    .leftJoin('hospitals as h', 'h.id', 'c.hospital_id')
    .select('c.*', 'h.name as hospital_name', 'h.area as hospital_area', 'h.address as hospital_address', 'h.status as hospital_status');
}

function formatSchedule(s) {
  return {
    id: s.id,
    chamber_id: s.chamber_id,
    day_of_week: s.day_of_week,
    start_time: String(s.start_time).slice(0, 5),
    end_time: String(s.end_time).slice(0, 5),
    max_patients: s.max_patients,
  };
}

function formatChamber(c, schedules = []) {
  return {
    id: c.id,
    doctor_id: c.doctor_id,
    name: c.name,
    address: c.address || c.hospital_address || null,
    area: c.area || c.hospital_area || null,
    room: c.room || null,
    fee: c.fee === null || c.fee === undefined ? null : Number(c.fee),
    require_checkin: !!c.require_checkin,
    active: !!c.active,
    hospital: c.hospital_id
      ? { id: c.hospital_id, name: c.hospital_name, area: c.hospital_area, address: c.hospital_address, status: c.hospital_status || 'approved' }
      : null,
    schedules: schedules.map(formatSchedule),
    days: [...new Set(schedules.map((s) => s.day_of_week))].sort(),
  };
}

/** Chambers of these doctors, each with its schedules. Map: doctor id -> [chamber]. */
async function chambersByDoctor(db, doctorIds, { activeOnly = true } = {}) {
  const map = new Map(doctorIds.map((id) => [id, []]));
  if (!doctorIds.length) return map;
  const q = chamberQuery(db).whereIn('c.doctor_id', doctorIds).orderBy('c.id');
  if (activeOnly) q.where('c.active', true);
  const chambers = await q;
  const schedules = chambers.length
    ? await db('schedules').whereIn('chamber_id', chambers.map((c) => c.id)).orderBy(['day_of_week', 'start_time'])
    : [];
  for (const c of chambers) {
    map.get(c.doctor_id).push(formatChamber(c, schedules.filter((s) => s.chamber_id === c.id)));
  }
  return map;
}

async function getChamberRow(db, id) {
  const c = await chamberQuery(db).where('c.id', id).first();
  if (!c) throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'Chamber not found');
  return c;
}

/** One chamber with its schedules, or 404. */
async function getChamber(db, id, { activeOnly = true } = {}) {
  const c = await getChamberRow(db, id);
  if (activeOnly && !c.active) throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'Chamber not found');
  const schedules = await db('schedules').where({ chamber_id: id }).orderBy('day_of_week');
  return formatChamber(c, schedules);
}

/**
 * Which chamber a request means. With chamber_id: that one (it must belong to the doctor, if given).
 * Without (older clients, such as the first app version):
 *   1. the chamber of the patient's own booking with this doctor on that date,
 *   2. the doctor's chamber that sits on that weekday (earliest start first),
 *   3. the doctor's first active chamber.
 * Returns the raw chamber row (with doctor_id).
 */
async function resolveChamber(ctx, { doctorId, chamberId, date, patientId }) {
  const db = ctx.db;
  if (chamberId !== undefined && chamberId !== null && chamberId !== '') {
    const id = toId(chamberId, 'chamber_id');
    const c = await db('chambers').where({ id }).first();
    if (!c || !c.active || (doctorId && c.doctor_id !== doctorId)) {
      throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'Chamber not found');
    }
    const owner = await db('doctors').where({ id: c.doctor_id }).first();
    if (!owner || !owner.active) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    return c;
  }
  if (!doctorId) throw new HttpError(400, 'MISSING_FIELD', 'chamber_id is required');
  const doctor = await db('doctors').where({ id: doctorId }).first();
  if (!doctor || !doctor.active) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');

  if (patientId && date) {
    const mine = await db('appointments as a')
      .join('chambers as c', 'c.id', 'a.chamber_id')
      .where({ 'a.patient_id': patientId, 'a.doctor_id': doctorId, 'a.date': date, 'c.active': true })
      .whereNot('a.status', 'cancelled')
      .first('c.*');
    if (mine) return mine;
  }
  if (date) {
    const sitting = await db('chambers as c')
      .join('schedules as s', 's.chamber_id', 'c.id')
      .where({ 'c.doctor_id': doctorId, 'c.active': true, 's.day_of_week': dayOfWeek(date) })
      .orderBy('s.start_time')
      .first('c.*');
    if (sitting) return sitting;
  }
  const first = await db('chambers').where({ doctor_id: doctorId, active: true }).orderBy('id').first();
  if (!first) throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'This doctor has no chamber yet');
  return first;
}

/** Validates the editable chamber fields. `partial` for updates. */
async function chamberFields(db, body, { partial = false, user = null } = {}) {
  const out = {};
  for (const [f, max] of [['name', 150], ['address', 255], ['area', 100], ['room', 50]]) {
    if (body[f] === undefined) continue;
    const v = body[f] === null ? '' : String(body[f]).trim();
    if (v.length > max) throw new HttpError(400, 'INVALID_FIELD', `${f} is too long`);
    out[f] = v || null;
  }
  if (body.fee !== undefined) {
    if (body.fee === null || body.fee === '') out.fee = null;
    else {
      const fee = Number(body.fee);
      if (!Number.isFinite(fee) || fee < 0 || fee > 100000) throw new HttpError(400, 'INVALID_FIELD', 'fee is not valid');
      out.fee = fee;
    }
  }
  let hospital = null;
  if (body.hospital_id !== undefined) {
    if (body.hospital_id === null || body.hospital_id === '') out.hospital_id = null;
    else {
      out.hospital_id = toId(body.hospital_id, 'hospital_id');
      hospital = await db('hospitals').where({ id: out.hospital_id }).first();
      if (!hospital) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
      // A hospital still waiting for the admin can be used only by the doctor who added it (F7).
      const allowed = hospital.status === 'approved' || (user && user.role === 'admin')
        || (hospital.status === 'pending' && user && hospital.added_by === user.id);
      if (!allowed) throw new HttpError(409, 'HOSPITAL_NOT_APPROVED', 'This hospital is not in the list yet');
    }
  }
  if (body.require_checkin !== undefined) out.require_checkin = !!body.require_checkin;
  // A chamber is named after its hospital unless a name is given (also when it moves hospital).
  if (hospital && !out.name) out.name = hospital.name;
  if (hospital && out.area === undefined) out.area = hospital.area;
  if (!partial && !out.name) throw new HttpError(400, 'MISSING_FIELD', 'Give a hospital or a chamber name');
  if (partial && 'name' in out && !out.name) throw new HttpError(400, 'MISSING_FIELD', 'name is required');
  return out;
}

/**
 * Replaces a chamber's weekly schedule. A doctor cannot be in two chambers at the same time,
 * so times that overlap another of their active chambers on the same weekday are refused.
 */
async function saveSchedules(db, chamberId, items) {
  if (!Array.isArray(items)) throw new HttpError(400, 'INVALID_FIELD', 'Send a list of schedules');
  const chamber = await db('chambers').where({ id: chamberId }).first();
  if (!chamber) throw new HttpError(404, 'CHAMBER_NOT_FOUND', 'Chamber not found');
  const seen = new Set();
  const rows = items.map((s) => {
    const day = Number(s.day_of_week);
    const max = Number(s.max_patients);
    if (!Number.isInteger(day) || day < 0 || day > 6) throw new HttpError(400, 'INVALID_FIELD', 'day_of_week must be 0-6');
    if (seen.has(day)) throw new HttpError(400, 'INVALID_FIELD', 'Each day may appear only once');
    seen.add(day);
    if (!TIME_RE.test(s.start_time || '') || !TIME_RE.test(s.end_time || '')) {
      throw new HttpError(400, 'INVALID_FIELD', 'Times must be HH:MM');
    }
    const start = s.start_time.slice(0, 5);
    const end = s.end_time.slice(0, 5);
    if (start >= end) throw new HttpError(400, 'INVALID_FIELD', 'Start time must be before end time');
    if (!Number.isInteger(max) || max < 1 || max > 500) throw new HttpError(400, 'INVALID_FIELD', 'max_patients must be 1-500');
    return { doctor_id: chamber.doctor_id, chamber_id: chamberId, day_of_week: day, start_time: start, end_time: end, max_patients: max };
  });

  const others = await db('schedules as s')
    .join('chambers as c', 'c.id', 's.chamber_id')
    .where({ 'c.doctor_id': chamber.doctor_id, 'c.active': true })
    .whereNot('c.id', chamberId)
    .select('s.day_of_week', 's.start_time', 's.end_time', 'c.name');
  for (const r of rows) {
    const clash = others.find((o) => o.day_of_week === r.day_of_week
      && String(o.start_time).slice(0, 5) < r.end_time && r.start_time < String(o.end_time).slice(0, 5));
    if (clash) {
      throw new HttpError(409, 'SCHEDULE_OVERLAP',
        `This time overlaps the doctor's chamber at ${clash.name} (${String(clash.start_time).slice(0, 5)}–${String(clash.end_time).slice(0, 5)})`);
    }
  }

  await db.transaction(async (trx) => {
    await trx('schedules').where({ chamber_id: chamberId }).del();
    if (rows.length) await trx('schedules').insert(rows);
  });
  const saved = await db('schedules').where({ chamber_id: chamberId }).orderBy('day_of_week');
  return saved.map(formatSchedule);
}

module.exports = {
  chamberQuery,
  formatChamber,
  formatSchedule,
  chambersByDoctor,
  getChamber,
  getChamberRow,
  resolveChamber,
  chamberFields,
  saveSchedules,
};
