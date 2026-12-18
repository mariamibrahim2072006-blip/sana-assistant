// The database schema, kept as a string so the server can create the tables
// itself on first use (Vercel functions cannot read extra files at runtime).
// `npm run db:init` runs the same SQL.
export const SCHEMA_SQL = `-- Sana database schema.

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  email         text unique not null,
  name          text not null default '',
  password_hash text not null,
  is_owner      boolean not null default false,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz
);

create table if not exists sessions (
  token      text primary key,
  user_id    uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists threads (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  title      text not null default 'New chat',
  created_at timestamptz not null default now()
);

-- One row per chat message. Tool calls are also rows (role = 'tool'),
-- so the UI can show exactly which tool ran and what it returned.
create table if not exists messages (
  id          bigserial primary key,
  thread_id   uuid not null references threads(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  role        text not null,          -- 'user' | 'assistant' | 'tool'
  content     text not null default '',
  tool_name   text,
  tool_input  jsonb,
  tool_output text,
  created_at  timestamptz not null default now()
);

-- Long-term memory: facts the assistant chose to remember.
create table if not exists memories (
  id         bigserial primary key,
  user_id    uuid not null references users(id) on delete cascade,
  thread_id  uuid references threads(id) on delete set null,
  fact       text not null,
  created_at timestamptz not null default now()
);

create table if not exists reminders (
  id         bigserial primary key,
  user_id    uuid not null references users(id) on delete cascade,
  text       text not null,
  due_at     timestamptz,
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

-- Files the assistant writes with the write_file tool.
create table if not exists files (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  name       text not null,
  content    text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_thread_idx on messages (thread_id, id);
create index if not exists messages_user_time_idx on messages (user_id, created_at);
create index if not exists memories_user_idx on memories (user_id);
create index if not exists threads_user_idx on threads (user_id, created_at desc);

-- The Telegram side. One row links a Telegram account to the Sana user whose
-- memory and tools it uses, and to the thread it keeps writing to.
create table if not exists telegram_users (
  telegram_user_id bigint primary key,
  chat_id          bigint not null,
  user_id          uuid not null references users(id) on delete cascade,
  thread_id        uuid references threads(id) on delete set null,
  created_at       timestamptz not null default now()
);

-- Telegram resends an update when a reply is slow. Each update is handled once.
create table if not exists telegram_updates (
  update_id   bigint primary key,
  received_at timestamptz not null default now()
);
`;
