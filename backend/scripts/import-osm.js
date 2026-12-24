// Imports hospitals, clinics and diagnostic centres from OpenStreetMap (Overpass API).
//
//   npm run import:osm                 -> Rajshahi city
//   npm run import:osm -- dhaka        -> another preset (see PRESETS)
//   npm run import:osm -- bangladesh   -> the whole country (slow, can time out)
//
// Running it again updates the same places (matched by their OpenStreetMap id); it never deletes.
// Data © OpenStreetMap contributors, ODbL. The website shows this credit in its footer.
const knex = require('knex');
const knexfile = require('../knexfile');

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

// Bounding boxes: south, west, north, east.
const PRESETS = {
  rajshahi: { area: 'Rajshahi', bbox: [24.30, 88.50, 24.45, 88.70] },
  dhaka: { area: 'Dhaka', bbox: [23.68, 90.32, 23.90, 90.46] },
  chattogram: { area: 'Chattogram', bbox: [22.22, 91.74, 22.46, 91.90] },
  khulna: { area: 'Khulna', bbox: [22.76, 89.50, 22.88, 89.60] },
  sylhet: { area: 'Sylhet', bbox: [24.85, 91.82, 24.94, 91.92] },
  barishal: { area: 'Barishal', bbox: [22.66, 90.31, 22.74, 90.40] },
  rangpur: { area: 'Rangpur', bbox: [25.70, 89.20, 25.79, 89.30] },
  mymensingh: { area: 'Mymensingh', bbox: [24.71, 90.36, 24.79, 90.45] },
  bangladesh: { area: null, country: true },
};

function buildQuery(preset) {
  const where = preset.country ? '(area.bd)' : `(${preset.bbox.join(',')})`;
  return `
[out:json][timeout:180];
${preset.country ? 'area["ISO3166-1"="BD"][admin_level=2]->.bd;' : ''}
(
  nwr["amenity"~"^(hospital|clinic|doctors)$"]${where};
  nwr["healthcare"~"^(hospital|clinic|centre|laboratory)$"]${where};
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

function toRow(el, preset, now) {
  const tags = el.tags || {};
  const name = tags['name:en'] || tags.name;
  if (!name) return null; // unnamed places are not useful to patients
  const lat = el.lat ?? el.center?.lat ?? null;
  const lon = el.lon ?? el.center?.lon ?? null;
  return {
    osm_id: `${el.type}/${el.id}`,
    name: cut(name, 200),
    name_bn: cut(tags['name:bn'] || (tags.name !== name ? tags.name : null), 200),
    type: typeOf(tags),
    area: cut(preset.area || tags['addr:city'] || tags['addr:district'], 100),
    address: cut(addressOf(tags), 255),
    phone: cut(tags.phone || tags['contact:phone'], 50),
    website: cut(tags.website || tags['contact:website'], 255),
    lat,
    lon,
    source: 'osm',
    updated_at: now,
  };
}

async function main() {
  const key = (process.argv[2] || 'rajshahi').toLowerCase();
  const preset = PRESETS[key];
  if (!preset) {
    console.error(`Unknown area "${key}". Choose one of: ${Object.keys(PRESETS).join(', ')}`);
    process.exit(1);
  }

  console.log(`Downloading health facilities for ${key} from OpenStreetMap...`);
  const data = await overpass(buildQuery(preset));

  const now = new Date();
  const seen = new Set();
  const rows = [];
  for (const el of data.elements || []) {
    const row = toRow(el, preset, now);
    if (row && !seen.has(row.osm_id)) {
      seen.add(row.osm_id);
      rows.push(row);
    }
  }
  console.log(`Found ${data.elements?.length || 0} places, ${rows.length} with a name.`);

  const db = knex(knexfile);
  try {
    const existing = new Set(
      (await db('hospitals').select('osm_id').whereIn('osm_id', rows.map((r) => r.osm_id))).map((r) => r.osm_id)
    );
    const fresh = rows.filter((r) => !existing.has(r.osm_id));
    for (let i = 0; i < fresh.length; i += 200) {
      await db('hospitals').insert(fresh.slice(i, i + 200));
    }
    // Places already imported: update only the fields OpenStreetMap has a value for,
    // so an address or phone the admin typed in is not wiped out by an empty one.
    for (const row of rows.filter((r) => existing.has(r.osm_id))) {
      const { osm_id: osmId, ...fields } = row;
      const update = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined));
      await db('hospitals').where({ osm_id: osmId }).update(update);
    }
    const after = Number((await db('hospitals').where({ source: 'osm' }).count({ n: '*' }).first()).n);
    const byType = await db('hospitals').select('type').count({ n: '*' }).where({ source: 'osm' }).groupBy('type');
    console.log(`Saved. ${fresh.length} new, ${rows.length - fresh.length} updated. OpenStreetMap places in the database: ${after}.`);
    console.log(byType.map((t) => `  ${t.type}: ${t.n}`).join('\n'));
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error('Import failed:', err.message);
  process.exit(1);
});
