// End-to-end test of the Telegram handler without Telegram, Gemini or
// Postgres: fake servers answer for the two APIs, and a small stand-in covers
// the database. The real handler file is imported after its three data
// dependencies are pointed at the stand-ins, so what is tested is the code
// that runs in production.
//
//   npm run test:telegram

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGemini, startTelegram, geminiCalls, telegramCalls, voiceUploads } from './fakes.js';
import { state } from './fake-store.js';
import { turns } from './fake-agent.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const source = fs.readFileSync(path.join(root, 'agent/telegram.ts'), 'utf8');
const patched = source
  .replace("from './agent.js'", "from '../tests/fake-agent.js'")
  .replace("from '../db/client.js'", "from '../tests/fake-store.js'")
  .replace("from './store.js'", "from '../tests/fake-store.js'");

const generated = path.join(root, 'agent/telegram.testable.ts');
fs.writeFileSync(generated, patched);

process.env.GEMINI_API_KEY = 'placeholder-key';
process.env.GEMINI_BASE_URL = 'http://127.0.0.1:9001/v1beta';
process.env.TELEGRAM_BOT_TOKEN = '123456:placeholder-token';
process.env.TELEGRAM_API_BASE = 'http://127.0.0.1:9002';
process.env.TELEGRAM_ALLOWED_USER_IDS = '555000111';

const gemini = await startGemini(9001);
const telegram = await startTelegram(9002);

const { handleTelegramUpdate } = await import('../agent/telegram.testable.js');

function update(message: Record<string, unknown>, updateId = Math.floor(Math.random() * 1e9)) {
  return {
    update_id: updateId,
    message: {
      message_id: 77,
      from: { id: 555000111, first_name: 'Mariam' },
      chat: { id: 555000111 },
      date: Math.floor(Date.now() / 1000),
      ...message,
    },
  } as never;
}

const results: string[] = [];
function check(name: string, ok: boolean, detail = '') {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

try {
  // 1. A text message in Arabic: answered with text and a voice note.
  telegramCalls.length = 0;
  const first = await handleTelegramUpdate(update({ text: 'احفظي إن مشروعي الجاي restaurant system' }));
  const sent = telegramCalls.find((call) => call.method === 'sendMessage');
  const voice = telegramCalls.find((call) => call.method === 'sendVoice');
  check('text message is handled', first.handled === true, JSON.stringify(first));
  check('the turn ran in Arabic', turns[0]?.language === 'ar', JSON.stringify(turns[0] ?? {}));
  check('a text reply was sent', Boolean(sent && String(sent.body.text).includes('يا قمر')));
  check('a voice note was sent', Boolean(voice?.isMultipart), `${voice?.bytes ?? 0} bytes`);
  check('the voice note is OGG', voiceUploads[0]?.subarray(0, 4).toString('ascii') === 'OggS');
  check('the voice came from Gemini TTS', geminiCalls.some((call) => call.body?.generationConfig?.responseModalities?.includes('AUDIO')));

  // 2. Telegram retries the same update when a reply is slow: answer once.
  const repeated = update({ text: 'مرة تانية' }, 4242);
  await handleTelegramUpdate(repeated);
  const retry = await handleTelegramUpdate(repeated);
  check('a repeated update is skipped', retry.handled === false && retry.reason === 'duplicate update', JSON.stringify(retry));

  // 3. A voice note: fetched, transcribed, answered, and answered by voice.
  telegramCalls.length = 0;
  const heard = await handleTelegramUpdate(
    update({ text: undefined, voice: { file_id: 'voice-file-1', duration: 3, mime_type: 'audio/ogg' } })
  );
  check('a voice note is handled', heard.handled === true, JSON.stringify(heard));
  check('the file was fetched from Telegram', telegramCalls.some((call) => call.method === 'getFile'));
  check('the transcript reached the agent', turns[turns.length - 1]?.text === 'ازيك يا سند عامل ايه النهاردة', turns[turns.length - 1]?.text ?? 'none');
  check('the answer came back as a voice note too', telegramCalls.some((call) => call.method === 'sendVoice'));

  // 4. Anyone else is ignored, and gets no answer.
  telegramCalls.length = 0;
  const stranger = await handleTelegramUpdate({
    update_id: 99,
    message: { message_id: 5, from: { id: 999888777 }, chat: { id: 999888777 }, date: 0, text: 'hello' },
  } as never);
  check('a stranger is refused', stranger.handled === false && /allow list/.test(stranger.reason ?? ''), JSON.stringify(stranger));
  check('a stranger gets no answer', telegramCalls.length === 0, JSON.stringify(telegramCalls.map((call) => call.method)));

  // 5. /new starts a fresh thread in the same chat.
  const before = state.link.thread_id;
  const fresh = await handleTelegramUpdate(update({ text: '/new' }));
  check('/new opens a new thread', fresh.handled === true && state.link.thread_id !== before, `${before} -> ${state.link.thread_id}`);
} finally {
  gemini.close();
  telegram.close();
  fs.rmSync(generated, { force: true });
}

console.log(results.join('\n'));
const failed = results.filter((line) => line.startsWith('FAIL')).length;
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
