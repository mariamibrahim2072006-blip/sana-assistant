import 'dotenv/config';
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { handleTelegramUpdate } from '../agent/telegram.js';
import {
  handleAdmin,
  handleAuth,
  handleChat,
  handleFiles,
  handleMessages,
  handleThreads,
} from '../agent/http.js';

// Local development server. It exposes exactly the same /api routes that
// Vercel creates from the files in api/, so what you test here is what runs
// in production.
const app = express();
app.use(express.json({ limit: '1mb' }));

app.all('/api/auth', (req, res) => handleAuth(req as any, res as any));
app.all('/api/threads', (req, res) => handleThreads(req as any, res as any));
app.all('/api/messages', (req, res) => handleMessages(req as any, res as any));
app.all('/api/chat', (req, res) => handleChat(req as any, res as any));
app.all('/api/files', (req, res) => handleFiles(req as any, res as any));
app.all('/api/admin', (req, res) => handleAdmin(req as any, res as any));
app.post('/api/telegram', async (req, res) => {
  const outcome = await handleTelegramUpdate(req.body as any);
  res.status(200).json({ ok: true, ...outcome });
});

// In production this server can also serve the built front end.
const dist = join(process.cwd(), 'dist');
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(join(dist, 'index.html')));
}

const port = Number(process.env.PORT ?? 3001);
app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
