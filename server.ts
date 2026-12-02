import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'node:zlib';
import {
  DEFAULT_AMERICAN_MALE_VOICE,
  generateTutorReply,
  generateTutorSessionSummary,
  getLastTtsDiagnostic,
  synthesizeNaturalSpeech,
  transcribeSpokenAudio,
} from './src/server/geminiTutor.ts';
import { getOrSynthesizeTtsAudio } from './src/server/ttsCache.ts';
import { evaluatePronunciationTranscript } from './src/domain/learningEngine.ts';
import { buildTimedSentence, SEED_VOCAB_WORDS } from './src/domain/curriculum.ts';
import { attachWsHub, getPublicRoomsSnapshot } from './src/server/wsHub.ts';
import type { CefrLevel } from './src/domain/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '6mb' }));

// Cache local static images aggressively so lesson photos never re-download
app.use('/src/assets/images', (_req, res, next) => {
  res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
  next();
});

// Simple sliding-window API rate limiter per IP
const rateMap = new Map<string, { count: number; resetAt: number }>();
function apiRateLimit(req: Request, res: Response, next: NextFunction) {
  // Audio streaming & prefetch use a generous bucket so preloading lessons never gets throttled
  if (req.path.startsWith('/tts/')) return next();
  const ip = req.ip || 'unknown';
  const now = Date.now();
  const entry = rateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return next();
  }
  entry.count += 1;
  if (entry.count > 120) {
    return res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
  }
  next();
}

app.use('/api', apiRateLimit);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/rooms', (_req, res) => {
  res.json(getPublicRoomsSnapshot());
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { message, level, mode, scenarioTitle, scenarioRole, history } = req.body || {};
    if (typeof message !== 'string' || message.trim().length === 0 || message.length > 1500) {
      return res.status(400).json({ error: 'Invalid message length.' });
    }
    const validLevel: CefrLevel = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(level) ? level : 'A1';
    const result = await generateTutorReply({
      message: message.trim(),
      level: validLevel,
      mode: mode === 'roleplay' ? 'roleplay' : 'free_talk',
      scenarioTitle: String(scenarioTitle || 'Free Talk').slice(0, 80),
      scenarioRole: String(scenarioRole || 'English Coach').slice(0, 60),
      history: Array.isArray(history) ? history.slice(-10) : [],
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI Tutor unavailable.';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/ai/summary', async (req, res) => {
  try {
    const { level, scenarioTitle, history } = req.body || {};
    const validLevel: CefrLevel = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(level) ? level : 'A1';
    const result = await generateTutorSessionSummary({
      level: validLevel,
      scenarioTitle: String(scenarioTitle || 'Conversation Practice').slice(0, 80),
      history: Array.isArray(history) ? history.slice(-20) : [],
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to generate summary.';
    res.status(502).json({ error: msg });
  }
});

// Binary cached audio streaming endpoint (supports Safari/Chrome ETag & gzipped WAV)
app.get('/api/tts/audio', async (req, res) => {
  const rawText = typeof req.query.text === 'string' ? req.query.text.trim() : '';
  if (!rawText || rawText.length > 500) {
    return res.status(400).json({ error: 'Invalid text parameter.' });
  }
  const slow = req.query.slow === '1' || req.query.slow === 'true';
  const voiceName = typeof req.query.voice === 'string' && req.query.voice.trim()
    ? req.query.voice.trim().slice(0, 32)
    : DEFAULT_AMERICAN_MALE_VOICE;

  try {
    const entry = await getOrSynthesizeTtsAudio({ text: rawText, voiceName, slow }, () =>
      synthesizeNaturalSpeech({ text: rawText, voiceName, slow })
    );
    if (!entry) {
      return res.status(204).end();
    }

    if (req.headers['if-none-match'] === entry.etag) {
      return res.status(304).end();
    }

    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('ETag', entry.etag);
    res.setHeader('X-TTS-Provider', entry.provider);

    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (entry.mimeType === 'audio/wav' && acceptEnc.includes('gzip')) {
      const compressed = zlib.gzipSync(entry.buffer, { level: 6 });
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      return res.send(compressed);
    }
    res.send(entry.buffer);
  } catch {
    res.status(204).end();
  }
});

// Batch warm server audio cache for upcoming lesson words/sentences
app.post('/api/tts/prefetch', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 8) : [];
  const validTexts = items
    .filter((item: unknown): item is string => typeof item === 'string' && item.trim().length > 0 && item.length <= 300)
    .map((s: string) => s.trim());

  res.json({ queued: validTexts.length });

  void (async () => {
    for (const text of validTexts) {
      await getOrSynthesizeTtsAudio({ text, voiceName: DEFAULT_AMERICAN_MALE_VOICE, slow: false }, () =>
        synthesizeNaturalSpeech({ text, voiceName: DEFAULT_AMERICAN_MALE_VOICE, slow: false })
      );
    }
  })();
});

app.post('/api/ai/tts', async (req, res) => {
  const { text, voiceName, style } = req.body || {};
  if (typeof text !== 'string' || text.trim().length === 0 || text.length > 500) {
    return res.status(400).json({ error: 'Invalid text for speech synthesis.' });
  }
  const slow = Boolean(typeof style === 'string' && style.toLowerCase().includes('slow'));
  const resolvedVoice = typeof voiceName === 'string' && voiceName.trim() ? voiceName.trim() : DEFAULT_AMERICAN_MALE_VOICE;
  try {
    const entry = await getOrSynthesizeTtsAudio({ text: text.trim(), voiceName: resolvedVoice, slow }, () =>
      synthesizeNaturalSpeech({ text: text.trim(), voiceName: resolvedVoice, slow })
    );
    if (!entry) {
      return res.json({ audioBase64: null, fallback: 'browser_tts', diagnostic: getLastTtsDiagnostic() });
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({
      audioBase64: entry.buffer.toString('base64'),
      mimeType: entry.mimeType,
      provider: entry.provider,
    });
  } catch {
    res.json({ audioBase64: null, fallback: 'browser_tts' });
  }
});

app.post('/api/speech/evaluate', async (req, res) => {
  try {
    const { targetSentence, transcript, base64Audio, mimeType } = req.body || {};
    if (typeof targetSentence !== 'string' || targetSentence.trim().length === 0) {
      return res.status(400).json({ error: 'Target sentence is required.' });
    }

    let finalTranscript = typeof transcript === 'string' ? transcript.trim() : '';
    if (!finalTranscript && typeof base64Audio === 'string' && base64Audio.length > 0) {
      finalTranscript = await transcribeSpokenAudio({
        base64Audio,
        mimeType: typeof mimeType === 'string' ? mimeType : 'audio/webm',
      });
    }

    const evaluation = evaluatePronunciationTranscript(targetSentence, finalTranscript);
    res.json({
      transcript: finalTranscript,
      ...evaluation,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Speech evaluation failed.';
    res.status(502).json({ error: msg });
  }
});

function extractYoutubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts') && parts[1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[1])) {
        return parts[1];
      }
    }
    return null;
  } catch {
    return null;
  }
}

app.post('/api/videos/import', async (req, res) => {
  try {
    const { youtubeUrl, transcriptLines, level } = req.body || {};
    const validLevel: CefrLevel = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(level) ? level : 'B1';
    let youtubeId: string | undefined;
    let title = 'Custom Shadowing Lesson';

    if (typeof youtubeUrl === 'string' && youtubeUrl.trim().length > 0) {
      const parsedId = extractYoutubeVideoId(youtubeUrl.trim());
      if (!parsedId) {
        return res.status(400).json({ error: 'Please provide a valid public YouTube URL.' });
      }
      youtubeId = parsedId;
      // Fetch official YouTube oEmbed metadata (strict allowlisted host)
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${parsedId}`)}&format=json`;
      const oembedRes = await fetch(oembedUrl);
      if (!oembedRes.ok) {
        return res.status(400).json({ error: 'YouTube video is unavailable or embedding is disabled by the creator.' });
      }
      const oembedJson = (await oembedRes.json()) as { title?: string };
      if (oembedJson.title) title = oembedJson.title.slice(0, 100);
    }

    const lines = String(transcriptLines || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 20);

    if (lines.length === 0) {
      return res.status(400).json({ error: 'Please paste at least one English sentence (optional: English | Arabic per line).' });
    }

    let cursor = 0;
    const sentences = lines.map((line, idx) => {
      const [enRaw, arRaw] = line.split('|').map((s) => s.trim());
      const english = enRaw || line;
      const arabic = arRaw || 'ترجمة مضافة من المتعلم — أضف الترجمة أو تدرب على الاستماع.';
      const duration = Math.max(3, Math.min(8, Math.ceil(english.split(/\s+/).length * 0.55)));
      const sentence = buildTimedSentence(`imp_${idx + 1}`, cursor, cursor + duration, english, arabic);
      cursor += duration;
      return sentence;
    });

    res.json({
      id: `vid_custom_${Date.now().toString(36)}`,
      title,
      titleAr: title,
      level: validLevel,
      topic: 'Imported',
      topicAr: 'مستورد',
      durationSec: cursor,
      difficultyLabel: 'Custom Clip',
      difficultyLabelAr: 'مقطع مستورد',
      sourceType: youtubeId ? 'youtube' : 'custom',
      youtubeId,
      sentences,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to import video.';
    res.status(500).json({ error: msg });
  }
});

async function startServer() {
  const httpServer = http.createServer(app);
  attachWsHub(httpServer);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use('/assets', express.static(path.join(distPath, 'assets'), { maxAge: '1y', immutable: true }));
    app.use(express.static(distPath, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Lisan server listening on http://0.0.0.0:${port}`);
    // Gently warm first 2 A1 starter words in background if not cached yet
    setTimeout(() => {
      void (async () => {
        for (const w of SEED_VOCAB_WORDS.slice(0, 2)) {
          await getOrSynthesizeTtsAudio(
            { text: w.word, voiceName: DEFAULT_AMERICAN_MALE_VOICE, slow: false },
            () => synthesizeNaturalSpeech({ text: w.word, voiceName: DEFAULT_AMERICAN_MALE_VOICE, slow: false })
          );
        }
      })();
    }, 1500);
  });
}

startServer();
