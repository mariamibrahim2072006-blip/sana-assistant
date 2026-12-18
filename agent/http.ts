import { runTurn } from './agent.js';
import { ensureSchema } from '../db/client.js';
import {
  checkPassword,
  clearCookie,
  createSession,
  deleteSession,
  hashPassword,
  sessionCookie,
  userFromToken,
  type SessionUser,
} from './auth.js';
import * as store from './store.js';

// These handlers are plain functions so the same code runs in two places:
//  - locally, inside the Express server in server/index.ts
//  - on Vercel, inside the small files in api/
// Both give us `req` with method/url/body/query/headers and `res` with
// status()/json()/setHeader().

type Req = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: any;
  query?: Record<string, string | string[] | undefined>;
};

type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string | string[]) => void;
  send: (body: string) => void;
  end: () => void;
};

const MAX_MESSAGES_PER_HOUR = 60;

function cookieToken(req: Req): string | undefined {
  const header = req.headers.cookie;
  const raw = Array.isArray(header) ? header.join('; ') : header ?? '';
  const match = /(?:^|;\s*)sana_session=([^;]+)/.exec(raw);
  return match?.[1];
}

async function currentUser(req: Req): Promise<SessionUser | null> {
  await ensureSchema();
  const user = await userFromToken(cookieToken(req));
  if (user) await store.touchUser(user.id);
  return user;
}

function bad(res: Res, code: number, message: string) {
  res.status(code).json({ error: message });
}

function fail(res: Res, error: unknown) {
  console.error('[sana]', error);
  const message = error instanceof Error ? error.message : 'Something went wrong';
  res.status(500).json({ error: message });
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

// ---------------------------------------------------------------------------
// /api/auth
// ---------------------------------------------------------------------------

export async function handleAuth(req: Req, res: Res) {
  try {
    await ensureSchema();
    if (req.method === 'GET') {
      const user = await currentUser(req);
      res.status(200).json({ user });
      return;
    }

    const action = str(req.body?.action);

    if (action === 'logout') {
      await deleteSession(cookieToken(req));
      res.setHeader('Set-Cookie', clearCookie());
      res.status(200).json({ ok: true });
      return;
    }

    const email = str(req.body?.email).toLowerCase();
    const password = str(req.body?.password);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      bad(res, 400, 'Please write a valid email address.');
      return;
    }
    if (password.length < 8) {
      bad(res, 400, 'The password needs at least 8 characters.');
      return;
    }

    if (action === 'signup') {
      if (process.env.ALLOW_SIGNUP === 'false') {
        bad(res, 403, 'Sign-up is closed on this deployment.');
        return;
      }
      const existing = await store.findUserByEmail(email);
      if (existing) {
        bad(res, 409, 'An account with this email already exists.');
        return;
      }

      const ownerEmail = (process.env.OWNER_EMAIL ?? '').toLowerCase();
      const user = await store.createUser({
        email,
        name: str(req.body?.name).slice(0, 60),
        passwordHash: hashPassword(password),
        isOwner: ownerEmail !== '' && email === ownerEmail,
      });

      const token = await createSession(user.id);
      res.setHeader('Set-Cookie', sessionCookie(token));
      res.status(201).json({ user });
      return;
    }

    if (action === 'login') {
      const found = await store.findUserByEmail(email);
      if (!found || !checkPassword(password, found.password_hash)) {
        bad(res, 401, 'Email or password is not correct.');
        return;
      }
      const token = await createSession(found.id);
      res.setHeader('Set-Cookie', sessionCookie(token));
      res.status(200).json({
        user: {
          id: found.id,
          email: found.email,
          name: found.name,
          is_owner: found.is_owner,
        },
      });
      return;
    }

    bad(res, 400, 'Unknown action.');
  } catch (error) {
    fail(res, error);
  }
}

// ---------------------------------------------------------------------------
// /api/threads
// ---------------------------------------------------------------------------

export async function handleThreads(req: Req, res: Res) {
  try {
    await ensureSchema();
    const user = await currentUser(req);
    if (!user) return bad(res, 401, 'Please sign in.');

    if (req.method === 'GET') {
      res.status(200).json({ threads: await store.listThreads(user.id) });
      return;
    }

    if (req.method === 'POST') {
      const thread = await store.createThread(user.id, 'New chat');
      res.status(201).json({ thread });
      return;
    }

    if (req.method === 'DELETE') {
      const id = str(req.query?.id);
      if (!id) return bad(res, 400, 'Missing thread id.');
      await store.deleteThread(user.id, id);
      res.status(200).json({ ok: true });
      return;
    }

    bad(res, 405, 'Method not allowed.');
  } catch (error) {
    fail(res, error);
  }
}

// ---------------------------------------------------------------------------
// /api/messages
// ---------------------------------------------------------------------------

export async function handleMessages(req: Req, res: Res) {
  try {
    await ensureSchema();
    const user = await currentUser(req);
    if (!user) return bad(res, 401, 'Please sign in.');

    const threadId = str(req.query?.threadId);
    if (!threadId) return bad(res, 400, 'Missing threadId.');

    const thread = await store.getThread(user.id, threadId);
    if (!thread) return bad(res, 404, 'Thread not found.');

    res.status(200).json({
      thread,
      messages: await store.listMessages(user.id, threadId),
    });
  } catch (error) {
    fail(res, error);
  }
}

// ---------------------------------------------------------------------------
// /api/chat  - one user message in, one agent turn out
// ---------------------------------------------------------------------------

export async function handleChat(req: Req, res: Res) {
  try {
    await ensureSchema();
    const user = await currentUser(req);
    if (!user) return bad(res, 401, 'Please sign in.');

    const text = str(req.body?.text);
    if (!text) return bad(res, 400, 'Message is empty.');
    if (text.length > 4000) return bad(res, 400, 'Message is too long.');

    const used = await store.messagesLastHour(user.id);
    if (used >= MAX_MESSAGES_PER_HOUR) {
      bad(res, 429, 'You reached the hourly limit. Please try again later.');
      return;
    }

    let threadId = str(req.body?.threadId);
    if (threadId) {
      const thread = await store.getThread(user.id, threadId);
      if (!thread) return bad(res, 404, 'Thread not found.');
    } else {
      const thread = await store.createThread(user.id, 'New chat');
      threadId = thread.id;
    }

    const language = req.body?.language === 'ar' ? 'ar' : 'en';
    const result = await runTurn({
      user: { id: user.id, name: user.name || user.email.split('@')[0] },
      threadId,
      text,
      language,
    });

    res.status(200).json({ threadId, ...result });
  } catch (error) {
    fail(res, error);
  }
}

// ---------------------------------------------------------------------------
// /api/files?id=...  - downloads a file the assistant wrote
// ---------------------------------------------------------------------------

export async function handleFiles(req: Req, res: Res) {
  try {
    await ensureSchema();
    const user = await currentUser(req);
    if (!user) return bad(res, 401, 'Please sign in.');

    const id = str(req.query?.id);
    if (!id) return bad(res, 400, 'Missing file id.');

    const file = await store.getFile(user.id, id);
    if (!file) return bad(res, 404, 'File not found.');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
    res.status(200).send(file.content);
  } catch (error) {
    fail(res, error);
  }
}

// ---------------------------------------------------------------------------
// /api/admin  - owner only
// ---------------------------------------------------------------------------

export async function handleAdmin(req: Req, res: Res) {
  try {
    await ensureSchema();
    const user = await currentUser(req);
    if (!user) return bad(res, 401, 'Please sign in.');
    if (!user.is_owner) return bad(res, 403, 'This page is for the owner only.');

    const view = str(req.query?.view) || 'overview';

    if (view === 'user') {
      const id = str(req.query?.id);
      if (!id) return bad(res, 400, 'Missing user id.');
      res.status(200).json(await store.ownerUserDetail(id));
      return;
    }

    res.status(200).json(await store.ownerOverview());
  } catch (error) {
    fail(res, error);
  }
}
