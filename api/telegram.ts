import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleTelegramUpdate } from '../agent/telegram.js';

// Vercel turns this file into the serverless function /api/telegram.
// Telegram posts every message here; the token stays in the environment.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(200).json({ ok: true, service: 'sana telegram webhook' });
    return;
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const provided = req.headers['x-telegram-bot-api-secret-token'];
  if (secret && provided !== secret) {
    res.status(401).json({ ok: false });
    return;
  }

  try {
    const outcome = await handleTelegramUpdate(req.body as never);
    res.status(200).json({ ok: true, ...outcome });
  } catch (error) {
    // Always answer Telegram with 200: a non-200 makes it retry the same
    // message, and the work has already been attempted.
    console.error('[sana] telegram webhook failed:', error);
    res.status(200).json({ ok: false });
  }
}
