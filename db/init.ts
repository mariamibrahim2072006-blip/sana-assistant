import 'dotenv/config';
import { pool } from './client.js';
import { SCHEMA_SQL } from './schema.js';

// Creates the tables. Safe to run more than once.
async function main() {
  await pool.query(SCHEMA_SQL);
  console.log('Database tables are ready.');
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
