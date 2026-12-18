import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleAuth } from '../agent/http.js';

// Vercel turns this file into the serverless function /api/auth
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await handleAuth(req as any, res as any);
}
