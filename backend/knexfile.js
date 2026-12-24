const config = require('./src/config');

// Used by the knex command line (npm run migrate / npm run seed).
module.exports = {
  client: 'mysql2',
  connection: {
    ...config.db,
    // DATE columns come back as 'YYYY-MM-DD' strings, not JS Dates in local time.
    dateStrings: ['DATE'],
    timezone: 'Z',
  },
  pool: { min: 0, max: 10 },
  migrations: { directory: './migrations' },
  seeds: { directory: './seeds' },
};
