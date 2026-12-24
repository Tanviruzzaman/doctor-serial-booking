// F8: a doctor invites their own assistant. The doctor gets a 6-digit code to give the assistant
// in person; the assistant joins with their phone number and that code. (When SMS comes, F14,
// the code can be sent by SMS.) Only a hash of the code is stored.
exports.up = async function up(knex) {
  await knex.schema.createTable('staff_invites', (t) => {
    t.increments('id').primary();
    t.integer('doctor_id').unsigned().notNullable().references('id').inTable('doctors').onDelete('CASCADE');
    t.string('name', 100).notNullable();
    t.string('phone', 15).notNullable();
    t.string('code_hash', 64).notNullable();
    t.integer('tries').notNullable().defaultTo(0);
    t.string('status', 20).notNullable().defaultTo('pending'); // pending, accepted, cancelled
    t.datetime('created_at').notNullable();
    t.datetime('expires_at').notNullable();
    t.datetime('accepted_at').nullable();
    t.integer('user_id').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.index(['phone', 'status']);
    t.index(['doctor_id', 'status']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('staff_invites');
};
