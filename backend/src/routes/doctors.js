const express = require('express');
const { HttpError, isValidDate, toId } = require('../lib/util');
const { assertCanManageDoctor } = require('../middleware/auth');
const queue = require('../services/queue');
const { chambersByDoctor, resolveChamber, saveSchedules } = require('../services/chambers');

function doctorQuery(db) {
  return db('doctors as d')
    .join('users as u', 'u.id', 'd.user_id')
    .select('d.id', 'u.name', 'u.phone', 'd.specialty', 'd.degree', 'd.bmdc_no', 'd.active');
}

/**
 * A doctor with their chambers (F5). For older clients the first chamber is also given as
 * `chamber`, `area`, `fee` and `hospital`, and `days` lists every weekday in any chamber.
 * The doctor's login phone is private: only the admin sees it.
 */
function formatDoctor(d, chambers = [], { withPhone = false } = {}) {
  const main = chambers[0] || null;
  return {
    id: d.id,
    name: d.name,
    ...(withPhone ? { phone: d.phone } : {}),
    specialty: d.specialty,
    degree: d.degree,
    bmdc_no: d.bmdc_no,
    active: !!d.active,
    chambers,
    chamber: main ? [main.name, main.address].filter(Boolean).join(', ') : null,
    area: main ? main.area : null,
    fee: main ? main.fee : null,
    hospital: main ? main.hospital : null,
    days: [...new Set(chambers.flatMap((c) => c.days))].sort(),
  };
}

/** Formats doctor rows with their chambers. */
async function withChambers(db, rows, { withPhone = false, activeOnly = true } = {}) {
  const map = await chambersByDoctor(db, rows.map((d) => d.id), { activeOnly });
  return rows.map((d) => formatDoctor(d, map.get(d.id), { withPhone }));
}

function like(v) {
  return `%${String(v).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Doctors with an active chamber matching `fn(query)`. */
function hasChamber(query, fn) {
  return query.whereExists(function exists() {
    this.select(1).from('chambers as c')
      .leftJoin('hospitals as h', 'h.id', 'c.hospital_id')
      .whereRaw('c.doctor_id = d.id')
      .andWhere('c.active', true);
    fn(this);
  });
}

module.exports = function doctorRoutes(ctx, { requireAuth }) {
  const r = express.Router();

  // Search: ?q= matches name, specialty or degree; ?specialty=, ?area= and ?hospital_id= filter by any chamber.
  r.get('/', async (req, res) => {
    const { q, specialty, area, hospital_id: hospitalId } = req.query;
    const query = doctorQuery(ctx.db).where('d.active', true).orderBy('u.name');
    if (q) {
      query.where((w) => w.where('u.name', 'like', like(q))
        .orWhere('d.specialty', 'like', like(q))
        .orWhere('d.degree', 'like', like(q)));
    }
    if (specialty) query.where('d.specialty', 'like', like(specialty));
    if (area) {
      hasChamber(query, (c) => c.where((w) => w.where('c.area', 'like', like(area))
        .orWhere('c.name', 'like', like(area))
        .orWhere('c.address', 'like', like(area))
        .orWhere('h.area', 'like', like(area))));
    }
    if (hospitalId) {
      const id = toId(hospitalId, 'hospital_id');
      hasChamber(query, (c) => c.where('c.hospital_id', id));
    }
    res.json(await withChambers(ctx.db, await query));
  });

  // Distinct specialties of active doctors, for the search filter.
  r.get('/meta/specialties', async (_req, res) => {
    const rows = await ctx.db('doctors').distinct('specialty').where('active', true).whereNotNull('specialty').orderBy('specialty');
    res.json(rows.map((x) => x.specialty).filter(Boolean));
  });

  // A doctor with chambers, all schedules (each with its chamber) and upcoming leave.
  r.get('/:id', async (req, res) => {
    const id = toId(req.params.id);
    const d = await doctorQuery(ctx.db).where('d.id', id).first();
    if (!d || !d.active) throw new HttpError(404, 'DOCTOR_NOT_FOUND', 'Doctor not found');
    const [doctor] = await withChambers(ctx.db, [d]);
    const schedules = doctor.chambers
      .flatMap((c) => c.schedules.map((s) => ({ ...s, chamber_name: c.name })))
      .sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time));
    res.json({ ...doctor, schedules, leaves: await queue.listLeaves(ctx, id) });
  });

  // Leave or holiday (F4), for all of the doctor's chambers. Anyone can see upcoming leaves;
  // the doctor, their staff or the admin add them.
  r.get('/:id/leaves', async (req, res) => {
    res.json(await queue.listLeaves(ctx, toId(req.params.id)));
  });

  r.post('/:id/leaves', requireAuth('admin', 'doctor', 'staff'), async (req, res) => {
    const id = toId(req.params.id);
    assertCanManageDoctor(req.user, id);
    const body = req.body || {};
    const fromDate = body.from_date;
    const toDate = body.to_date || body.from_date;
    if (!isValidDate(fromDate) || !isValidDate(toDate)) throw new HttpError(400, 'INVALID_DATE', 'Dates must be YYYY-MM-DD');
    res.status(201).json(await queue.addLeave(ctx, { doctorId: id, fromDate, toDate, reason: body.reason }));
  });

  r.delete('/:id/leaves/:leaveId', requireAuth('admin', 'doctor', 'staff'), async (req, res) => {
    const id = toId(req.params.id);
    assertCanManageDoctor(req.user, id);
    await queue.removeLeave(ctx, { doctorId: id, leaveId: toId(req.params.leaveId) });
    res.status(204).end();
  });

  // Free serials on a date: ?date=&chamber_id= (without chamber_id: the doctor's chamber that day).
  r.get('/:id/slots', async (req, res) => {
    const id = toId(req.params.id);
    if (!isValidDate(req.query.date)) throw new HttpError(400, 'INVALID_DATE', 'date must be YYYY-MM-DD');
    const chamber = await resolveChamber(ctx, { doctorId: id, chamberId: req.query.chamber_id, date: req.query.date });
    res.json(await queue.slots(ctx, chamber, req.query.date));
  });

  // Older form of PUT /chambers/{id}/schedules: replaces the schedule of the doctor's first
  // chamber, or of ?chamber_id=. Admin, or the doctor themself.
  r.put('/:id/schedules', requireAuth('admin', 'doctor'), async (req, res) => {
    const id = toId(req.params.id);
    assertCanManageDoctor(req.user, id);
    const chamber = await resolveChamber(ctx, { doctorId: id, chamberId: req.query.chamber_id });
    const items = Array.isArray(req.body) ? req.body : req.body && req.body.schedules;
    res.json(await saveSchedules(ctx.db, chamber.id, items));
  });

  return r;
};

module.exports.doctorQuery = doctorQuery;
module.exports.formatDoctor = formatDoctor;
module.exports.withChambers = withChambers;
module.exports.like = like;
