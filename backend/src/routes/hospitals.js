const express = require('express');
const { HttpError, requireFields, toId, toIso } = require('../lib/util');
const { doctorQuery, withChambers, like } = require('./doctors');

const TYPES = ['hospital', 'clinic', 'diagnostic', 'doctors'];

function formatHospital(h) {
  const doctorsCount = Number(h.doctors_count || 0);
  return {
    id: h.id,
    name: h.name,
    name_bn: h.name_bn,
    type: h.type,
    area: h.area,
    address: h.address,
    phone: h.phone,
    website: h.website,
    lat: h.lat === null ? null : Number(h.lat),
    lon: h.lon === null ? null : Number(h.lon),
    source: h.source,
    osm_id: h.osm_id,
    doctors_count: doctorsCount,
    // A hospital takes online serials once one of our doctors sits there.
    bookable: doctorsCount > 0,
    updated_at: toIso(h.updated_at),
  };
}

function hospitalQuery(db) {
  return db('hospitals as h').select(
    'h.*',
    // Doctors with an active chamber here (a doctor with two chambers here counts once).
    db.raw(`(SELECT COUNT(DISTINCT c.doctor_id) FROM chambers c JOIN doctors d ON d.id = c.doctor_id
      WHERE c.hospital_id = h.id AND c.active = ? AND d.active = ? AND d.status = 'approved') AS doctors_count`, [true, true])
  );
}

function hospitalFields(body) {
  const out = {};
  for (const f of ['name', 'name_bn', 'area', 'address', 'phone', 'website']) {
    if (body[f] !== undefined) out[f] = body[f] === null || body[f] === '' ? null : String(body[f]).trim();
  }
  if (body.type !== undefined) {
    if (!TYPES.includes(body.type)) throw new HttpError(400, 'INVALID_FIELD', `type must be one of ${TYPES.join(', ')}`);
    out.type = body.type;
  }
  for (const [f, min, max] of [['lat', -90, 90], ['lon', -180, 180]]) {
    if (body[f] === undefined) continue;
    if (body[f] === null || body[f] === '') { out[f] = null; continue; }
    const n = Number(body[f]);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, 'INVALID_FIELD', `${f} is not valid`);
    out[f] = n;
  }
  if (out.name === null) throw new HttpError(400, 'MISSING_FIELD', 'name is required');
  return out;
}

module.exports = function hospitalRoutes(ctx, { requireAuth }) {
  const r = express.Router();

  function applyFilters(query, { q, area, type, bookable }) {
    if (q) query.where((w) => w.where('h.name', 'like', like(q)).orWhere('h.name_bn', 'like', like(q)).orWhere('h.address', 'like', like(q)));
    if (area) query.where((w) => w.where('h.area', 'like', like(area)).orWhere('h.address', 'like', like(area)));
    if (type) query.where('h.type', type);
    if (bookable === '1' || bookable === 'true') {
      query.whereExists(function exists() {
        this.select(1).from('chambers as c2').join('doctors as d2', 'd2.id', 'c2.doctor_id')
          .whereRaw('c2.hospital_id = h.id').andWhere('c2.active', true).andWhere('d2.active', true)
          .andWhere('d2.status', 'approved');
      });
    }
    return query;
  }

  // ?q= name or address, ?area=, ?type=, ?bookable=1, ?limit= (max 200), ?offset=
  r.get('/', async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const items = await applyFilters(hospitalQuery(ctx.db), req.query)
      .orderBy([{ column: 'doctors_count', order: 'desc' }, { column: 'h.name', order: 'asc' }])
      .limit(limit)
      .offset(offset);
    const total = await applyFilters(ctx.db('hospitals as h').count({ n: '*' }), req.query).first();
    res.json({ total: Number(total.n), limit, offset, items: items.map(formatHospital) });
  });

  // Areas that have hospitals, for the filter.
  r.get('/meta/areas', async (_req, res) => {
    const rows = await ctx.db('hospitals').select('area').count({ n: '*' }).whereNotNull('area').groupBy('area').orderBy('area');
    res.json(rows.map((x) => ({ area: x.area, count: Number(x.n) })));
  });

  r.get('/:id', async (req, res) => {
    const id = toId(req.params.id);
    const h = await hospitalQuery(ctx.db).where('h.id', id).first();
    if (!h) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
    const rows = await doctorQuery(ctx.db)
      .where({ 'd.active': true, 'd.status': 'approved' })
      .whereExists(function exists() {
        this.select(1).from('chambers as c').whereRaw('c.doctor_id = d.id').andWhere({ 'c.hospital_id': id, 'c.active': true });
      })
      .orderBy('u.name');
    // Each doctor lists the chamber at this hospital first.
    const doctors = (await withChambers(ctx.db, rows)).map((d) => {
      const here = d.chambers.filter((c) => c.hospital && c.hospital.id === id);
      const others = d.chambers.filter((c) => !(c.hospital && c.hospital.id === id));
      const main = here[0];
      return {
        ...d,
        chambers: [...here, ...others],
        chamber: [main.name, main.address].filter(Boolean).join(', '),
        area: main.area,
        fee: main.fee,
        hospital: main.hospital,
      };
    });
    res.json({ ...formatHospital(h), doctors });
  });

  const admin = requireAuth('admin');

  r.post('/', admin, async (req, res) => {
    const body = req.body || {};
    requireFields(body, ['name']);
    const [id] = await ctx.db('hospitals').insert({ type: 'hospital', ...hospitalFields(body), source: 'manual', updated_at: ctx.now() });
    res.status(201).json(formatHospital(await hospitalQuery(ctx.db).where('h.id', id).first()));
  });

  r.put('/:id', admin, async (req, res) => {
    const id = toId(req.params.id);
    const n = await ctx.db('hospitals').where({ id }).update({ ...hospitalFields(req.body || {}), updated_at: ctx.now() });
    if (!n) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
    res.json(formatHospital(await hospitalQuery(ctx.db).where('h.id', id).first()));
  });

  r.delete('/:id', admin, async (req, res) => {
    const id = toId(req.params.id);
    if (await ctx.db('chambers').where({ hospital_id: id }).first()) {
      throw new HttpError(409, 'HOSPITAL_HAS_DOCTORS', 'Doctors have chambers here: move them to another hospital first');
    }
    const n = await ctx.db('hospitals').where({ id }).del();
    if (!n) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
    res.json({ deleted: id });
  });

  return r;
};
