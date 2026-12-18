import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool } from './client';

// Creates the tables in db/schema.sql. Safe to run more than once.
const here = dirname(fileURLToPath(import.meta.url));

async function main() {
  const schema = readFileSync(join(here, 'schema.sql'), 'utf8');
  await pool.query(schema);
  console.log('Database tables are ready.');
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
