import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleThreads } from '../agent/http.js';

// Vercel turns this file into the serverless function /api/threads
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await handleThreads(req as any, res as any);
}
