const knex = require('knex');
const knexfile = require('../knexfile');

function createDb() {
  return knex(knexfile);
}

function isMysql(db) {
  return db.client.config.client === 'mysql2';
}

module.exports = { createDb, isMysql };
