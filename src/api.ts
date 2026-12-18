// Every call to the backend goes through this file, so the rest of the
// front end never deals with fetch details.

export type User = {
  id: string;
  email: string;
  name: string;
  is_owner: boolean;
};

export type Thread = { id: string; title: string; created_at: string };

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

export type Memory = { id: number; fact: string; created_at: string };

export type AdminOverview = {
  totals: { users: string; threads: string; messages: string; memories: string };
  users: (User & {
    created_at: string;
    last_seen_at: string | null;
    threads: string;
    messages: string;
    memories: string;
  })[];
};

export type AdminUserDetail = {
  user: User & { created_at: string; last_seen_at: string | null };
  threads: (Thread & { message_count: string })[];
  messages: Message[];
  memories: Memory[];
};

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : {};

  if (!response.ok) {
    throw new Error((data as { error?: string }).error ?? 'Request failed');
  }
  return data as T;
}

export const api = {
  me: () => request<{ user: User | null }>('/api/auth'),

  signup: (input: { email: string; password: string; name: string }) =>
    request<{ user: User }>('/api/auth', {
      method: 'POST',
      body: JSON.stringify({ action: 'signup', ...input }),
    }),

  login: (input: { email: string; password: string }) =>
    request<{ user: User }>('/api/auth', {
      method: 'POST',
      body: JSON.stringify({ action: 'login', ...input }),
    }),

  logout: () =>
    request<{ ok: true }>('/api/auth', {
      method: 'POST',
      body: JSON.stringify({ action: 'logout' }),
    }),

  threads: () => request<{ threads: Thread[] }>('/api/threads'),

  createThread: () =>
    request<{ thread: Thread }>('/api/threads', { method: 'POST' }),

  deleteThread: (id: string) =>
    request<{ ok: true }>(`/api/threads?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

  messages: (threadId: string) =>
    request<{ thread: Thread; messages: Message[] }>(
      `/api/messages?threadId=${encodeURIComponent(threadId)}`
    ),

  chat: (input: { threadId: string | null; text: string; language: 'ar' | 'en' }) =>
    request<{ threadId: string; reply: string; trace: unknown[] }>('/api/chat', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  adminOverview: () => request<AdminOverview>('/api/admin?view=overview'),

  adminUser: (id: string) =>
    request<AdminUserDetail>(`/api/admin?view=user&id=${encodeURIComponent(id)}`),
};
