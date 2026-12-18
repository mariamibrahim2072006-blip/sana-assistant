import 'dotenv/config';
import { Pool } from 'pg';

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
