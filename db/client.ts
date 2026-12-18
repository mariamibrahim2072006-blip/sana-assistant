import 'dotenv/config';
import { Pool } from 'pg';
import { SCHEMA_SQL } from './schema.js';

// One shared connection pool for the whole process.
// On Vercel every serverless instance makes its own small pool,
// so keep the max low.
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is missing. Copy .env.example to .env and fill it in.');
}

const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

export const pool = new Pool({
  connectionString,
  max: 3,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = []
): Promise<T[]> {
  const result = await pool.query(text, params);
  return result.rows as T[];
}

// The first request on a fresh database creates the tables, so a new
// deployment works without a manual migration step.
let schemaReady: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      // A lock on one connection stops two cold function instances from
      // creating the same table at the same moment.
      const client = await pool.connect();
      try {
        await client.query('select pg_advisory_lock(918273645)');
        await client.query(SCHEMA_SQL);
      } finally {
        await client.query('select pg_advisory_unlock(918273645)').catch(() => undefined);
        client.release();
      }
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}
