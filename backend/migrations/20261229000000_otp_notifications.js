// F10 + F14: phone OTP login and SMS alerts.
// - otp_codes: one-time login/sign-up codes. Only a hash is stored; 5 minutes, 5 tries.
// - notifications: the outbox. The API writes a row in the same transaction as the change
//   (booking, Next, leave...), and a worker sends it by SMS, retrying on failure. Patients also
//   see their rows in the app and website. dedupe_key stops the same alert going out twice.
//   OTP codes are never written here (the table would then hold working codes).
// - users.phone_verified_at: set when the person proves the number with an OTP.
exports.up = async function up(knex) {
  await knex.schema.createTable('otp_codes', (t) => {
    t.increments('id').primary();
    t.string('phone', 15).notNullable();
    t.string('purpose', 20).notNullable(); // login, register
    t.string('code_hash', 64).notNullable();
    t.integer('tries').notNullable().defaultTo(0);
    t.datetime('expires_at').notNullable();
    t.datetime('used_at').nullable();
    t.datetime('created_at').notNullable();
    t.index(['phone', 'created_at']);
  });

  await knex.schema.createTable('notifications', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.string('phone', 15).nullable();
    t.integer('appointment_id').unsigned().nullable().references('id').inTable('appointments').onDelete('SET NULL');
    t.string('channel', 10).notNullable().defaultTo('sms'); // sms (also shown in-app), in_app
    t.string('type', 30).notNullable(); // booked, ahead3, next, late, leave, reminder
    t.string('body', 500).notNullable();
    t.string('status', 10).notNullable().defaultTo('pending'); // pending, sent, failed
    t.integer('tries').notNullable().defaultTo(0);
    t.datetime('next_try_at').notNullable();
    t.string('error', 255).nullable();
    t.string('dedupe_key', 100).nullable().unique();
    t.datetime('created_at').notNullable();
    t.datetime('sent_at').nullable();
    t.datetime('read_at').nullable();
    t.index(['status', 'next_try_at']);
    t.index(['user_id', 'created_at']);
  });

  await knex.schema.alterTable('users', (t) => {
    t.datetime('phone_verified_at').nullable();
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('phone_verified_at');
  });
  await knex.schema.dropTableIfExists('notifications');
  await knex.schema.dropTableIfExists('otp_codes');
};
