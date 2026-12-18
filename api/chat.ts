import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleChat } from '../agent/http.js';

// Vercel turns this file into the serverless function /api/chat
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await handleChat(req as any, res as any);
}
