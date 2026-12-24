// Imports hospitals, clinics and diagnostic centres from OpenStreetMap (Overpass API),
// one district at a time, so a busy server costs one district, not the whole run.
//
//   npm run import:osm                          -> Rajshahi district
//   npm run import:osm -- dhaka                 -> one district (any of the 64, old spellings work)
//   npm run import:osm -- division khulna       -> all districts of one division
//   npm run import:osm -- bangladesh            -> all 64 districts (takes 10-30 minutes)
//   npm run import:osm -- bangladesh --from feni -> carry on from a district, after an interrupted run
//
// Each place gets its district (hospitals.area) and division. Running it again updates the
// same places (matched by their OpenStreetMap id); it never deletes.
// Data © OpenStreetMap contributors, ODbL. The website shows this credit in its footer.
const knex = require('knex');
const knexfile = require('../knexfile');
const { DISTRICTS, DIVISIONS, findDistrict } = require('../src/lib/districts');
const { isGenericName } = require('../src/services/hospitals');

// Public Overpass servers, tried in turn when one is busy.
const OVERPASS_URLS = process.env.OVERPASS_URL
  ? [process.env.OVERPASS_URL]
  : [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Asks each server in turn, three rounds, waiting longer each round (busy servers answer 429/502/504). */
async function overpass(query) {
  let lastError;
  for (let round = 0; round < 3; round += 1) {
    for (const url of OVERPASS_URLS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'doctor-serial-booking-import/0.1' },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(200000),
        });
        if (res.ok) return await res.json();
        lastError = new Error(`${new URL(url).host} answered ${res.status}`);
      } catch (err) {
        lastError = new Error(`${new URL(url).host}: ${err.message}`);
      }
      console.log(`  ${lastError.message}, trying again...`);
    }
    await sleep(10000 * (round + 1));
  }
  throw lastError;
}


function buildQuery(district) {
  return `
[out:json][timeout:180];
rel(${district.osm_relation});
map_to_area->.d;
(
  nwr["amenity"~"^(hospital|clinic|doctors)$"](area.d);
  nwr["healthcare"~"^(hospital|clinic|centre|laboratory)$"](area.d);
);
out center tags;`;
}

const cut = (s, n) => (s ? String(s).trim().slice(0, n) : null);

function typeOf(tags) {
  const name = `${tags.name || ''} ${tags['name:en'] || ''}`;
  if (tags.healthcare === 'laboratory' || /diag/i.test(name)) return 'diagnostic';
  if (tags.amenity === 'hospital' || tags.healthcare === 'hospital') return 'hospital';
  if (tags.amenity === 'doctors') return 'doctors';
  return 'clinic';
}

function addressOf(tags) {
  if (tags['addr:full']) return tags['addr:full'];
  const parts = [tags['addr:housenumber'], tags['addr:street'], tags['addr:suburb'], tags['addr:city']].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

function toRow(el, district, now) {
  const tags = el.tags || {};
  const name = tags['name:en'] || tags.name;
  // Unnamed places, and names like "Clinic" or "Community clinic" that don't say which one, don't help patients.
  if (!name || (isGenericName(name) && isGenericName(tags.name))) return null;
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  return {
    osm_id: `${el.type}/${el.id}`,
    name: cut(name, 200),
    name_bn: cut(tags['name:bn'] || (tags.name !== name ? tags.name : null), 200),
    type: typeOf(tags),
    area: district.name,
    division: district.division,
    address: cut(addressOf(tags), 255),
    phone: cut(tags.phone || tags['contact:phone'], 50),
    website: cut(tags.website || tags['contact:website'], 255),
    lat,
    lon,
    source: 'osm',
    status: 'approved',
    updated_at: now,
    created_at: now,
  };
}

/** Which districts the command line asks for. */
function pickDistricts(args) {
  const fromAt = args.indexOf('--from');
  const from = fromAt >= 0 ? findDistrict(args[fromAt + 1]) : null;
  if (fromAt >= 0 && !from) throw new Error(`Unknown district after --from: ${args[fromAt + 1]}`);
  const words = fromAt < 0 ? args : args.filter((_a, i) => i !== fromAt && i !== fromAt + 1);
  let list;
  if (words[0] === 'bangladesh' || words[0] === 'all') list = DISTRICTS;
  else if (words[0] === 'division') {
    const div = DIVISIONS.find((v) => v.name.toLowerCase() === String(words[1] || '').toLowerCase()
      || findDistrict(words[1])?.name === v.name);
    if (!div) throw new Error(`Unknown division. Choose one of: ${DIVISIONS.map((v) => v.name).join(', ')}`);
    list = DISTRICTS.filter((d) => d.division === div.name);
  } else {
    const d = findDistrict(words.join(' ') || 'rajshahi');
    if (!d) throw new Error(`Unknown district "${words.join(' ')}". Use a district name, "division <name>" or "bangladesh".`);
    list = [d];
  }
  if (from) {
    const at = list.indexOf(from);
    if (at < 0) throw new Error(`${from.name} is not in this list`);
    list = list.slice(at);
  }
  return list;
}

async function saveDistrict(db, rows) {
  const existing = new Set();
  for (let i = 0; i < rows.length; i += 500) {
    const ids = rows.slice(i, i + 500).map((r) => r.osm_id);
    for (const r of await db('hospitals').select('osm_id').whereIn('osm_id', ids)) existing.add(r.osm_id);
  }
  const fresh = rows.filter((r) => !existing.has(r.osm_id));
  for (let i = 0; i < fresh.length; i += 200) {
    await db('hospitals').insert(fresh.slice(i, i + 200));
  }
  // Places already imported: update only the fields OpenStreetMap has a value for,
  // so an address or phone the admin typed in is not wiped out by an empty one.
  for (const row of rows.filter((r) => existing.has(r.osm_id))) {
    const { osm_id: osmId, status: _s, created_at: _c, ...fields } = row;
    const update = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined));
    await db('hospitals').where({ osm_id: osmId }).update(update);
  }
  return fresh.length;
}

async function main() {
  const districts = pickDistricts(process.argv.slice(2).map((a) => a.toLowerCase()));
  console.log(`Importing ${districts.length} district(s) from OpenStreetMap...`);

  const db = knex(knexfile);
  const failed = [];
  let added = 0;
  let updated = 0;
  try {
    for (const [i, district] of districts.entries()) {
      try {
        const data = await overpass(buildQuery(district));
        const now = new Date();
        const seen = new Set();
        const rows = [];
        for (const el of data.elements || []) {
          const row = toRow(el, district, now);
          if (row && !seen.has(row.osm_id)) {
            seen.add(row.osm_id);
            rows.push(row);
          }
        }
        const fresh = await saveDistrict(db, rows);
        added += fresh;
        updated += rows.length - fresh;
        console.log(`[${i + 1}/${districts.length}] ${district.name} (${district.division}): ${rows.length} places, ${fresh} new`);
      } catch (err) {
        failed.push(district);
        console.log(`[${i + 1}/${districts.length}] ${district.name}: FAILED (${err.message})`);
      }
      if (districts.length > 1) await sleep(2000); // be gentle with the free servers
    }
    const after = Number((await db('hospitals').where({ source: 'osm' }).count({ n: '*' }).first()).n);
    const byType = await db('hospitals').select('type').count({ n: '*' }).where({ source: 'osm' }).groupBy('type');
    console.log(`Done. ${added} new, ${updated} updated. OpenStreetMap places in the database: ${after}.`);
    console.log(byType.map((t) => `  ${t.type}: ${t.n}`).join('\n'));
    if (failed.length) {
      console.log(`\n${failed.length} district(s) failed because the servers were busy. Run again later, one by one:`);
      for (const d of failed) console.log(`  npm run import:osm -- "${d.name}"`);
      process.exitCode = 2;
    }
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error('Import failed:', err.message);
  process.exit(1);
});
