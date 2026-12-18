import { callGemini, textOf, type Content, type Part } from './gemini.js';
import { buildSystemPrompt, keywordsFrom } from './prompt.js';
import { runTool, toolDeclarations, type ToolContext } from './tools.js';
import * as store from './store.js';

// How many model turns one reply may take. Each turn can call tools;
// the loop stops when the model answers with text instead of a tool call.
const MAX_STEPS = 6;
const HISTORY_LIMIT = 30;

export type ToolTraceItem = {
  name: string;
  input: Record<string, unknown>;
  output: string;
};

export type TurnResult = {
  reply: string;
  trace: ToolTraceItem[];
};

/**
 * The whole agent loop for one user message:
 *
 *   1. save the user message
 *   2. build context (history + saved facts + reminders)
 *   3. ask the model
 *   4. if it asked for tools, run them, feed the results back, ask again
 *   5. when it answers with text, save that and return it
 */
export async function runTurn(input: {
  user: { id: string; name: string };
  threadId: string;
  text: string;
  language: 'ar' | 'en';
}): Promise<TurnResult> {
  const ctx: ToolContext = { userId: input.user.id, threadId: input.threadId };

  const thread = await store.getThread(input.user.id, input.threadId);
  if (!thread) throw new Error('Thread not found');

  await store.addMessage({
    threadId: input.threadId,
    userId: input.user.id,
    role: 'user',
    content: input.text,
  });

  // Name the conversation after its first message.
  if (thread.title === 'New chat') {
    const title = input.text.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (title) await store.renameThread(input.user.id, input.threadId, title);
  }

  const history = await store.listMessages(input.user.id, input.threadId);
  const chatHistory = history.filter(
    (row) => (row.role === 'user' || row.role === 'assistant') && row.content.trim() !== ''
  );

  const contents: Content[] = [];
  for (const row of chatHistory.slice(-HISTORY_LIMIT)) {
    const role = row.role === 'user' ? 'user' : 'model';
    const last = contents[contents.length - 1];

    // Gemini expects the turns to alternate, so two user messages in a row
    // (for example after a failed request) are joined into one turn.
    if (last && last.role === role) {
      last.parts.push({ text: row.content });
    } else {
      contents.push({ role, parts: [{ text: row.content }] });
    }
  }

  // Retrieval: recent facts plus facts that match this message.
  const recent = await store.recentMemories(input.user.id, 25);
  const matched = await store.searchMemories(input.user.id, keywordsFrom(input.text), 10);
  const seen = new Set<number>();
  const memories = [...matched, ...recent].filter((row) => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });

  const reminders = await store.listReminders(input.user.id);
  const systemText = buildSystemPrompt({
    userName: input.user.name,
    memories,
    reminders,
    language: input.language,
  });

  const trace: ToolTraceItem[] = [];
  let reply = '';

  for (let step = 0; step < MAX_STEPS; step++) {
    const parts: Part[] = await callGemini({
      systemText,
      contents,
      tools: toolDeclarations,
    });

    const calls = parts.filter((part) => part.functionCall);

    if (calls.length === 0) {
      reply = textOf(parts);
      break;
    }

    // Keep the model turn exactly as it came back (it can carry a signature
    // that must be echoed), then answer each call with its result.
    contents.push({ role: 'model', parts });

    const responses: Part[] = [];
    for (const call of calls) {
      const fn = call.functionCall!;
      const args = (fn.args ?? {}) as Record<string, unknown>;

      let outcome;
      try {
        outcome = await runTool(fn.name, args, ctx);
      } catch (error) {
        outcome = {
          result: { error: error instanceof Error ? error.message : 'Tool failed' },
          summary: 'tool failed',
        };
      }

      trace.push({ name: fn.name, input: args, output: outcome.summary });
      await store.addMessage({
        threadId: input.threadId,
        userId: input.user.id,
        role: 'tool',
        toolName: fn.name,
        toolInput: args,
        toolOutput: JSON.stringify(outcome.result).slice(0, 4000),
      });

      responses.push({ functionResponse: { name: fn.name, response: outcome.result } });
    }

    contents.push({ role: 'user', parts: responses });
  }

  if (!reply) {
    reply =
      input.language === 'ar'
        ? 'مش عارفة أكمّل الرد دلوقتي. جرّب تبعتها تاني.'
        : 'I could not finish that answer. Please try again.';
  }

  await store.addMessage({
    threadId: input.threadId,
    userId: input.user.id,
    role: 'assistant',
    content: reply,
  });

  return { reply, trace };
}
