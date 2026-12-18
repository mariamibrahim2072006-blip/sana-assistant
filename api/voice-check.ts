import type { VercelRequest, VercelResponse } from '@vercel/node';
import { speak, speakable } from '../agent/tts.js';
import { callGemini } from '../agent/gemini.js';

// A gated diagnostic for the voice step: it runs the same text-to-speech the
// bot uses and reports which engine answered, how big the voice note is, and
// (with ?transcribe=1) what a listener hears in it. With ?audio=1 it returns
// the OGG/Opus file itself.
// It is closed unless the caller knows TELEGRAM_WEBHOOK_SECRET.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || req.headers['x-telegram-bot-api-secret-token'] !== secret) {
    res.status(404).json({ ok: false });
    return;
  }

  // ?order=le tests the other byte order for the TTS audio.
  if (req.query.order === 'le' || req.query.order === 'be') process.env.GEMINI_TTS_BYTE_ORDER = String(req.query.order);

  const text = String(req.query.text ?? 'أهلا يا قمر، أنا سند. جربت أتكلم وأنا معاكي.').slice(0, 400);
  const language = /[\u0600-\u06ff]/.test(text) ? 'ar' : 'en';
  const started = Date.now();

  try {
    const note = await speak(speakable(text), language);
    const tookMs = Date.now() - started;

    if (req.query.audio) {
      res.setHeader('Content-Type', 'audio/ogg');
      res.setHeader('X-Sana-Engine', note.engine);
      res.status(200).send(note.audio as unknown as string);
      return;
    }

    const report: Record<string, unknown> = {
      ok: true,
      engine: note.engine,
      bytes: note.audio.length,
      ms: tookMs,
      head: note.audio.subarray(0, 4).toString('ascii'),
      text,
    };

    if (req.query.transcribe) {
      const heard = await callGemini({
        systemText: 'You transcribe audio exactly. Write only what is said.',
        contents: [
          {
            role: 'user',
            parts: [
              { text: 'Transcribe this voice note.' },
              { inlineData: { mimeType: 'audio/ogg', data: note.audio.toString('base64') } },
            ],
          },
        ],
        tools: [],
      });
      report.heard = heard.map((part) => part.text ?? '').join(' ').trim();
      report.totalMs = Date.now() - started;
    }

    res.status(200).json(report);
  } catch (error) {
    res.status(200).json({
      ok: false,
      ms: Date.now() - started,
      error: error instanceof Error ? error.message : 'voice failed',
    });
  }
}
