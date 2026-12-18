// The Telegram side of Sana.
//
// One webhook, one allowed person. A message comes in as text or as a voice
// note; either way it goes through the same agent loop the web app uses, so
// the memory, the six tools and the persona are the same. The answer goes
// back as text and, when the voice step works, as a voice note too.

import { runTurn } from './agent.js';
import { callGemini } from './gemini.js';
import { ensureSchema } from '../db/client.js';
import * as store from './store.js';
import { speak, speakable } from './tts.js';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '';
const API_BASE = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
const API = `${API_BASE}/bot${TOKEN}`;

type TelegramUser = { id: number; first_name?: string; username?: string };
type TelegramFile = { file_id: string; duration?: number; mime_type?: string; file_size?: number };
type TelegramMessage = {
  message_id: number;
  from?: TelegramUser;
  chat: { id: number };
  date: number;
  text?: string;
  caption?: string;
  voice?: TelegramFile;
  audio?: TelegramFile;
  video_note?: TelegramFile;
  document?: TelegramFile;
};
type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
  edited_message?: TelegramMessage;
};

export type TelegramOutcome = { handled: boolean; reason?: string };

function allowedIds(): string[] {
  return (process.env.TELEGRAM_ALLOWED_USER_IDS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

async function telegram(method: string, body: Record<string, unknown>) {
  const response = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    description?: string;
    result?: { message_id?: number };
  };
  if (!response.ok || !data.ok) {
    throw new Error(`Telegram ${method} failed: ${response.status} ${data.description ?? ''}`.trim());
  }
  return data.result;
}

async function sendText(chatId: number, text: string, replyTo?: number) {
  // Telegram caps a message at 4096 characters.
  for (const chunk of splitMessage(text, 4000)) {
    await telegram('sendMessage', {
      chat_id: chatId,
      text: chunk,
      ...(replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
    });
    replyTo = undefined;
  }
}

async function sendVoice(chatId: number, audio: Buffer, durationSeconds: number, replyTo?: number) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('duration', String(Math.max(1, Math.round(durationSeconds))));
  if (replyTo) form.append('reply_parameters', JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }));
  form.append('voice', new Blob([new Uint8Array(audio)], { type: 'audio/ogg' }), 'sana.ogg');

  const response = await fetch(`${API}/sendVoice`, { method: 'POST', body: form, signal: AbortSignal.timeout(30_000) });
  const data = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!response.ok || !data.ok) throw new Error(`Telegram sendVoice failed: ${response.status} ${data.description ?? ''}`);
}

function splitMessage(text: string, size: number): string[] {
  const clean = text.trim();
  if (clean.length <= size) return [clean];
  const parts: string[] = [];
  let rest = clean;
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size);
    if (cut < size * 0.5) cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.5) cut = size;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/** Downloads a voice note (or audio file) into memory. */
async function downloadFile(file: TelegramFile): Promise<{ bytes: Buffer; mimeType: string }> {
  const info = (await telegram('getFile', { file_id: file.file_id })) as { file_path?: string };
  if (!info?.file_path) throw new Error('Telegram did not return a file path.');
  const response = await fetch(`${API_BASE}/file/bot${TOKEN}/${info.file_path}`, {
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Downloading the voice note failed: ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const path = info.file_path.toLowerCase();
  const mimeType = file.mime_type ?? (path.endsWith('.oga') || path.endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg');
  return { bytes, mimeType };
}

/** Transcribes a voice note with Gemini, which takes the audio inline. */
export async function transcribe(bytes: Buffer, mimeType: string): Promise<string> {
  if (bytes.length > 18 * 1024 * 1024) throw new Error('That voice note is too long to listen to.');

  const parts = await callGemini({
    systemText:
      'You transcribe voice notes exactly. Write only what was said, in the same language and dialect, with normal punctuation. Never add commentary.',
    contents: [
      {
        role: 'user',
        parts: [
          { text: 'Transcribe this voice note.' },
          { inlineData: { mimeType, data: bytes.toString('base64') } },
        ],
      },
    ],
    tools: [],
  });

  const text = parts
    .map((part) => part.text ?? '')
    .join(' ')
    .trim();
  if (!text) throw new Error('I could not hear anything in that voice note.');
  return text;
}

function languageOf(text: string): 'ar' | 'en' {
  return /[\u0600-\u06ff]/.test(text) ? 'ar' : 'en';
}

function withEndearment(text: string, language: 'ar' | 'en'): string {
  if (language === 'ar' && !/يا قمر|يا مريومة/.test(text)) return text;
  return text;
}

/**
 * Handles one webhook update. Returns quickly for anything that is not a
 * message for us, so Telegram does not keep retrying.
 */
export async function handleTelegramUpdate(update: TelegramUpdate): Promise<TelegramOutcome> {
  if (!TOKEN) return { handled: false, reason: 'TELEGRAM_BOT_TOKEN is missing.' };

  const message = update.message ?? update.edited_message;
  if (!message || !message.from) return { handled: false, reason: 'not a message' };

  const chatId = message.chat.id;
  const fromId = String(message.from.id);
  const allowed = allowedIds();

  if (!allowed.includes(fromId)) {
    console.warn('[sana] telegram message from a user that is not allowed:', fromId);
    // Only a private /start gets an answer, so the bot is not a megaphone for
    // strangers, and its owner can see it is alive before the allow list is set.
    if (message.chat.id === message.from.id && (message.text ?? '').trim().startsWith('/start')) {
      await sendText(chatId, 'البوت ده خاص، مش متاح للاستخدام العام.').catch(() => undefined);
    }
    return { handled: false, reason: `user ${fromId} is not on the allow list` };
  }

  await ensureSchema();

  // Telegram retries an update when a reply takes too long. One update is
  // handled once.
  const fresh = await store.claimTelegramUpdate(update.update_id);
  if (!fresh) return { handled: false, reason: 'duplicate update' };

  const link = await store.linkTelegramChat(fromId, message.chat.id);
  const user = await store.getUserById(link.user_id);
  if (!user) return { handled: false, reason: 'no user for this chat' };

  const command = (message.text ?? '').trim().toLowerCase();
  if (command === '/start' || command === '/help') {
    await sendText(
      chatId,
      'أهلا يا قمر 🌙\nأنا سند، مساعدك الشخصي. اكتبيلي أو ابعتيني فويس وأنا أرد عليك بالصوت كمان.\n/new لو عايزة نبدأ محادثة جديدة.',
      message.message_id
    );
    return { handled: true };
  }
  if (command === '/new' || command === '/reset') {
    await store.newTelegramThread(fromId);
    await sendText(chatId, 'تمام يا قمر، بدأنا صفحة جديدة. احكيلي.', message.message_id);
    return { handled: true };
  }

  const voice = message.voice ?? message.audio ?? message.video_note;
  let text = (message.text ?? message.caption ?? '').trim();
  let fromVoice = false;

  if (!text && voice) {
    try {
      await telegram('sendChatAction', { chat_id: chatId, action: 'typing' });
      const file = await downloadFile(voice);
      text = await transcribe(file.bytes, file.mimeType);
      fromVoice = true;
    } catch (error) {
      console.error('[sana] transcription failed:', error);
      await sendText(
        chatId,
        'معلش يا قمر مش سمعت الفويس كويس. ابعتيها تاني أو اكتبيلي وأنا معاكي.',
        message.message_id
      );
      return { handled: true };
    }
  }

  if (!text) {
    await sendText(chatId, 'ابعتيني رسالة أو فويس يا قمر وأنا هرد عليك.', message.message_id);
    return { handled: true };
  }

  const language = languageOf(text);
  const threadId = await store.telegramThread(fromId);

  await telegram('sendChatAction', { chat_id: chatId, action: fromVoice ? 'typing' : 'typing' }).catch(() => undefined);

  let reply = '';
  try {
    const result = await runTurn({
      user: { id: user.id, name: user.name || 'Mariam' },
      threadId,
      text,
      language,
    });
    reply = withEndearment(result.reply, language);
  } catch (error) {
    console.error('[sana] agent turn failed:', error);
    await sendText(
      chatId,
      language === 'ar'
        ? 'حصلت مشكلة عندي دلوقتي يا قمر. جرّبي تبعتيها تاني بعد لحظة.'
        : 'Something went wrong on my side just now. Please try again in a moment.',
      message.message_id
    );
    return { handled: true };
  }

  await sendText(chatId, reply, message.message_id);

  // The voice note: short, spoken, no markdown. A failure here must not cost
  // her the answer, so it is caught and reported only in the logs.
  const spoken = speakable(reply);
  if (spoken) {
    try {
      await telegram('sendChatAction', { chat_id: chatId, action: 'record_voice' }).catch(() => undefined);
      const note = await speak(spoken, language);
      const seconds = Math.max(1, Math.round((note.audio.length / 16000) * 0.9));
      await sendVoice(chatId, note.audio, seconds, message.message_id);
      console.log(`[sana] voice reply sent with ${note.engine}`);
    } catch (error) {
      console.error('[sana] voice reply failed:', error instanceof Error ? error.message : error);
    }
  }

  return { handled: true };
}

/** Sets the webhook so Telegram knows where to post. Used once after deploy. */
export async function setWebhook(url: string, secret: string) {
  const result = await telegram('setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ['message', 'edited_message'],
    drop_pending_updates: true,
  });
  return result;
}

export async function botInfo() {
  return (await telegram('getMe', {})) as { id?: number; username?: string; first_name?: string };
}
