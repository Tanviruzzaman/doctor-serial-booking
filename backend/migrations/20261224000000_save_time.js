// Features F1–F4 of docs/SAAS-FEATURE-PLAN.md: save patients' time.
// - F1 expected time: appointments.expected_at (the time promised at booking, kept to measure accuracy),
//   users.travel_minutes (for "leave home by").
// - F2 check-in, skip and rejoin: appointments.checked_in_at, skipped_at, rejoin_after;
//   doctors.require_checkin (off by default, so the queue works as before until the doctor turns it on).
//   A skipped patient keeps status 'booked' with skipped_at set, so the status list does not change.
// - F3 running late: queue_status.delay_minutes, delay_note, delay_set_at.
// - F4 leave: doctor_leaves; appointments.cancel_reason ('patient' or 'doctor_leave').

exports.up = async function up(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.integer('travel_minutes').notNullable().defaultTo(30);
  });

  await knex.schema.alterTable('doctors', (t) => {
    t.boolean('require_checkin').notNullable().defaultTo(false);
  });

  await knex.schema.alterTable('appointments', (t) => {
    t.datetime('expected_at').nullable();
    t.datetime('checked_in_at').nullable();
    t.datetime('skipped_at').nullable();
    t.integer('rejoin_after').nullable();
    t.string('cancel_reason', 20).nullable();
  });

  await knex.schema.alterTable('queue_status', (t) => {
    t.integer('delay_minutes').notNullable().defaultTo(0);
    t.string('delay_note', 200).nullable();
    t.datetime('delay_set_at').nullable();
  });

  await knex.schema.createTable('doctor_leaves', (t) => {
    t.increments('id').primary();
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors');
    t.date('from_date').notNullable();
    t.date('to_date').notNullable();
    t.string('reason', 200).nullable();
    t.datetime('created_at').notNullable();
    t.index(['doctor_id', 'from_date']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('doctor_leaves');
  await knex.schema.alterTable('queue_status', (t) => {
    t.dropColumn('delay_minutes');
    t.dropColumn('delay_note');
    t.dropColumn('delay_set_at');
  });
  await knex.schema.alterTable('appointments', (t) => {
    t.dropColumn('expected_at');
    t.dropColumn('checked_in_at');
    t.dropColumn('skipped_at');
    t.dropColumn('rejoin_after');
    t.dropColumn('cancel_reason');
  });
  await knex.schema.alterTable('doctors', (t) => {
    t.dropColumn('require_checkin');
  });
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('travel_minutes');
  });
};
