import type { VercelRequest, VercelResponse } from '@vercel/node';
import { pcmToOggOpus } from '../agent/ogg.js';
import { MODEL } from '../agent/gemini.js';

// A small health check for the deployment: it says whether the function can
// reach its configuration and whether the voice encoder works here. It never
// returns a secret, only whether the value is set.
export default async function handler(_req: VercelRequest, res: VercelResponse) {
  const started = Date.now();
  const checks: Record<string, unknown> = {
    model: MODEL,
    database: Boolean(process.env.DATABASE_URL),
    geminiKey: Boolean(process.env.GEMINI_API_KEY),
    telegramToken: Boolean(process.env.TELEGRAM_BOT_TOKEN),
    allowedTelegramUsers: (process.env.TELEGRAM_ALLOWED_USER_IDS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean).length,
    webhookSecret: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
  };

  try {
    const pcm = Buffer.alloc(24000 * 2); // half a second of silence
    const ogg = pcmToOggOpus(pcm);
    checks.voiceEncoder = { ok: ogg.subarray(0, 4).toString('ascii') === 'OggS', bytes: ogg.length };
  } catch (error) {
    checks.voiceEncoder = { ok: false, error: error instanceof Error ? error.message : 'failed' };
  }

  res.status(200).json({ ok: true, ms: Date.now() - started, checks });
}
