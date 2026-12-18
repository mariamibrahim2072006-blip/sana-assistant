import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleFiles } from '../agent/http.js';

// Vercel turns this file into the serverless function /api/files
export default async function handler(req: VercelRequest, res: VercelResponse) {
  await handleFiles(req as any, res as any);
}
