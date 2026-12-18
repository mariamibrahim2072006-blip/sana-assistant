import { sql } from '../db/client.js';

// Every database query the app needs, in one place.
// Each function takes the user id so one person can never read another
// person's data.

export type User = {
  id: string;
  email: string;
  name: string;
  is_owner: boolean;
  created_at: string;
  last_seen_at: string | null;
};

export type Thread = {
  id: string;
  title: string;
  created_at: string;
};

export type Message = {
  id: number;
  thread_id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  tool_name: string | null;
  tool_input: Record<string, unknown> | null;
  tool_output: string | null;
  created_at: string;
};

export type Memory = {
  id: number;
  fact: string;
  created_at: string;
};

export type Reminder = {
  id: number;
  text: string;
  due_at: string | null;
  done: boolean;
  created_at: string;
};

// ---------- users ----------

export async function findUserByEmail(email: string) {
  const rows = await sql<User & { password_hash: string }>(
    'select * from users where lower(email) = lower($1)',
    [email]
  );
  return rows[0] ?? null;
}

export async function createUser(input: {
  email: string;
  name: string;
  passwordHash: string;
  isOwner: boolean;
}) {
  const rows = await sql<User>(
    `insert into users (email, name, password_hash, is_owner)
     values ($1, $2, $3, $4)
     returning id, email, name, is_owner, created_at, last_seen_at`,
    [input.email, input.name, input.passwordHash, input.isOwner]
  );
  return rows[0];
}

export async function touchUser(userId: string) {
  await sql(
    `update users set last_seen_at = now()
      where id = $1 and (last_seen_at is null or last_seen_at < now() - interval '5 minutes')`,
    [userId]
  );
}

// ---------- threads ----------

export async function listThreads(userId: string) {
  return sql<Thread>(
    'select id, title, created_at from threads where user_id = $1 order by created_at desc limit 100',
    [userId]
  );
}

export async function createThread(userId: string, title: string) {
  const rows = await sql<Thread>(
    'insert into threads (user_id, title) values ($1, $2) returning id, title, created_at',
    [userId, title]
  );
  return rows[0];
}

export async function getThread(userId: string, threadId: string) {
  const rows = await sql<Thread>(
    'select id, title, created_at from threads where id = $1 and user_id = $2',
    [threadId, userId]
  );
  return rows[0] ?? null;
}

export async function renameThread(userId: string, threadId: string, title: string) {
  await sql('update threads set title = $3 where id = $1 and user_id = $2', [
    threadId,
    userId,
    title,
  ]);
}

export async function deleteThread(userId: string, threadId: string) {
  await sql('delete from threads where id = $1 and user_id = $2', [threadId, userId]);
}

// ---------- messages ----------

export async function listMessages(userId: string, threadId: string) {
  return sql<Message>(
    `select id, thread_id, role, content, tool_name, tool_input, tool_output, created_at
       from messages
      where thread_id = $1 and user_id = $2
      order by id asc`,
    [threadId, userId]
  );
}

export async function addMessage(input: {
  threadId: string;
  userId: string;
  role: Message['role'];
  content?: string;
  toolName?: string | null;
  toolInput?: unknown;
  toolOutput?: string | null;
}) {
  const rows = await sql<Message>(
    `insert into messages (thread_id, user_id, role, content, tool_name, tool_input, tool_output)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning id, thread_id, role, content, tool_name, tool_input, tool_output, created_at`,
    [
      input.threadId,
      input.userId,
      input.role,
      input.content ?? '',
      input.toolName ?? null,
      input.toolInput ? JSON.stringify(input.toolInput) : null,
      input.toolOutput ?? null,
    ]
  );
  return rows[0];
}

// ---------- long-term memory ----------

export async function saveMemory(userId: string, threadId: string | null, fact: string) {
  const rows = await sql<Memory>(
    'insert into memories (user_id, thread_id, fact) values ($1, $2, $3) returning id, fact, created_at',
    [userId, threadId, fact]
  );
  return rows[0];
}

export async function recentMemories(userId: string, limit = 25) {
  return sql<Memory>(
    'select id, fact, created_at from memories where user_id = $1 order by id desc limit $2',
    [userId, limit]
  );
}

export async function searchMemories(userId: string, keywords: string[], limit = 10) {
  if (keywords.length === 0) return [];
  const patterns = keywords.map((word) => `%${word}%`);
  return sql<Memory>(
    `select id, fact, created_at
       from memories
      where user_id = $1 and fact ilike any($2::text[])
      order by id desc
      limit $3`,
    [userId, patterns, limit]
  );
}

// ---------- reminders ----------

export async function createReminder(userId: string, text: string, dueAt: string | null) {
  const rows = await sql<Reminder>(
    `insert into reminders (user_id, text, due_at) values ($1, $2, $3)
     returning id, text, due_at, done, created_at`,
    [userId, text, dueAt]
  );
  return rows[0];
}

export async function listReminders(userId: string, limit = 20) {
  return sql<Reminder>(
    `select id, text, due_at, done, created_at
       from reminders
      where user_id = $1 and done = false
      order by coalesce(due_at, created_at) asc
      limit $2`,
    [userId, limit]
  );
}

// ---------- files ----------

export async function createFile(userId: string, name: string, content: string) {
  const rows = await sql<{ id: string; name: string; created_at: string }>(
    'insert into files (user_id, name, content) values ($1, $2, $3) returning id, name, created_at',
    [userId, name, content]
  );
  return rows[0];
}

export async function getFile(userId: string, fileId: string) {
  const rows = await sql<{ id: string; name: string; content: string }>(
    'select id, name, content from files where id = $1 and user_id = $2',
    [fileId, userId]
  );
  return rows[0] ?? null;
}

// ---------- rate limit ----------

// Counts the user's messages in the last hour so one account cannot burn
// the whole free API quota.
export async function messagesLastHour(userId: string) {
  const rows = await sql<{ count: string }>(
    `select count(*)::text as count
       from messages
      where user_id = $1 and role = 'user' and created_at > now() - interval '1 hour'`,
    [userId]
  );
  return Number(rows[0]?.count ?? 0);
}

// ---------- telegram ----------

export async function getUserById(userId: string) {
  const rows = await sql<User>(
    'select id, email, name, is_owner, created_at, last_seen_at from users where id = $1',
    [userId]
  );
  return rows[0] ?? null;
}

/** True the first time an update id is seen, false on a Telegram retry. */
export async function claimTelegramUpdate(updateId: number) {
  const rows = await sql<{ update_id: string }>(
    'insert into telegram_updates (update_id) values ($1) on conflict do nothing returning update_id',
    [updateId]
  );
  return rows.length > 0;
}

export type TelegramLink = {
  telegram_user_id: string;
  chat_id: string;
  user_id: string;
  thread_id: string | null;
};

/**
 * Finds or creates the link between a Telegram account and a Sana user.
 * When OWNER_EMAIL names an existing account (Mariam's web account), the bot
 * uses that account, so the memory and the tools are the same in both places.
 */
export async function linkTelegramChat(telegramUserId: string, chatId: number) {
  const existing = await sql<TelegramLink>(
    'select telegram_user_id::text, chat_id::text, user_id, thread_id from telegram_users where telegram_user_id = $1',
    [telegramUserId]
  );
  if (existing[0]) return existing[0];

  const ownerEmail = (process.env.OWNER_EMAIL ?? '').toLowerCase();
  let user: User | null = ownerEmail ? await findUserByEmail(ownerEmail) : null;

  if (!user) {
    const rows = await sql<User>(
      `insert into users (email, name, password_hash, is_owner)
       values ($1, $2, $3, false)
       on conflict (email) do update set name = excluded.name
       returning id, email, name, is_owner, created_at, last_seen_at`,
      [`telegram-${telegramUserId}@sana.local`, 'Mariam', 'telegram-only-account']
    );
    user = rows[0] ?? null;
  }

  if (!user) throw new Error('Could not create the account for this chat.');
  const thread = await createThread(user.id, 'Telegram');
  const rows = await sql<TelegramLink>(
    `insert into telegram_users (telegram_user_id, chat_id, user_id, thread_id)
     values ($1, $2, $3, $4)
     on conflict (telegram_user_id) do update set chat_id = excluded.chat_id
     returning telegram_user_id::text, chat_id::text, user_id, thread_id`,
    [telegramUserId, chatId, user.id, thread.id]
  );
  return rows[0];
}

/** The thread this Telegram chat writes to, created on first use. */
export async function telegramThread(telegramUserId: string) {
  const rows = await sql<TelegramLink>(
    'select telegram_user_id::text, chat_id::text, user_id, thread_id from telegram_users where telegram_user_id = $1',
    [telegramUserId]
  );
  const link = rows[0];
  if (!link) throw new Error('This chat is not linked yet.');
  if (link.thread_id) return link.thread_id;

  const thread = await createThread(link.user_id, 'Telegram');
  await sql('update telegram_users set thread_id = $2 where telegram_user_id = $1', [telegramUserId, thread.id]);
  return thread.id;
}

/** Starts a fresh conversation in the same chat, keeping the saved facts. */
export async function newTelegramThread(telegramUserId: string) {
  const rows = await sql<TelegramLink>(
    'select telegram_user_id::text, chat_id::text, user_id, thread_id from telegram_users where telegram_user_id = $1',
    [telegramUserId]
  );
  const link = rows[0];
  if (!link) throw new Error('This chat is not linked yet.');

  const thread = await createThread(link.user_id, 'Telegram');
  await sql('update telegram_users set thread_id = $2 where telegram_user_id = $1', [telegramUserId, thread.id]);
  return thread.id;
}

// ---------- owner dashboard ----------

export async function ownerOverview() {
  const totals = await sql<{
    users: string;
    threads: string;
    messages: string;
    memories: string;
  }>(`select
        (select count(*) from users)::text as users,
        (select count(*) from threads)::text as threads,
        (select count(*) from messages)::text as messages,
        (select count(*) from memories)::text as memories`);

  const users = await sql<{
    id: string;
    email: string;
    name: string;
    is_owner: boolean;
    created_at: string;
    last_seen_at: string | null;
    threads: string;
    messages: string;
    memories: string;
  }>(`select u.id, u.email, u.name, u.is_owner, u.created_at, u.last_seen_at,
            (select count(*) from threads t where t.user_id = u.id)::text as threads,
            (select count(*) from messages m where m.user_id = u.id)::text as messages,
            (select count(*) from memories me where me.user_id = u.id)::text as memories
       from users u
      order by u.created_at asc`);

  return { totals: totals[0], users };
}

export async function ownerUserDetail(userId: string) {
  const user = await sql<User>(
    'select id, email, name, is_owner, created_at, last_seen_at from users where id = $1',
    [userId]
  );
  const threads = await sql<Thread & { message_count: string }>(
    `select t.id, t.title, t.created_at,
            (select count(*) from messages m where m.thread_id = t.id)::text as message_count
       from threads t where t.user_id = $1 order by t.created_at desc limit 50`,
    [userId]
  );
  const messages = await sql<Message>(
    `select id, thread_id, role, content, tool_name, tool_input, tool_output, created_at
       from messages where user_id = $1 order by id desc limit 200`,
    [userId]
  );
  const memories = await sql<Memory>(
    'select id, fact, created_at from memories where user_id = $1 order by id desc limit 200',
    [userId]
  );
  return { user: user[0] ?? null, threads, messages, memories };
}
