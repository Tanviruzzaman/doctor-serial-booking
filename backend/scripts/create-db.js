// Creates the MySQL database named in .env if it does not exist yet.
const mysql = require('mysql2/promise');
const config = require('../src/config');

async function main() {
  const { database, ...server } = config.db;
  const conn = await mysql.createConnection(server);
  await conn.query(
    `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
  );
  await conn.end();
  console.log(`Database "${database}" is ready.`);
}

main().catch((err) => {
  console.error('Could not create the database:', err.message);
  process.exit(1);
});
