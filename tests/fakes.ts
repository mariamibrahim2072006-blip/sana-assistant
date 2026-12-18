import http from 'node:http';

// A fake Gemini API: it answers transcription requests with text, TTS
// requests with 1 second of a 440 Hz tone as raw PCM, and normal turns with a
// short reply. Every request is logged so the test can assert on it.
export const geminiCalls: { path: string; body: any }[] = [];

function pcmTone(seconds = 1, rate = 24000, freq = 440): Buffer {
  const samples = rate * seconds;
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * freq * i) / rate)), i * 2);
  }
  return pcm;
}

export function startGemini(port = 9001) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      geminiCalls.push({ path: req.url ?? '', body });

      const wantsAudio = Boolean(body?.generationConfig?.responseModalities?.includes('AUDIO'));
      const hasAudioIn = Boolean(body?.contents?.[0]?.parts?.some((p: any) => p.inlineData));

      if (hasAudioIn) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'ازيك يا سند عامل ايه النهاردة' }] } }] }));
        return;
      }

      if (wantsAudio) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/L16;codec=pcm;rate=24000',
                        data: pcmTone().toString('base64'),
                      },
                    },
                  ],
                },
              },
            ],
          })
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'أهلا يا قمر، أنا سند.' }] } }] }));
    });
  });
  return new Promise<http.Server>((resolve) => server.listen(port, () => resolve(server)));
}

// A fake Telegram Bot API. It records every call and hands back file bytes.
export const telegramCalls: { method: string; body: any; isMultipart: boolean; bytes?: number }[] = [];
export const voiceUploads: Buffer[] = [];

export function startTelegram(port = 9002) {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const url = req.url ?? '';
      const raw = Buffer.concat(chunks);
      const method = url.split('/').pop() ?? '';
      const isMultipart = (req.headers['content-type'] ?? '').includes('multipart/form-data');

      if (url.startsWith('/file/')) {
        // The "voice note" Telegram stores: any bytes work here.
        res.writeHead(200, { 'Content-Type': 'audio/ogg' });
        res.end(Buffer.from('OggS-fake-voice-note'));
        return;
      }

      let body: any = raw.toString('utf8');
      if (!isMultipart) {
        try {
          body = JSON.parse(raw.toString('utf8'));
        } catch {
          body = raw.toString('utf8');
        }
      } else {
        const match = /name="voice"[\s\S]*?\r\n\r\n([\s\S]*)\r\n--/.exec(raw.toString('latin1'));
        if (match) {
          const bytes = Buffer.from(match[1], 'latin1');
          voiceUploads.push(bytes);
        }
        body = { multipart: true, size: raw.length };
      }

      telegramCalls.push({ method, body, isMultipart, bytes: isMultipart ? raw.length : undefined });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (method === 'getFile') {
        res.end(JSON.stringify({ ok: true, result: { file_path: 'voice/file_1.oga' } }));
        return;
      }
      res.end(JSON.stringify({ ok: true, result: { message_id: 1 } }));
    });
  });
  return new Promise<http.Server>((resolve) => server.listen(port, () => resolve(server)));
}
