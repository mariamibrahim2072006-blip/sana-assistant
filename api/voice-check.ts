import type { VercelRequest, VercelResponse } from '@vercel/node';
import { speak, speakable } from '../agent/tts.js';

// A gated diagnostic for the voice step: it runs the same text-to-speech the
// bot uses and reports which engine answered and how big the voice note is.
// With ?audio=1 it returns the OGG/Opus file itself, so the voice can be
// listened to or transcribed to check it says the right words.
// It is closed unless the caller knows TELEGRAM_WEBHOOK_SECRET.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || req.headers['x-telegram-bot-api-secret-token'] !== secret) {
    res.status(404).json({ ok: false });
    return;
  }

  const text = String(req.query.text ?? 'أهلا يا قمر، أنا سند. جربت أتكلم وأنا معاكي.').slice(0, 400);
  const language = /[\u0600-\u06ff]/.test(text) ? 'ar' : 'en';
  const started = Date.now();

  try {
    const note = await speak(speakable(text), language);
    if (req.query.audio) {
      res.setHeader('Content-Type', 'audio/ogg');
      res.setHeader('X-Sana-Engine', note.engine);
      res.status(200).send(note.audio as unknown as string);
      return;
    }
    res.status(200).json({
      ok: true,
      engine: note.engine,
      bytes: note.audio.length,
      ms: Date.now() - started,
      head: note.audio.subarray(0, 4).toString('ascii'),
      text,
    });
  } catch (error) {
    res.status(200).json({
      ok: false,
      ms: Date.now() - started,
      error: error instanceof Error ? error.message : 'voice failed',
    });
  }
}
