import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleMessages } from '../agent/http.js';

// Vercel turns this file into the serverless function /api/messages
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await handleMessages(req as any, res as any);
}
