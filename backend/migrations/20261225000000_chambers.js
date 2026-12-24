// F5 (docs/SAAS-FEATURE-PLAN.md): several chambers per doctor.
// A chamber = where and when a doctor sits: a hospital (or a private address), fee, room,
// weekly schedule with a daily limit, and its own serial numbers and live queue.
//
// Existing data is kept: every doctor gets one chamber made from their old hospital, chamber
// text, area, fee and check-in setting; schedules, bookings and queues are linked to it.
// Those columns are then removed from `doctors`, so the chamber is the only place they live.
// See docs/SYSTEM-DESIGN.md, section 18.

// SQLite (used by the tests) removes a column by rebuilding the table, which its foreign-key
// check refuses while other tables point at `doctors`. The check is switched off around that step,
// and SQLite can only do that outside a transaction. MySQL commits each schema change on its own
// anyway, so it loses nothing.
exports.config = { transaction: false };

const isSqlite = (knex) => knex.client.config.client !== 'mysql2';

async function withoutForeignKeys(knex, fn) {
  if (!isSqlite(knex)) return fn();
  await knex.raw('PRAGMA foreign_keys = OFF');
  try {
    return await fn();
  } finally {
    await knex.raw('PRAGMA foreign_keys = ON');
  }
}

exports.up = async function up(knex) {
  await knex.schema.createTable('chambers', (t) => {
    t.increments('id').primary();
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.integer('hospital_id').unsigned().nullable().references('id').inTable('hospitals');
    t.string('name', 150).notNullable();
    t.string('address', 255).nullable();
    t.string('area', 100).nullable();
    t.string('room', 50).nullable();
    t.decimal('fee', 8, 2).nullable();
    t.boolean('require_checkin').notNullable().defaultTo(false);
    t.boolean('active').notNullable().defaultTo(true);
    t.datetime('created_at').notNullable();
    t.index(['doctor_id']);
    t.index(['hospital_id']);
  });

  const now = new Date();
  const chamberOf = new Map(); // doctor id -> chamber id
  const doctors = await knex('doctors as d')
    .leftJoin('hospitals as h', 'h.id', 'd.hospital_id')
    .select('d.*', 'h.name as hospital_name', 'h.address as hospital_address');
  for (const d of doctors) {
    const [id] = await knex('chambers').insert({
      doctor_id: d.id,
      hospital_id: d.hospital_id,
      name: d.hospital_name || d.chamber || 'Chamber',
      address: d.hospital_id ? d.hospital_address : d.chamber,
      area: d.area,
      fee: d.fee,
      require_checkin: !!d.require_checkin,
      active: true,
      created_at: now,
    });
    chamberOf.set(d.id, typeof id === 'object' ? id.id : id);
  }

  // Schedules: one per chamber per weekday (a doctor may sit in two chambers on one day).
  await knex.schema.alterTable('schedules', (t) => {
    t.integer('chamber_id').unsigned().nullable().references('id').inTable('chambers');
    t.index(['doctor_id'], 'schedules_doctor_idx');
  });
  for (const [doctorId, chamberId] of chamberOf) {
    await knex('schedules').where({ doctor_id: doctorId }).update({ chamber_id: chamberId });
  }
  await knex.schema.alterTable('schedules', (t) => {
    t.unique(['chamber_id', 'day_of_week'], { indexName: 'one_day_per_chamber' });
    t.dropUnique(['doctor_id', 'day_of_week']);
  });

  // Appointments: serial numbers are per chamber per day.
  await knex.schema.alterTable('appointments', (t) => {
    t.integer('chamber_id').unsigned().nullable().references('id').inTable('chambers');
    t.index(['doctor_id', 'date'], 'appointments_doctor_date_idx');
  });
  for (const [doctorId, chamberId] of chamberOf) {
    await knex('appointments').where({ doctor_id: doctorId }).update({ chamber_id: chamberId });
  }
  await knex.schema.alterTable('appointments', (t) => {
    t.unique(['chamber_id', 'date', 'serial_no'], { indexName: 'one_serial_per_chamber' });
    t.dropUnique(['doctor_id', 'date', 'serial_no'], 'one_serial');
  });

  // Live queue: one per chamber per day. The primary key changes, so the table is rebuilt.
  await knex.schema.createTable('queue_status_new', (t) => {
    t.integer('chamber_id').unsigned().notNullable().references('id').inTable('chambers');
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.date('date').notNullable();
    t.integer('current_serial').notNullable().defaultTo(0);
    t.decimal('avg_minutes_per_patient', 5, 2).notNullable().defaultTo(10);
    t.boolean('is_paused').notNullable().defaultTo(false);
    t.datetime('last_called_at').nullable();
    t.integer('delay_minutes').notNullable().defaultTo(0);
    t.string('delay_note', 200).nullable();
    t.datetime('delay_set_at').nullable();
    t.primary(['chamber_id', 'date']);
    t.index(['doctor_id']);
  });
  for (const q of await knex('queue_status').select('*')) {
    await knex('queue_status_new').insert({ ...q, chamber_id: chamberOf.get(q.doctor_id) });
  }
  await knex.schema.dropTable('queue_status');
  await knex.schema.renameTable('queue_status_new', 'queue_status');

  // The doctor keeps only who they are; where they sit lives in chambers.
  await withoutForeignKeys(knex, async () => {
    await knex.schema.alterTable('doctors', (t) => {
      t.dropForeign(['hospital_id']);
    });
    await knex.schema.alterTable('doctors', (t) => {
      t.dropColumn('hospital_id');
      t.dropColumn('chamber');
      t.dropColumn('area');
      t.dropColumn('fee');
      t.dropColumn('require_checkin');
    });
  });
};

exports.down = async function down(knex) {
  await withoutForeignKeys(knex, () => knex.schema.alterTable('doctors', (t) => {
    t.integer('hospital_id').unsigned().nullable().references('id').inTable('hospitals');
    t.string('chamber', 150);
    t.string('area', 100);
    t.decimal('fee', 8, 2);
    t.boolean('require_checkin').notNullable().defaultTo(false);
  }));
  // Each doctor gets back the details of their first chamber. Other chambers are lost.
  const first = new Map();
  for (const c of await knex('chambers').orderBy('id')) if (!first.has(c.doctor_id)) first.set(c.doctor_id, c);
  for (const [doctorId, c] of first) {
    await knex('doctors').where({ id: doctorId }).update({
      hospital_id: c.hospital_id, chamber: c.address ? `${c.name}, ${c.address}` : c.name,
      area: c.area, fee: c.fee, require_checkin: c.require_checkin,
    });
  }
  const keep = [...first.values()].map((c) => c.id);

  await knex.schema.createTable('queue_status_old', (t) => {
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.date('date').notNullable();
    t.integer('current_serial').notNullable().defaultTo(0);
    t.decimal('avg_minutes_per_patient', 5, 2).notNullable().defaultTo(10);
    t.boolean('is_paused').notNullable().defaultTo(false);
    t.datetime('last_called_at').nullable();
    t.integer('delay_minutes').notNullable().defaultTo(0);
    t.string('delay_note', 200).nullable();
    t.datetime('delay_set_at').nullable();
    t.primary(['doctor_id', 'date']);
  });
  for (const { chamber_id: chamberId, ...q } of await knex('queue_status').whereIn('chamber_id', keep)) {
    await knex('queue_status_old').insert(q);
  }
  await knex.schema.dropTable('queue_status');
  await knex.schema.renameTable('queue_status_old', 'queue_status');

  await knex('appointments').whereNotIn('chamber_id', keep).del();
  await knex.schema.alterTable('appointments', (t) => {
    t.unique(['doctor_id', 'date', 'serial_no'], { indexName: 'one_serial' });
    t.dropUnique(['chamber_id', 'date', 'serial_no'], 'one_serial_per_chamber');
    t.dropIndex(['doctor_id', 'date'], 'appointments_doctor_date_idx');
    t.dropForeign(['chamber_id']);
  });
  await knex.schema.alterTable('appointments', (t) => t.dropColumn('chamber_id'));

  await knex('schedules').whereNotIn('chamber_id', keep).del();
  await knex.schema.alterTable('schedules', (t) => {
    t.unique(['doctor_id', 'day_of_week']);
    t.dropUnique(['chamber_id', 'day_of_week'], 'one_day_per_chamber');
    t.dropIndex(['doctor_id'], 'schedules_doctor_idx');
    t.dropForeign(['chamber_id']);
  });
  await knex.schema.alterTable('schedules', (t) => t.dropColumn('chamber_id'));

  await knex.schema.dropTable('chambers');
};
