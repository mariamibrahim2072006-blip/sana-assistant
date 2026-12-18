import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { sql } from '../db/client.js';

// Passwords are stored as "salt:hash" using scrypt from Node's own crypto.
// No extra dependency, and the hash can never be reversed into the password.
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const attempt = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return attempt.length === expected.length && timingSafeEqual(attempt, expected);
}

// A session is a random token stored in the database and sent to the browser
// as an httpOnly cookie. Logging out deletes the row.
const SESSION_DAYS = 30;

export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await sql(
    `insert into sessions (token, user_id, expires_at)
     values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [token, userId]
  );
  return token;
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  is_owner: boolean;
};

export async function userFromToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const rows = await sql<SessionUser>(
    `select u.id, u.email, u.name, u.is_owner
       from sessions s
       join users u on u.id = s.user_id
      where s.token = $1 and s.expires_at > now()`,
    [token]
  );
  return rows[0] ?? null;
}

export async function deleteSession(token: string | undefined): Promise<void> {
  if (!token) return;
  await sql('delete from sessions where token = $1', [token]);
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `sana_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 24 * 60 * 60}${secure}`;
}

export function clearCookie(): string {
  return 'sana_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
}

// Small helper so logs never show a full email address.
export function shortHash(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 8);
}
