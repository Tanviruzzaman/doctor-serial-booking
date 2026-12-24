// The 64 districts of Bangladesh, by division, with Bangla names and their OpenStreetMap
// boundary (relation id, admin_level 5). The hospital import downloads one district at a time,
// and `hospitals.area` holds the district name, `hospitals.division` its division.

const DIVISIONS = [
  { name: 'Barishal', name_bn: 'বরিশাল' },
  { name: 'Chattogram', name_bn: 'চট্টগ্রাম' },
  { name: 'Dhaka', name_bn: 'ঢাকা' },
  { name: 'Khulna', name_bn: 'খুলনা' },
  { name: 'Mymensingh', name_bn: 'ময়মনসিংহ' },
  { name: 'Rajshahi', name_bn: 'রাজশাহী' },
  { name: 'Rangpur', name_bn: 'রংপুর' },
  { name: 'Sylhet', name_bn: 'সিলেট' },
];

// [name, name_bn, division, OSM relation id]
const ROWS = [
  ['Barguna', 'বরগুনা', 'Barishal', 4666255],
  ['Barishal', 'বরিশাল', 'Barishal', 4644905],
  ['Bhola', 'ভোলা', 'Barishal', 4666454],
  ['Jhalokati', 'ঝালকাঠি', 'Barishal', 4660221],
  ['Patuakhali', 'পটুয়াখালী', 'Barishal', 4666451],
  ['Pirojpur', 'পিরোজপুর', 'Barishal', 4631898],

  ['Bandarban', 'বান্দরবান', 'Chattogram', 3824576],
  ['Brahmanbaria', 'ব্রাহ্মণবাড়িয়া', 'Chattogram', 3824840],
  ['Chandpur', 'চাঁদপুর', 'Chattogram', 3824841],
  ['Chattogram', 'চট্টগ্রাম', 'Chattogram', 3824577],
  ['Cox\'s Bazar', 'কক্সবাজার', 'Chattogram', 3824578],
  ['Cumilla', 'কুমিল্লা', 'Chattogram', 3824842],
  ['Feni', 'ফেনী', 'Chattogram', 3824791],
  ['Khagrachari', 'খাগড়াছড়ি', 'Chattogram', 3824617],
  ['Lakshmipur', 'লক্ষ্মীপুর', 'Chattogram', 3824843],
  ['Noakhali', 'নোয়াখালী', 'Chattogram', 3824792],
  ['Rangamati', 'রাঙ্গামাটি', 'Chattogram', 3824602],

  ['Dhaka', 'ঢাকা', 'Dhaka', 4773565],
  ['Faridpur', 'ফরিদপুর', 'Dhaka', 9523499],
  ['Gazipur', 'গাজীপুর', 'Dhaka', 9514452],
  ['Gopalganj', 'গোপালগঞ্জ', 'Dhaka', 9523569],
  ['Kishoreganj', 'কিশোরগঞ্জ', 'Dhaka', 9512092],
  ['Madaripur', 'মাদারীপুর', 'Dhaka', 9523678],
  ['Manikganj', 'মানিকগঞ্জ', 'Dhaka', 4773521],
  ['Munshiganj', 'মুন্সিগঞ্জ', 'Dhaka', 9523777],
  ['Narayanganj', 'নারায়ণগঞ্জ', 'Dhaka', 9501715],
  ['Narsingdi', 'নরসিংদী', 'Dhaka', 9514427],
  ['Rajbari', 'রাজবাড়ী', 'Dhaka', 4810111],
  ['Shariatpur', 'শরীয়তপুর', 'Dhaka', 9523768],
  ['Tangail', 'টাঙ্গাইল', 'Dhaka', 9509440],

  ['Bagerhat', 'বাগেরহাট', 'Khulna', 14326909],
  ['Chuadanga', 'চুয়াডাঙ্গা', 'Khulna', 9517098],
  ['Jashore', 'যশোর', 'Khulna', 9521180],
  ['Jhenaidah', 'ঝিনাইদহ', 'Khulna', 9521179],
  ['Khulna', 'খুলনা', 'Khulna', 14326913],
  ['Kushtia', 'কুষ্টিয়া', 'Khulna', 9517082],
  ['Magura', 'মাগুরা', 'Khulna', 9521225],
  ['Meherpur', 'মেহেরপুর', 'Khulna', 9517072],
  ['Narail', 'নড়াইল', 'Khulna', 9521327],
  ['Satkhira', 'সাতক্ষীরা', 'Khulna', 14326914],

  ['Jamalpur', 'জামালপুর', 'Mymensingh', 9512010],
  ['Mymensingh', 'ময়মনসিংহ', 'Mymensingh', 9508253],
  ['Netrokona', 'নেত্রকোণা', 'Mymensingh', 9511903],
  ['Sherpur', 'শেরপুর', 'Mymensingh', 9512004],

  ['Bogura', 'বগুড়া', 'Rajshahi', 9494884],
  ['Chapainawabganj', 'চাঁপাইনবাবগঞ্জ', 'Rajshahi', 9503468],
  ['Joypurhat', 'জয়পুরহাট', 'Rajshahi', 9498768],
  ['Naogaon', 'নওগাঁ', 'Rajshahi', 9498745],
  ['Natore', 'নাটোর', 'Rajshahi', 9505582],
  ['Pabna', 'পাবনা', 'Rajshahi', 9505655],
  ['Rajshahi', 'রাজশাহী', 'Rajshahi', 9503379],
  ['Sirajganj', 'সিরাজগঞ্জ', 'Rajshahi', 9505654],

  ['Dinajpur', 'দিনাজপুর', 'Rangpur', 9461341],
  ['Gaibandha', 'গাইবান্ধা', 'Rangpur', 9463907],
  ['Kurigram', 'কুড়িগ্রাম', 'Rangpur', 8419493],
  ['Lalmonirhat', 'লালমনিরহাট', 'Rangpur', 9455570],
  ['Nilphamari', 'নীলফামারী', 'Rangpur', 9452227],
  ['Panchagarh', 'পঞ্চগড়', 'Rangpur', 7804420],
  ['Rangpur', 'রংপুর', 'Rangpur', 9458329],
  ['Thakurgaon', 'ঠাকুরগাঁও', 'Rangpur', 9449351],

  ['Habiganj', 'হবিগঞ্জ', 'Sylhet', 9514616],
  ['Moulvibazar', 'মৌলভীবাজার', 'Sylhet', 9514617],
  ['Sunamganj', 'সুনামগঞ্জ', 'Sylhet', 9514618],
  ['Sylhet', 'সিলেট', 'Sylhet', 9514619],
];

const DISTRICTS = ROWS.map(([name, nameBn, division, osmRelation]) => ({ name, name_bn: nameBn, division, osm_relation: osmRelation }));

// Older spellings people (and OpenStreetMap) still use.
const ALIASES = {
  barisal: 'Barishal', chittagong: 'Chattogram', comilla: 'Cumilla', jessore: 'Jashore', bogra: 'Bogura',
  jhalokathi: 'Jhalokati', 'chapai nawabganj': 'Chapainawabganj', nawabganj: 'Chapainawabganj',
  netrakona: 'Netrokona', maulvibazar: 'Moulvibazar', 'coxs bazar': 'Cox\'s Bazar', 'cox bazar': 'Cox\'s Bazar',
  laxmipur: 'Lakshmipur', khagrachhari: 'Khagrachari', rangamati: 'Rangamati',
};

const key = (s) => String(s).toLowerCase().replace(/\b(hill\s+)?district\b|জেলা/g, '').replace(/[’'.]/g, '').replace(/\s+/g, ' ').trim();
const BY_KEY = new Map();
for (const d of DISTRICTS) {
  BY_KEY.set(key(d.name), d);
  BY_KEY.set(key(d.name_bn), d);
}
for (const [alias, name] of Object.entries(ALIASES)) BY_KEY.set(key(alias), BY_KEY.get(key(name)));

/** The district for a name in English or Bangla, old spellings included, or null. */
function findDistrict(name) {
  if (!name) return null;
  return BY_KEY.get(key(name)) || null;
}

module.exports = { DIVISIONS, DISTRICTS, findDistrict };
