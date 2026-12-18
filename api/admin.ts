import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleAdmin } from '../agent/http.js';

// Vercel turns this file into the serverless function /api/admin
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await handleAdmin(req as any, res as any);
}
