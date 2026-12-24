// Initial schema. Follows section 5 of docs/PLAN.md, with these additions:
// - users.doctor_id: the doctor a staff member works for
// - doctors.area and doctors.active (doctors are deactivated, not deleted,
//   because old appointments point to them)
// - schedules: one row per doctor per weekday
// - appointments.patient_id may be null for walk-ins without an account;
//   patient_name / patient_phone hold their details; done_at for reports
// - queue_status.last_called_at, used to measure minutes per patient

exports.up = async function up(knex) {
  await knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.string('name', 100).notNullable();
    t.string('phone', 15).notNullable().unique();
    t.string('password', 255).notNullable();
    t.enu('role', ['patient', 'staff', 'doctor', 'admin']).notNullable().defaultTo('patient');
    t.integer('doctor_id').unsigned().nullable();
    t.datetime('created_at').notNullable();
  });

  await knex.schema.createTable('doctors', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().notNullable().references('id').inTable('users');
    t.string('specialty', 100);
    t.string('chamber', 150);
    t.string('area', 100);
    t.decimal('fee', 8, 2);
    t.boolean('active').notNullable().defaultTo(true);
  });

  await knex.schema.createTable('schedules', (t) => {
    t.increments('id').primary();
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.tinyint('day_of_week').notNullable(); // 0 = Sunday ... 6 = Saturday
    t.time('start_time').notNullable();
    t.time('end_time').notNullable();
    t.integer('max_patients').notNullable().defaultTo(30);
    t.unique(['doctor_id', 'day_of_week']);
  });

  await knex.schema.createTable('appointments', (t) => {
    t.increments('id').primary();
    t.integer('patient_id').unsigned().nullable().references('id').inTable('users');
    t.string('patient_name', 100).nullable();
    t.string('patient_phone', 15).nullable();
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.date('date').notNullable();
    t.integer('serial_no').notNullable();
    t.enu('status', ['booked', 'waiting', 'in_progress', 'done', 'no_show', 'cancelled'])
      .notNullable()
      .defaultTo('booked');
    t.boolean('is_walk_in').notNullable().defaultTo(false);
    t.datetime('booked_at').notNullable();
    t.datetime('called_at').nullable();
    t.datetime('done_at').nullable();
    t.unique(['doctor_id', 'date', 'serial_no'], { indexName: 'one_serial' });
    t.index(['patient_id']);
  });

  await knex.schema.createTable('queue_status', (t) => {
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.date('date').notNullable();
    t.integer('current_serial').notNullable().defaultTo(0);
    t.decimal('avg_minutes_per_patient', 5, 2).notNullable().defaultTo(10);
    t.boolean('is_paused').notNullable().defaultTo(false);
    t.datetime('last_called_at').nullable();
    t.primary(['doctor_id', 'date']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('queue_status');
  await knex.schema.dropTableIfExists('appointments');
  await knex.schema.dropTableIfExists('schedules');
  await knex.schema.dropTableIfExists('doctors');
  await knex.schema.dropTableIfExists('users');
};
