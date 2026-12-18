// A stand-in for the database, so the Telegram handler can be exercised
// without a Postgres server. Only the calls the handler makes are here.
export const state = {
  claimed: new Set<number>(),
  link: { telegram_user_id: '555000111', chat_id: '555000111', user_id: 'user-1', thread_id: 'thread-1' as string | null },
  threadsCreated: 0,
};

export async function claimTelegramUpdate(updateId: number) {
  if (state.claimed.has(updateId)) return false;
  state.claimed.add(updateId);
  return true;
}

export async function linkTelegramChat(telegramUserId: string, chatId: number) {
  state.link.telegram_user_id = telegramUserId;
  state.link.chat_id = String(chatId);
  return state.link;
}

export async function getUserById(userId: string) {
  return { id: userId, email: 'mariam@example.com', name: 'Mariam', is_owner: true, created_at: '', last_seen_at: null };
}

export async function telegramThread(telegramUserId: string) {
  if (!state.link.thread_id) {
    state.threadsCreated += 1;
    state.link.thread_id = `thread-${state.threadsCreated + 1}`;
  }
  return state.link.thread_id;
}

export async function newTelegramThread(telegramUserId: string) {
  state.threadsCreated += 1;
  state.link.thread_id = `thread-${state.threadsCreated + 1}`;
  return state.link.thread_id;
}

export async function touchUser() {}

export async function ensureSchema() {}
