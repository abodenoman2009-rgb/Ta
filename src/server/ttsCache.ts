import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface CachedAudioEntry {
  buffer: Buffer;
  mimeType: string;
  provider: string;
  voiceName: string;
  etag: string;
  createdAt: number;
}

const MAX_MEMORY_ITEMS = 400;
const DISK_CACHE_DIR = path.resolve(process.cwd(), '.cache', 'tts');

const memoryCache = new Map<string, CachedAudioEntry>();
const inFlightRequests = new Map<string, Promise<CachedAudioEntry | null>>();

export function normalizeTtsText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

export function buildTtsCacheKey(input: {
  text: string;
  voiceName: string;
  slow?: boolean;
}): string {
  const normalized = normalizeTtsText(input.text);
  const raw = `v2|${input.voiceName}|${input.slow ? 'slow' : 'normal'}|${normalized}`;
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
}

export function wrapPcm16ToWav(pcmBuffer: Uint8Array, sampleRate = 24000, channels = 1): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.byteLength, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.byteLength, 40);
  return Buffer.concat([header, Buffer.from(pcmBuffer)]);
}

function setMemoryCache(key: string, entry: CachedAudioEntry) {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  } else if (memoryCache.size >= MAX_MEMORY_ITEMS) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey) memoryCache.delete(oldestKey);
  }
  memoryCache.set(key, entry);
}

async function readDiskCache(key: string): Promise<CachedAudioEntry | null> {
  try {
    const metaPath = path.join(DISK_CACHE_DIR, `${key}.json`);
    const metaRaw = await fs.readFile(metaPath, 'utf8');
    const meta = JSON.parse(metaRaw) as {
      mimeType: string;
      provider: string;
      voiceName: string;
      etag: string;
      ext: string;
      createdAt: number;
    };
    const audioPath = path.join(DISK_CACHE_DIR, `${key}.${meta.ext}`);
    const buffer = await fs.readFile(audioPath);
    if (buffer.byteLength < 64) return null;
    return {
      buffer,
      mimeType: meta.mimeType,
      provider: meta.provider,
      voiceName: meta.voiceName,
      etag: meta.etag,
      createdAt: meta.createdAt || Date.now(),
    };
  } catch {
    return null;
  }
}

async function writeDiskCache(key: string, entry: CachedAudioEntry): Promise<void> {
  try {
    await fs.mkdir(DISK_CACHE_DIR, { recursive: true });
    const ext = entry.mimeType.includes('mpeg') ? 'mp3' : entry.mimeType.includes('ogg') ? 'ogg' : 'wav';
    await fs.writeFile(path.join(DISK_CACHE_DIR, `${key}.${ext}`), entry.buffer);
    await fs.writeFile(
      path.join(DISK_CACHE_DIR, `${key}.json`),
      JSON.stringify({
        mimeType: entry.mimeType,
        provider: entry.provider,
        voiceName: entry.voiceName,
        etag: entry.etag,
        ext,
        createdAt: entry.createdAt,
      })
    );
  } catch {
    // Non-fatal disk cache failure
  }
}

export async function getOrSynthesizeTtsAudio(
  keyInput: { text: string; voiceName: string; slow?: boolean },
  synthesizer: () => Promise<{ buffer: Buffer; mimeType: string; provider: string; voiceName: string } | null>
): Promise<CachedAudioEntry | null> {
  const key = buildTtsCacheKey(keyInput);

  const memHit = memoryCache.get(key);
  if (memHit) {
    // Refresh LRU position
    setMemoryCache(key, memHit);
    return memHit;
  }

  const diskHit = await readDiskCache(key);
  if (diskHit) {
    setMemoryCache(key, diskHit);
    return diskHit;
  }

  const existingFlight = inFlightRequests.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const flight = (async () => {
    try {
      const synthesized = await synthesizer();
      if (!synthesized || synthesized.buffer.byteLength < 64) {
        return null;
      }
      const etag = `"${crypto.createHash('sha1').update(synthesized.buffer).digest('hex').slice(0, 16)}"`;
      const entry: CachedAudioEntry = {
        ...synthesized,
        etag,
        createdAt: Date.now(),
      };
      setMemoryCache(key, entry);
      void writeDiskCache(key, entry);
      return entry;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, flight);
  return flight;
}

export function getTtsCacheStats() {
  return {
    memoryEntries: memoryCache.size,
    inFlight: inFlightRequests.size,
  };
}
