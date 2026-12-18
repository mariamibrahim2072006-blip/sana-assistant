// Voice out: text in, an OGG/Opus voice note out.
//
// Two free engines, tried in order:
//  1. Gemini TTS on the same key the app already uses. It returns raw PCM,
//     which the OGG encoder turns into a voice message.
//  2. Microsoft Edge's read-aloud voice (ar-EG-ShakirNeural), the free
//     Egyptian Arabic male voice the Edge browser uses. No key needed.
// If both fail the caller sends text only, so a voice problem never loses her
// answer.

import crypto from 'node:crypto';
import WebSocket from 'ws';
import { pcmToOggOpus, rateFromMimeType, resampleTo24k } from './ogg.js';

const API_KEY = process.env.GEMINI_API_KEY;
const BASE_URL = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
// Egyptian Arabic male voices, tried in this order.
const GEMINI_TTS_MODELS = [
  process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts',
  'gemini-3-flash-preview-tts',
];
const GEMINI_VOICE = process.env.GEMINI_TTS_VOICE || 'Charon';
const EDGE_VOICE = process.env.EDGE_TTS_VOICE || 'ar-EG-ShakirNeural';

const EDGE_TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const EDGE_CHROMIUM = '130.0.2849.68';

export type VoiceNote = { audio: Buffer; engine: string };

/** Gemini TTS. Returns 24 kHz mono PCM. */
async function geminiTts(text: string, language: 'ar' | 'en'): Promise<Buffer> {
  if (!API_KEY) throw new Error('GEMINI_API_KEY is missing.');

  const style =
    language === 'ar'
      ? 'اقرأ النص التالي بصوت رجل مصري دافئ وهادئ وودود، بنبرة قريبة وحنونة، من غير مبالغة.'
      : 'Read the following text in a warm, calm, friendly male voice, close and caring, without overacting.';
  const prompt = `${style}\n\n${text}`;

  let lastError: unknown;
  for (const model of GEMINI_TTS_MODELS) {
    try {
      const response = await fetch(`${BASE_URL}/models/${model}:generateContent?key=${API_KEY}`, {
        method: 'POST',
        signal: AbortSignal.timeout(45_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: GEMINI_VOICE } } },
          },
        }),
      });

      if (!response.ok) {
        lastError = new Error(`${model} returned ${response.status}: ${(await response.text()).slice(0, 200)}`);
        continue;
      }

      const data = (await response.json()) as {
        candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[];
      };
      const part = data.candidates?.[0]?.content?.parts?.find((row) => row.inlineData?.data);
      if (!part?.inlineData?.data) {
        lastError = new Error(`${model} returned no audio.`);
        continue;
      }
      const pcm = Buffer.from(part.inlineData.data, 'base64');
      const rate = rateFromMimeType(part.inlineData.mimeType);
      // Gemini labels the audio L16, but what actually comes back is
      // little-endian 16-bit PCM: reading it the other way round turns the
      // sentence into static (checked by having the model listen to it back).
      // GEMINI_TTS_BYTE_ORDER exists only so the other order can be tried.
      const order = process.env.GEMINI_TTS_BYTE_ORDER ?? 'le';
      const swapped = order === 'be' ? swapBytes(pcm) : pcm;
      return rate === 24000 ? swapped : resampleTo24k(swapped, rate);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini TTS failed.');
}

function edgeGec(): string {
  let ticks = Math.floor(Date.now() / 1000) + 11644473600;
  ticks -= ticks % 300;
  return crypto
    .createHash('sha256')
    .update(`${ticks * 10000000}${EDGE_TRUSTED_TOKEN}`, 'ascii')
    .digest('hex')
    .toUpperCase();
}

/** Edge read-aloud voice. Returns 24 kHz mono PCM. */
async function edgeTts(text: string, language: 'ar' | 'en'): Promise<Buffer> {
  const voice = language === 'ar' ? EDGE_VOICE : 'en-US-AndrewNeural';
  const locale = language === 'ar' ? 'ar-EG' : 'en-US';
  const url =
    'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=' +
    EDGE_TRUSTED_TOKEN +
    '&Sec-MS-GEC=' +
    edgeGec() +
    '&Sec-MS-GEC-Version=1-' +
    EDGE_CHROMIUM +
    '&ConnectionId=' +
    crypto.randomUUID().replace(/-/g, '');

  const socket = new WebSocket(url, {
    headers: {
      Pragma: 'no-cache',
      'Cache-Control': 'no-cache',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });

  const chunks: Buffer[] = [];
  const pcm = await new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Edge TTS timed out.')), 20_000);
    const finish = () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    };

    socket.on('open', () => {
      const stamp = new Date().toString();
      socket.send(
        `X-Timestamp:${stamp}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                  outputFormat: 'raw-24khz-16bit-mono-pcm',
                },
              },
            },
          })
      );
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${locale}'>` +
        `<voice name='${voice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>${escapeXml(text)}</prosody></voice></speak>`;
      socket.send(
        `X-RequestId:${crypto.randomUUID().replace(/-/g, '')}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${stamp}\r\nPath:ssml\r\n\r\n${ssml}`
      );
    });

    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (!isBinary) {
        if (data.toString('utf8').includes('Path:turn.end')) {
          try {
            socket.close();
          } catch {
            // already closing
          }
          finish();
        }
        return;
      }
      const headerLength = data.readUInt16BE(0);
      const header = data.subarray(2, 2 + headerLength).toString('utf8');
      if (header.includes('Path:audio')) chunks.push(data.subarray(2 + headerLength));
    });

    socket.on('error', (error: Error) => {
      clearTimeout(timer);
      reject(new Error(`Edge TTS socket error: ${error.message}`));
    });
    socket.on('close', () => finish());
  });

  if (!pcm.length) throw new Error('Edge TTS returned no audio.');
  return pcm;
}

function swapBytes(buffer: Buffer): Buffer {
  const out = Buffer.from(buffer);
  for (let i = 0; i + 1 < out.length; i += 2) {
    const first = out[i];
    out[i] = out[i + 1];
    out[i + 1] = first;
  }
  return out;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Speaks a reply. `text` is what the voice says: short, spoken-word Arabic
 * without markdown, links or code.
 */
export async function speak(text: string, language: 'ar' | 'en'): Promise<VoiceNote> {
  const clean = text.trim();
  if (!clean) throw new Error('Nothing to say.');

  try {
    const pcm = await geminiTts(clean, language);
    return { audio: pcmToOggOpus(pcm), engine: 'gemini' };
  } catch (error) {
    console.warn('[sana] Gemini TTS failed:', error instanceof Error ? error.message : error);
  }

  const pcm = await edgeTts(clean, language);
  return { audio: pcmToOggOpus(pcm), engine: 'edge' };
}

/** Strips things that sound wrong when read aloud. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}
