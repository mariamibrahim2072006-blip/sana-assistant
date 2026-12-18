import type { FunctionDeclaration } from './gemini.js';
import * as store from './store.js';

// ---------------------------------------------------------------------------
// The tools the model can call. Each one is a normal TypeScript function plus
// a declaration that tells the model its name, what it does, and its inputs.
// To add a tool: write the function, add its declaration, add a case in runTool.
// ---------------------------------------------------------------------------

export type ToolContext = {
  userId: string;
  threadId: string;
};

export type ToolResult = {
  /** What goes back to the model. */
  result: Record<string, unknown>;
  /** One line for the UI and the database, so a person can read it. */
  summary: string;
};

export const toolDeclarations: FunctionDeclaration[] = [
  {
    name: 'fetch_web_page',
    description:
      'Open a web page and return its readable text. Use it when the answer depends on current information from a URL.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'Full URL starting with http:// or https://' },
      },
      required: ['url'],
    },
  },
  {
    name: 'save_memory',
    description:
      'Save one durable fact about the user for later conversations (a preference, a goal, a project, a date). Write it as a short standalone sentence.',
    parameters: {
      type: 'OBJECT',
      properties: {
        fact: { type: 'STRING', description: 'The fact, in one clear sentence.' },
      },
      required: ['fact'],
    },
  },
  {
    name: 'search_memory',
    description:
      'Search the saved facts about the user. Use it when the user refers to something from an earlier conversation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Words to look for in saved facts.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_reminder',
    description:
      'Create a reminder or task for the user. Use an ISO date-time for due_at when the user gave a time.',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'What to be reminded about.' },
        due_at: {
          type: 'STRING',
          description: 'When, as an ISO date-time like 2026-12-20T09:00:00Z. Optional.',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'list_reminders',
    description: 'List the reminders the user has not completed yet.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'write_file',
    description:
      'Write a text or markdown file for the user and give them a download link. Use it for notes, lists, drafts or summaries.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'File name, for example notes.md' },
        content: { type: 'STRING', description: 'The full file content.' },
      },
      required: ['name', 'content'],
    },
  },
];

// ---------------------------------------------------------------------------
// Tool implementations
// ---------------------------------------------------------------------------

function htmlToText(html: string): { title: string; text: string } {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return { title, text };
}

async function fetchWebPage(args: { url?: string }): Promise<ToolResult> {
  const url = String(args.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) {
    return { result: { error: 'The URL must start with http:// or https://' }, summary: 'bad URL' };
  }

  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(10_000),
    headers: { 'User-Agent': 'SanaAssistant/1.0' },
  });

  if (!response.ok) {
    return {
      result: { error: `The page answered with status ${response.status}` },
      summary: `${response.status} from ${new URL(url).hostname}`,
    };
  }

  const html = await response.text();
  const { title, text } = htmlToText(html);
  const trimmed = text.slice(0, 6000);

  return {
    result: {
      url,
      title: title || url,
      text: trimmed,
      note: text.length > trimmed.length ? 'Text was cut at 6000 characters.' : undefined,
    },
    summary: `${title || url} (${trimmed.length} chars)`,
  };
}

async function saveMemory(args: { fact?: string }, ctx: ToolContext): Promise<ToolResult> {
  const fact = String(args.fact ?? '').trim();
  if (!fact) return { result: { error: 'Empty fact' }, summary: 'nothing to save' };
  const saved = await store.saveMemory(ctx.userId, ctx.threadId, fact.slice(0, 1000));
  return { result: { saved: true, id: saved.id }, summary: fact.slice(0, 120) };
}

async function searchMemory(args: { query?: string }, ctx: ToolContext): Promise<ToolResult> {
  const query = String(args.query ?? '').trim();
  const keywords = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2)
    .slice(0, 6);
  const matches = await store.searchMemories(ctx.userId, keywords, 10);
  return {
    result: { matches: matches.map((row) => row.fact) },
    summary: `${matches.length} match(es) for "${query}"`,
  };
}

async function createReminder(
  args: { text?: string; due_at?: string },
  ctx: ToolContext
): Promise<ToolResult> {
  const text = String(args.text ?? '').trim();
  if (!text) return { result: { error: 'Empty reminder' }, summary: 'nothing to add' };

  let dueAt: string | null = null;
  if (args.due_at) {
    const parsed = new Date(args.due_at);
    if (!Number.isNaN(parsed.getTime())) dueAt = parsed.toISOString();
  }

  const reminder = await store.createReminder(ctx.userId, text.slice(0, 500), dueAt);
  return {
    result: { id: reminder.id, text: reminder.text, due_at: reminder.due_at },
    summary: dueAt ? `${text} at ${dueAt}` : text,
  };
}

async function listReminders(_args: unknown, ctx: ToolContext): Promise<ToolResult> {
  const reminders = await store.listReminders(ctx.userId);
  return {
    result: {
      reminders: reminders.map((row) => ({ text: row.text, due_at: row.due_at })),
    },
    summary: `${reminders.length} open reminder(s)`,
  };
}

async function writeFile(
  args: { name?: string; content?: string },
  ctx: ToolContext
): Promise<ToolResult> {
  const rawName = String(args.name ?? 'note.txt').trim();
  const name = rawName.replace(/[^\w.\- ]+/g, '_').slice(0, 80) || 'note.txt';
  const content = String(args.content ?? '').slice(0, 50_000);
  const file = await store.createFile(ctx.userId, name, content);
  return {
    result: { file_id: file.id, name: file.name, download_url: `/api/files?id=${file.id}` },
    summary: `${name} (${content.length} chars)`,
  };
}

/** Runs one tool call the model asked for. */
export async function runTool(
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolResult> {
  switch (name) {
    case 'fetch_web_page':
      return fetchWebPage(args as { url?: string });
    case 'save_memory':
      return saveMemory(args as { fact?: string }, ctx);
    case 'search_memory':
      return searchMemory(args as { query?: string }, ctx);
    case 'create_reminder':
      return createReminder(args as { text?: string; due_at?: string }, ctx);
    case 'list_reminders':
      return listReminders(args, ctx);
    case 'write_file':
      return writeFile(args as { name?: string; content?: string }, ctx);
    default:
      return { result: { error: `Unknown tool: ${name}` }, summary: 'unknown tool' };
  }
}
