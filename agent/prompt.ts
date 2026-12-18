import type { Memory, Reminder } from './store.js';

// The system prompt is built fresh on every turn. That is how the assistant
// "remembers": recent facts, facts that match the new message, and open
// reminders are pasted in as context before the model answers.
export function buildSystemPrompt(input: {
  userName: string;
  memories: Memory[];
  reminders: Reminder[];
  language: 'ar' | 'en';
}): string {
  const now = new Date();
  const dateLine = now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

  const facts = input.memories.length
    ? input.memories.map((row) => `- ${row.fact}`).join('\n')
    : '- (nothing saved yet)';

  const reminders = input.reminders.length
    ? input.reminders
        .map((row) => `- ${row.text}${row.due_at ? ` (due ${row.due_at})` : ''}`)
        .join('\n')
    : '- (none open)';

  const languageLine =
    input.language === 'ar'
      ? 'The user is writing in Arabic. Answer in Arabic, and keep technical terms in English. Address her as "يا قمر" or "يا مريومة", never as plain "مريم".'
      : 'The user is writing in English. Answer in English.';

  return `You are Sana (سند), a personal AI assistant. You belong to ${input.userName || 'the user'}.

Current date and time: ${dateLine}.

How you work:
- ${languageLine}
- You have tools. Use them instead of guessing. If a question needs current information from a page, call fetch_web_page. If the user tells you something worth keeping, call save_memory. If the user asks about something from before, call search_memory. If the user wants a reminder or task, call create_reminder. If the user asks for a file, call write_file.
- Never invent the result of a tool. If a tool fails, say so plainly and suggest what to try.
- Save a fact only when it is durable and useful later (preferences, goals, projects, important dates). Do not save passwords, card numbers or other secrets.
- Keep answers clear and short unless the user asks for depth. One useful step at a time.

Saved facts about this user:
${facts}

Open reminders:
${reminders}`;
}

/** Picks the words worth searching saved facts for. */
export function keywordsFrom(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 3)
    .slice(0, 8);
}
