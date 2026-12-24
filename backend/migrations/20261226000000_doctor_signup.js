// F6 + F13 (docs/SAAS-FEATURE-PLAN.md): doctors sign up themselves; the admin verifies them.
// - doctors.status: pending -> approved, or rejected (with a reason). Only approved doctors are shown
//   to patients and take serials. Doctors that already exist were added by the admin, so they are approved.
// - Profile fields: experience_years, languages, about.
// - bmdc_no is unique: one BMDC registration, one profile.
// - audit_log: who approved or rejected what, and when.

// Undoing removes columns from `doctors`: SQLite (tests) rebuilds the table for that, which needs its
// foreign-key check off, and that can only change outside a transaction. See 20261225000000_chambers.js.
exports.config = { transaction: false };

exports.up = async function up(knex) {
  await knex.schema.alterTable('doctors', (t) => {
    t.string('status', 20).notNullable().defaultTo('pending');
    t.datetime('submitted_at').nullable();
    t.datetime('verified_at').nullable();
    t.string('rejection_reason', 255).nullable();
    t.integer('experience_years').nullable();
    t.string('languages', 150).nullable();
    t.text('about').nullable();
  });
  const now = new Date();
  await knex('doctors').update({ status: 'approved', verified_at: now, submitted_at: now });
  // Empty strings would clash in the unique index; store "no number" as NULL.
  await knex('doctors').where({ bmdc_no: '' }).update({ bmdc_no: null });
  await knex.schema.alterTable('doctors', (t) => {
    t.unique(['bmdc_no'], { indexName: 'doctors_bmdc_unique' });
    t.index(['status']);
  });

  await knex.schema.createTable('audit_log', (t) => {
    t.increments('id').primary();
    t.integer('user_id').unsigned().nullable().references('id').inTable('users');
    t.string('action', 50).notNullable();
    t.string('target_type', 30).notNullable();
    t.integer('target_id').notNullable();
    t.string('note', 255).nullable();
    t.datetime('created_at').notNullable();
    t.index(['target_type', 'target_id']);
  });
};

exports.down = async function down(knex) {
  await knex.schema.dropTableIfExists('audit_log');
  await knex.schema.alterTable('doctors', (t) => {
    t.dropIndex(['status']);
    t.dropUnique(['bmdc_no'], 'doctors_bmdc_unique');
  });
  const sqlite = knex.client.config.client !== 'mysql2';
  if (sqlite) await knex.raw('PRAGMA foreign_keys = OFF');
  await knex.schema.alterTable('doctors', (t) => {
    t.dropColumn('status');
    t.dropColumn('submitted_at');
    t.dropColumn('verified_at');
    t.dropColumn('rejection_reason');
    t.dropColumn('experience_years');
    t.dropColumn('languages');
    t.dropColumn('about');
  });
  if (sqlite) await knex.raw('PRAGMA foreign_keys = ON');
};
