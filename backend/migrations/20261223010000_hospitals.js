// Hospitals and doctor details.
// - hospitals: imported from OpenStreetMap (source = 'osm', osm_id set) or added by the admin (source = 'manual').
//   A hospital takes online serials once at least one active doctor of our system works there;
//   the others are shown as "information only".
// - doctors: degree (e.g. "MBBS, FCPS (Medicine)"), BMDC registration number, and the hospital they sit at.

exports.up = async function up(knex) {
  await knex.schema.createTable('hospitals', (t) => {
    t.increments('id').primary();
    t.string('name', 200).notNullable();
    t.string('name_bn', 200).nullable();
    t.enu('type', ['hospital', 'clinic', 'diagnostic', 'doctors']).notNullable().defaultTo('hospital');
    t.string('area', 100).nullable();
    t.string('address', 255).nullable();
    t.string('phone', 50).nullable();
    t.string('website', 255).nullable();
    t.decimal('lat', 10, 7).nullable();
    t.decimal('lon', 10, 7).nullable();
    t.enu('source', ['osm', 'manual']).notNullable().defaultTo('manual');
    t.string('osm_id', 40).nullable().unique(); // e.g. "node/123456"
    t.datetime('updated_at').notNullable();
    t.index(['area']);
  });

  await knex.schema.alterTable('doctors', (t) => {
    t.integer('hospital_id').unsigned().nullable().references('id').inTable('hospitals');
    t.string('degree', 255).nullable();
    t.string('bmdc_no', 20).nullable();
  });
};

exports.down = async function down(knex) {
  await knex.schema.alterTable('doctors', (t) => {
    t.dropForeign(['hospital_id']);
    t.dropColumn('hospital_id');
    t.dropColumn('degree');
    t.dropColumn('bmdc_no');
  });
  await knex.schema.dropTableIfExists('hospitals');
};
