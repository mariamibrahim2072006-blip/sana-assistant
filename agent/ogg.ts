// Turns raw PCM audio into an OGG/Opus file, which is the format Telegram
// shows as a real voice message (waveform and all).
//
// Two pieces:
//  - Opus encoding, with the pure-JS encoder in opusscript. It ships two
//    builds: a WebAssembly one (fast, but it reads a .wasm file next to itself
//    at runtime, so the file has to be bundled with the function) and a
//    JavaScript one (slower, nothing to load). The wasm build is tried first
//    and the JavaScript build is the fallback, so a missing file costs speed,
//    never the reply.
//  - The OGG container: a BOS page with OpusHead, a page with OpusTags, then
//    one page per audio packet. The CRC is the OGG one (poly 0x04C11DB7,
//    not reflected, no final xor).

import OpusScript from 'opusscript';

const SAMPLE_RATE = 24000;
const FRAME_SAMPLES = 480; // 20 ms at 24 kHz
const GRANULE_PER_FRAME = 960; // OGG counts samples at 48 kHz
const PRE_SKIP = 312;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let bit = 0; bit < 8; bit++) {
      r = (r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1) >>> 0;
    }
    table[i] = r >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0;
  for (const byte of buffer) {
    crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ byte) & 0xff]) >>> 0;
  }
  return crc >>> 0;
}

function page(input: {
  headerType: number;
  granule: number;
  serial: number;
  sequence: number;
  packets: Buffer[];
}): Buffer {
  const lacing: number[] = [];
  for (const packet of input.packets) {
    let remaining = packet.length;
    while (remaining >= 255) {
      lacing.push(255);
      remaining -= 255;
    }
    lacing.push(remaining);
  }

  const header = Buffer.alloc(27);
  header.write('OggS', 0, 'ascii');
  header.writeUInt8(0, 4); // stream structure version
  header.writeUInt8(input.headerType, 5);
  header.writeBigUInt64LE(BigInt(input.granule), 6);
  header.writeUInt32LE(input.serial >>> 0, 14);
  header.writeUInt32LE(input.sequence >>> 0, 18);
  header.writeUInt32LE(0, 22); // CRC placeholder
  header.writeUInt8(lacing.length, 26);

  const body = Buffer.concat([header, Buffer.from(lacing), ...input.packets]);
  const checksum = crc32(body);
  body.writeUInt32LE(checksum, 22);
  return body;
}

function opusHead(channels: number): Buffer {
  const head = Buffer.alloc(19);
  head.write('OpusHead', 0, 'ascii');
  head.writeUInt8(1, 8); // version
  head.writeUInt8(channels, 9);
  head.writeUInt16LE(PRE_SKIP, 10);
  head.writeUInt32LE(SAMPLE_RATE, 12);
  head.writeInt16LE(0, 16); // output gain
  head.writeUInt8(0, 18); // channel mapping family
  return head;
}

function opusTags(): Buffer {
  const vendor = Buffer.from('sana', 'utf8');
  const tags = Buffer.alloc(8 + 4 + vendor.length + 4);
  tags.write('OpusTags', 0, 'ascii');
  tags.writeUInt32LE(vendor.length, 8);
  vendor.copy(tags, 12);
  tags.writeUInt32LE(0, 12 + vendor.length); // no user comments
  return tags;
}

/** Linear resample to 24 kHz mono when the source rate is something else. */
export function resampleTo24k(pcm: Buffer, fromRate: number): Buffer {
  if (fromRate === SAMPLE_RATE) return pcm;
  const input = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
  const ratio = fromRate / SAMPLE_RATE;
  const outLength = Math.floor(input.length / ratio);
  const out = Buffer.alloc(outLength * 2);
  for (let i = 0; i < outLength; i++) {
    const position = i * ratio;
    const left = Math.floor(position);
    const right = Math.min(left + 1, input.length - 1);
    const weight = position - left;
    const value = Math.round(input[left] * (1 - weight) + input[right] * weight);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, value)), i * 2);
  }
  return out;
}

function encodePages(pcm: Buffer, useWasm: boolean): Buffer {
  const encoder = new OpusScript(SAMPLE_RATE, 1, OpusScript.Application.AUDIO, { wasm: useWasm });
  const serial = (Math.random() * 0xffffffff) >>> 0;
  const pages: Buffer[] = [];
  let sequence = 0;

  pages.push(page({ headerType: 0x02, granule: 0, serial, sequence: sequence++, packets: [opusHead(1)] }));
  pages.push(page({ headerType: 0x00, granule: 0, serial, sequence: sequence++, packets: [opusTags()] }));

  try {
    encoder.setBitrate(32000);
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, Math.floor(pcm.length / 2));
    let granule = 0;

    for (let offset = 0; offset < samples.length; offset += FRAME_SAMPLES) {
      const frame = new Uint16Array(FRAME_SAMPLES);
      for (let i = 0; i < FRAME_SAMPLES; i++) {
        frame[i] = (samples[offset + i] ?? 0) & 0xffff;
      }
      const packet = encoder.encode(frame as unknown as Buffer, FRAME_SAMPLES);
      granule += GRANULE_PER_FRAME;
      const last = offset + FRAME_SAMPLES >= samples.length;
      pages.push(
        page({
          headerType: last ? 0x04 : 0x00,
          granule,
          serial,
          sequence: sequence++,
          packets: [packet],
        })
      );
    }
  } finally {
    encoder.delete();
  }

  return Buffer.concat(pages);
}

/**
 * Encodes 16-bit little-endian mono PCM at 24 kHz into OGG/Opus bytes that
 * Telegram accepts as a voice message.
 */
export function pcmToOggOpus(pcm: Buffer): Buffer {
  if (!pcm.length) throw new Error('No audio to encode.');
  try {
    return encodePages(pcm, true);
  } catch (error) {
    console.warn('[sana] wasm opus encoder unavailable, using the JavaScript one:', error instanceof Error ? error.message : error);
    return encodePages(pcm, false);
  }
}

/** Reads the sample rate out of a Gemini audio mime type, defaulting to 24 kHz. */
export function rateFromMimeType(mimeType: string | undefined): number {
  const match = /rate=(\d+)/.exec(mimeType ?? '');
  return match ? Number(match[1]) : SAMPLE_RATE;
}
