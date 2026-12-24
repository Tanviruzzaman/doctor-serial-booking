// Demo data for development.
// WARNING: deletes all users, doctors, bookings and manually added hospitals first.
// Hospitals imported from OpenStreetMap (npm run import:osm) are kept.
// The hospitals and doctors below are made up, for the demo only.
const bcrypt = require('bcryptjs');
const { findDistrict } = require('../src/lib/districts');

const HOSPITALS = [
  { key: 'padma', name: 'Padma General Hospital', name_bn: 'পদ্মা জেনারেল হাসপাতাল', type: 'hospital', area: 'Rajshahi', address: 'Laxmipur, Rajshahi', phone: '0721-000001', lat: 24.3745, lon: 88.5839 },
  { key: 'shapla', name: 'Shapla Medical Centre', name_bn: 'শাপলা মেডিকেল সেন্টার', type: 'clinic', area: 'Rajshahi', address: 'Shaheb Bazar, Rajshahi', phone: '0721-000002', lat: 24.3655, lon: 88.6011 },
  { key: 'nobanno', name: 'Nobanno Diagnostic & Consultation', name_bn: 'নবান্ন ডায়াগনস্টিক', type: 'diagnostic', area: 'Rajshahi', address: 'Uposhohor, Rajshahi', phone: '0721-000003', lat: 24.3802, lon: 88.6178 },
  { key: 'meghna', name: 'Meghna City Hospital', name_bn: 'মেঘনা সিটি হাসপাতাল', type: 'hospital', area: 'Dhaka', address: 'Road 7, Dhanmondi, Dhaka', phone: '02-0000004', lat: 23.7461, lon: 90.3742 },
  { key: 'rupsha', name: 'Rupsha Clinic', name_bn: 'রূপসা ক্লিনিক', type: 'clinic', area: 'Khulna', address: 'KDA Avenue, Khulna', phone: '041-000005', lat: 22.8167, lon: 89.5500 },
];

const EVENING = { days: [0, 1, 2, 3, 4, 6], start: '17:00', end: '21:00', max: 30 }; // all days except Friday
const MORNING = { days: [6, 0, 1, 2, 3], start: '10:00', end: '13:00', max: 20 }; // Saturday to Wednesday
const THU_FRI_EVENING = { days: [4, 5], start: '18:00', end: '21:00', max: 25 };

const DOCTORS = [
  { name: 'Dr. Abdur Rahim', phone: '01711111111', specialty: 'Medicine', degree: 'MBBS, FCPS (Medicine)', hospital: 'padma', fee: 800, bmdc: 'A-10001', s: EVENING },
  { name: 'Dr. Nasrin Akter', phone: '01722222222', specialty: 'Gynaecology', degree: 'MBBS, FCPS (Gynae & Obs)', hospital: 'shapla', fee: 1000, bmdc: 'A-10002', s: EVENING },
  { name: 'Dr. Kamal Hossain', phone: '01733333333', specialty: 'Child Specialist', degree: 'MBBS, DCH, MD (Paediatrics)', hospital: 'meghna', fee: 1200, bmdc: 'A-10003', s: EVENING },
  { name: 'Dr. Farhana Islam', phone: '01744444441', specialty: 'Dermatology', degree: 'MBBS, DDV', hospital: 'nobanno', fee: 700, bmdc: 'A-10004', s: MORNING },
  // Two chambers (F5): Padma in the morning Sat–Wed, Nobanno on Thursday and Friday evenings.
  { name: 'Dr. Mahmudul Hasan', phone: '01755555551', specialty: 'Cardiology', degree: 'MBBS, MD (Cardiology)', hospital: 'padma', fee: 1500, bmdc: 'A-10005', s: MORNING,
    more: [{ hospital: 'nobanno', fee: 1200, room: 'Room 204', s: THU_FRI_EVENING }] },
  { name: 'Dr. Sultana Begum', phone: '01766666661', specialty: 'ENT', degree: 'MBBS, DLO, MS (ENT)', hospital: 'shapla', fee: 800, bmdc: 'A-10006', s: MORNING },
  { name: 'Dr. Tanvir Ahmed', phone: '01777777771', specialty: 'Orthopaedics', degree: 'MBBS, MS (Orthopaedics)', hospital: 'meghna', fee: 1200, bmdc: 'A-10007', s: MORNING },
  { name: 'Dr. Rafiqul Islam', phone: '01788888881', specialty: 'Diabetes & Hormone', degree: 'MBBS, MD (Endocrinology)', hospital: 'rupsha', fee: 1000, bmdc: 'A-10008', s: EVENING },
];

// Signed up on their own and waiting for the admin to check the BMDC number (F6, F13).
const PENDING_DOCTORS = [
  { name: 'Dr. Shirin Akhter', phone: '01799999991', specialty: 'Medicine', degree: 'MBBS, MD (Neurology)', bmdc: 'A-10009',
    experience: 6, languages: 'Bangla, English', about: 'Headache, epilepsy and stroke follow-up.',
    hospital: 'shapla', fee: 900, s: { days: [4], start: '16:00', end: '19:00', max: 15 } },
];

exports.HOSPITALS = HOSPITALS;
exports.DOCTORS = DOCTORS;

exports.seed = async function seed(knex) {
  await knex('audit_log').del();
  await knex('doctor_leaves').del();
  await knex('queue_status').del();
  await knex('appointments').del();
  await knex('schedules').del();
  await knex('chambers').del();
  await knex('users').update({ doctor_id: null });
  await knex('doctors').del();
  await knex('hospitals').where({ source: 'manual' }).del();
  await knex('users').del();

  const now = new Date();
  const hash = (p) => bcrypt.hash(p, 10);

  async function user(name, phone, password, role, doctorId = null) {
    const [id] = await knex('users').insert({
      name, phone, password: await hash(password), role, doctor_id: doctorId, created_at: now,
    });
    return id;
  }

  await user('Admin', '01700000000', 'admin123', 'admin');

  const hospitalIds = {};
  for (const { key, ...h } of HOSPITALS) {
    const [id] = await knex('hospitals').insert({
      ...h, division: findDistrict(h.area).division, status: 'approved', source: 'manual', created_at: now, updated_at: now,
    });
    hospitalIds[key] = id;
  }

  const doctorIds = [];
  for (const d of [...DOCTORS, ...PENDING_DOCTORS.map((x) => ({ ...x, pending: true }))]) {
    const userId = await user(d.name, d.phone, 'doctor123', 'doctor');
    const [doctorId] = await knex('doctors').insert({
      user_id: userId,
      specialty: d.specialty,
      degree: d.degree,
      bmdc_no: d.bmdc,
      experience_years: d.experience ?? null,
      languages: d.languages ?? null,
      about: d.about ?? null,
      active: true,
      status: d.pending ? 'pending' : 'approved',
      submitted_at: now,
      verified_at: d.pending ? null : now,
    });
    doctorIds.push(doctorId);
    for (const c of [{ hospital: d.hospital, fee: d.fee, s: d.s }, ...(d.more || [])]) {
      const h = HOSPITALS.find((x) => x.key === c.hospital);
      const [chamberId] = await knex('chambers').insert({
        doctor_id: doctorId,
        hospital_id: hospitalIds[c.hospital],
        name: h.name,
        address: h.address,
        area: h.area,
        room: c.room || null,
        fee: c.fee,
        active: true,
        created_at: now,
      });
      await knex('schedules').insert(c.s.days.map((day) => ({
        doctor_id: doctorId, chamber_id: chamberId, day_of_week: day, start_time: c.s.start, end_time: c.s.end, max_patients: c.s.max,
      })));
    }
  }

  // F7 demo: Dr. Shirin Akhter asked the admin to add a clinic that is not in the list yet.
  const shirin = await knex('users').where({ phone: PENDING_DOCTORS[0].phone }).first();
  const [requestedId] = await knex('hospitals').insert({
    name: 'Green Leaf Clinic', name_bn: 'গ্রিন লিফ ক্লিনিক', type: 'clinic', area: 'Rajshahi', division: 'Rajshahi',
    address: 'Kazla, Rajshahi', phone: '0721-000006', source: 'manual', status: 'pending', added_by: shirin.id,
    created_at: now, updated_at: now,
  });
  await knex('audit_log').insert({ user_id: shirin.id, action: 'requested', target_type: 'hospital', target_id: requestedId, created_at: now });

  await user('Staff of Dr. Rahim', '01800000001', 'staff123', 'staff', doctorIds[0]);
  await user('Patient One', '01900000001', 'patient123', 'patient');
  await user('Patient Two', '01900000002', 'patient123', 'patient');
};
