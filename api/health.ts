import type { VercelRequest, VercelResponse } from '@vercel/node';
import { pcmToOggOpus } from '../agent/ogg.js';
import { MODEL } from '../agent/gemini.js';

// A small health check for the deployment: it says whether the function can
// reach its configuration, whether the bot token is one Telegram accepts, and
// whether the voice encoder works here. It never returns a secret, only
// whether a value is set, and it sends nothing.
export default async function handler(_req: VercelRequest, res: VercelResponse) {
  const started = Date.now();
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  const checks: Record<string, unknown> = {
    model: MODEL,
    database: Boolean(process.env.DATABASE_URL),
    geminiKey: Boolean(process.env.GEMINI_API_KEY),
    telegramToken: Boolean(token),
    allowedTelegramUsers: (process.env.TELEGRAM_ALLOWED_USER_IDS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean).length,
    webhookSecret: Boolean(process.env.TELEGRAM_WEBHOOK_SECRET),
  };

  // getMe is the cheapest way to prove the token in the environment is a live
  // one: it reads the bot's own identity and sends nothing to anybody.
  if (token) {
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
        signal: AbortSignal.timeout(8000),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        description?: string;
        result?: { username?: string; id?: number };
      };
      checks.telegram = data.ok
        ? { ok: true, username: data.result?.username, id: data.result?.id }
        : { ok: false, status: response.status, description: data.description };
    } catch (error) {
      checks.telegram = { ok: false, error: error instanceof Error ? error.message : 'failed' };
    }
  }

  try {
    const pcm = Buffer.alloc(24000 * 2); // half a second of silence
    const ogg = pcmToOggOpus(pcm);
    checks.voiceEncoder = { ok: ogg.subarray(0, 4).toString('ascii') === 'OggS', bytes: ogg.length };
  } catch (error) {
    checks.voiceEncoder = { ok: false, error: error instanceof Error ? error.message : 'failed' };
  }

  res.status(200).json({ ok: true, ms: Date.now() - started, checks });
}
