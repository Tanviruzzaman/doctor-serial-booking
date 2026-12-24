// F7: hospitals all over Bangladesh, and "add a missing hospital".
// - hospitals.area now holds the district (one of 64), hospitals.division its division.
// - A hospital a doctor adds is 'pending' until the admin approves it (or merges it into the
//   same place already in the list). Only approved hospitals are listed publicly, but the doctor
//   who added one can already use it for their own chamber.
const { findDistrict } = require('../src/lib/districts');

exports.up = async function up(knex) {
  await knex.schema.alterTable('hospitals', (t) => {
    t.string('division', 30).nullable();
    t.string('status', 20).notNullable().defaultTo('approved');
    t.integer('added_by').unsigned().nullable().references('id').inTable('users').onDelete('SET NULL');
    t.string('rejection_reason', 255).nullable();
    t.datetime('created_at').nullable();
    t.index(['status']);
    t.index(['division']);
  });

  // Existing rows: tidy the district spelling and fill in the division.
  const areas = await knex('hospitals').distinct('area').whereNotNull('area');
  for (const { area } of areas) {
    const d = findDistrict(area);
    if (d) await knex('hospitals').where({ area }).update({ area: d.name, division: d.division });
  }
  await knex('hospitals').update({ created_at: knex.ref('updated_at') });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('hospitals', (t) => {
    t.dropForeign(['added_by']);
    t.dropIndex(['status']);
    t.dropIndex(['division']);
  });
  await knex.schema.alterTable('hospitals', (t) => {
    t.dropColumn('division');
    t.dropColumn('status');
    t.dropColumn('added_by');
    t.dropColumn('rejection_reason');
    t.dropColumn('created_at');
  });
};
