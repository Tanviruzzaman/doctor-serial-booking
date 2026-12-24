const express = require('express');
const { HttpError, toId, toIso } = require('../lib/util');
const { DIVISIONS, DISTRICTS, findDistrict } = require('../lib/districts');
const { doctorQuery, withChambers, like } = require('./doctors');
const hospitalService = require('../services/hospitals');

function formatHospital(h) {
  const doctorsCount = Number(h.doctors_count || 0);
  return {
    id: h.id,
    name: h.name,
    name_bn: h.name_bn,
    type: h.type,
    area: h.area, // the district
    division: h.division || null,
    address: h.address,
    phone: h.phone,
    website: h.website,
    lat: h.lat === null ? null : Number(h.lat),
    lon: h.lon === null ? null : Number(h.lon),
    source: h.source,
    osm_id: h.osm_id,
    status: h.status || 'approved',
    rejection_reason: h.rejection_reason || null,
    added_by: h.added_by || null,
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

module.exports = function hospitalRoutes(ctx, { requireAuth, optionalAuth }) {
  const r = express.Router();

  // Listed hospitals, plus (with ?mine=1) the ones this user added that wait for the admin.
  function visibleTo(query, user, mine) {
    return query.where((w) => {
      w.where('h.status', 'approved');
      if (user && (mine === '1' || mine === 'true')) w.orWhere((x) => x.where('h.added_by', user.id).andWhere('h.status', 'pending'));
    });
  }

  function applyFilters(query, { q, area, district, division, type, bookable }) {
    if (q) query.where((w) => w.where('h.name', 'like', like(q)).orWhere('h.name_bn', 'like', like(q)).orWhere('h.address', 'like', like(q)));
    const place = district || area;
    if (place) {
      const d = findDistrict(place);
      if (d) query.where('h.area', d.name);
      else query.where((w) => w.where('h.area', 'like', like(place)).orWhere('h.address', 'like', like(place)));
    }
    if (division) query.where('h.division', division);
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

  // ?q= name or address, ?district= (or ?area=), ?division=, ?type=, ?bookable=1, ?mine=1, ?limit= (max 200), ?offset=
  r.get('/', optionalAuth, async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 24, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const items = await applyFilters(visibleTo(hospitalQuery(ctx.db), req.user, req.query.mine), req.query)
      .orderBy([{ column: 'doctors_count', order: 'desc' }, { column: 'h.name', order: 'asc' }])
      .limit(limit)
      .offset(offset);
    const total = await applyFilters(visibleTo(ctx.db('hospitals as h').count({ n: '*' }), req.user, req.query.mine), req.query).first();
    res.json({ total: Number(total.n), limit, offset, items: items.map(formatHospital) });
  });

  // Districts that have listed hospitals, for the filter (older form of /meta/districts).
  r.get('/meta/areas', async (_req, res) => {
    const rows = await ctx.db('hospitals').select('area').count({ n: '*' }).where({ status: 'approved' }).whereNotNull('area')
      .groupBy('area').orderBy('area');
    res.json(rows.map((x) => ({ area: x.area, count: Number(x.n) })));
  });

  // All 8 divisions and 64 districts, with how many hospitals are listed in each.
  r.get('/meta/districts', async (_req, res) => {
    const rows = await ctx.db('hospitals').select('area').count({ n: '*' }).where({ status: 'approved' }).whereNotNull('area').groupBy('area');
    const count = Object.fromEntries(rows.map((x) => [x.area, Number(x.n)]));
    res.json(DIVISIONS.map((v) => {
      const districts = DISTRICTS.filter((d) => d.division === v.name)
        .map((d) => ({ name: d.name, name_bn: d.name_bn, count: count[d.name] || 0 }));
      return { ...v, count: districts.reduce((n, d) => n + d.count, 0), districts };
    }));
  });

  // Hospitals this user asked the admin to add, with their status.
  r.get('/mine/requests', requireAuth(), async (req, res) => {
    const rows = await hospitalQuery(ctx.db).where('h.added_by', req.user.id).whereNot('h.source', 'osm').orderBy('h.created_at', 'desc');
    res.json(rows.map(formatHospital));
  });

  r.get('/:id', optionalAuth, async (req, res) => {
    const id = toId(req.params.id);
    const h = await hospitalQuery(ctx.db).where('h.id', id).first();
    const canSee = h && (h.status === 'approved' || (req.user && (req.user.role === 'admin' || req.user.id === h.added_by)));
    if (!canSee) throw new HttpError(404, 'HOSPITAL_NOT_FOUND', 'Hospital not found');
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

  // The admin adds a listed hospital. A doctor asks for a missing one: it waits
  // for the admin, but the doctor can use it for their own chamber straight away.
  r.post('/', requireAuth('admin', 'doctor'), async (req, res) => {
    const id = await hospitalService.addHospital(ctx, req.user, req.body || {});
    res.status(201).json(formatHospital(await hospitalQuery(ctx.db).where('h.id', id).first()));
  });

  r.put('/:id', admin, async (req, res) => {
    const id = toId(req.params.id);
    const n = await ctx.db('hospitals').where({ id }).update({ ...hospitalService.hospitalFields(req.body || {}, { partial: true }), updated_at: ctx.now() });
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
