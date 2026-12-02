import { useEffect, useRef, useState } from 'react';

const CACHE_STORAGE_NAME = 'lisan-tts-v1';
const DEFAULT_VOICE = 'Charon';

// Minimal 44-byte + 2-sample silent WAV used to unlock iOS Safari audio synchronously inside user gestures
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

interface CachedAudioBlob {
  blobUrl: string;
  mimeType: string;
}

const memoryBlobCache = new Map<string, CachedAudioBlob>();
const pendingFetchMap = new Map<string, Promise<CachedAudioBlob | null>>();

let sharedAudioEl: HTMLAudioElement | null = null;
let playbackGeneration = 0;
let autoRepeatTimer: number | null = null;

export interface AudioPlaybackSnapshot {
  playingKey: string | null;
  loadingKey: string | null;
  errorKey: string | null;
}

let currentSnapshot: AudioPlaybackSnapshot = {
  playingKey: null,
  loadingKey: null,
  errorKey: null,
};

const listeners = new Set<(snap: AudioPlaybackSnapshot) => void>();

function emitSnapshot(next: Partial<AudioPlaybackSnapshot>) {
  currentSnapshot = { ...currentSnapshot, ...next };
  listeners.forEach((fn) => fn(currentSnapshot));
}

function makeCacheKey(text: string, voiceName = DEFAULT_VOICE): string {
  return `${voiceName}::${text.trim().replace(/\s+/g, ' ')}`;
}

function makeAudioEndpointUrl(text: string, voiceName = DEFAULT_VOICE): string {
  const params = new URLSearchParams({
    text: text.trim().replace(/\s+/g, ' '),
    voice: voiceName,
  });
  return `/api/tts/audio?${params.toString()}`;
}

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

function applyPitchPreservation(el: HTMLAudioElement, rate: number) {
  el.playbackRate = rate;
  const anyEl = el as HTMLAudioElement & {
    preservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
    mozPreservesPitch?: boolean;
  };
  if ('preservesPitch' in anyEl) anyEl.preservesPitch = true;
  if ('webkitPreservesPitch' in anyEl) anyEl.webkitPreservesPitch = true;
  if ('mozPreservesPitch' in anyEl) anyEl.mozPreservesPitch = true;
}

/**
 * Unlocks HTMLAudioElement synchronously on iOS Safari / mobile browsers
 * during a user tap before any async fetch completes.
 */
export function unlockSafariAudio() {
  const el = getSharedAudioElement();
  if (!el) return;
  if (!el.src || el.ended || el.paused) {
    try {
      el.muted = true;
      el.src = SILENT_WAV_DATA_URI;
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          el.pause();
          el.muted = false;
        }).catch(() => {
          el.muted = false;
        });
      } else {
        el.muted = false;
      }
    } catch {
      el.muted = false;
    }
  }
}

export function stopSpeaking() {
  playbackGeneration += 1;
  if (autoRepeatTimer !== null) {
    window.clearTimeout(autoRepeatTimer);
    autoRepeatTimer = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  emitSnapshot({ playingKey: null, loadingKey: null });
}

async function fetchAndCacheAudio(text: string, voiceName = DEFAULT_VOICE): Promise<CachedAudioBlob | null> {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  const cacheKey = makeCacheKey(clean, voiceName);

  const memHit = memoryBlobCache.get(cacheKey);
  if (memHit) return memHit;

  const existingFlight = pendingFetchMap.get(cacheKey);
  if (existingFlight) return existingFlight;

  const promise = (async (): Promise<CachedAudioBlob | null> => {
    const endpointUrl = makeAudioEndpointUrl(clean, voiceName);

    // 1. Check persistent browser CacheStorage (survives reloads & weak connections)
    if (typeof window !== 'undefined' && 'caches' in window) {
      try {
        const cache = await window.caches.open(CACHE_STORAGE_NAME);
        const cachedResp = await cache.match(endpointUrl);
        if (cachedResp && cachedResp.status === 200) {
          const blob = await cachedResp.blob();
          if (blob.size > 64) {
            const entry = { blobUrl: URL.createObjectURL(blob), mimeType: blob.type || 'audio/wav' };
            memoryBlobCache.set(cacheKey, entry);
            return entry;
          }
        }
      } catch {
        // CacheStorage unavailable (e.g. private browsing)
      }
    }

    // 2. Fetch binary cached audio from server with abort timeout for weak networks
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(endpointUrl, {
        method: 'GET',
        signal: controller.signal,
      });
      if (resp.status !== 200) {
        return null;
      }
      const respClone = resp.clone();
      const blob = await resp.blob();
      if (blob.size <= 64) {
        return null;
      }

      if (typeof window !== 'undefined' && 'caches' in window) {
        window.caches
          .open(CACHE_STORAGE_NAME)
          .then((cache) => cache.put(endpointUrl, respClone))
          .catch(() => {});
      }

      const entry = { blobUrl: URL.createObjectURL(blob), mimeType: blob.type || 'audio/wav' };
      memoryBlobCache.set(cacheKey, entry);
      return entry;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
      pendingFetchMap.delete(cacheKey);
    }
  })();

  pendingFetchMap.set(cacheKey, promise);
  return promise;
}

/**
 * Preload upcoming lesson words/sentences cleanly in background without blocking UI.
 */
export async function preloadSpeech(texts: string[], voiceName = DEFAULT_VOICE): Promise<void> {
  if (typeof window === 'undefined') return;
  const unique = Array.from(
    new Set(texts.map((t) => t.trim().replace(/\s+/g, ' ')).filter((t) => t.length > 0 && t.length <= 300))
  ).filter((t) => !memoryBlobCache.has(makeCacheKey(t, voiceName)));

  if (unique.length === 0) return;

  // Warm server cache cleanly in one batch first
  fetch('/api/tts/prefetch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: unique.slice(0, 8) }),
  }).catch(() => {});

  // Fetch up to 2 blobs concurrently into client RAM + CacheStorage
  const queue = unique.slice(0, 6);
  const worker = async () => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (next) {
        await fetchAndCacheAudio(next, voiceName);
      }
    }
  };
  await Promise.all([worker(), worker()]);
}

function pickBestAmericanMaleWebVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  const usVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en-us') || v.lang.toLowerCase() === 'en_us');
  const pool = usVoices.length > 0 ? usVoices : voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const preferredNames = [
    'Microsoft Guy',
    'Microsoft Andrew',
    'Microsoft Christopher',
    'Google US English',
    'Aaron',
    'Alex',
    'Daniel',
    'Matthew',
    'Fred',
  ];
  for (const pref of preferredNames) {
    const match = pool.find((v) => v.name.toLowerCase().includes(pref.toLowerCase()));
    if (match) return match;
  }
  return pool[0] || null;
}

async function playCachedBlob(
  el: HTMLAudioElement,
  blobUrl: string,
  rate: number,
  gen: number
): Promise<boolean> {
  if (gen !== playbackGeneration) return false;
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      el.onended = null;
      el.onerror = null;
      resolve(ok);
    };

    el.muted = false;
    el.src = blobUrl;
    applyPitchPreservation(el, rate);
    el.onended = () => finish(true);
    el.onerror = () => finish(false);

    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => finish(false));
    }
  });
}

async function speakViaBrowserFallback(text: string, rate: number, gen: number): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  if (gen !== playbackGeneration) return false;

  return new Promise<boolean>((resolve) => {
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'en-US';
    utter.rate = rate;
    utter.pitch = 0.96;
    const bestVoice = pickBestAmericanMaleWebVoice();
    if (bestVoice) utter.voice = bestVoice;
    utter.onend = () => resolve(true);
    utter.onerror = () => resolve(false);
    try {
      window.speechSynthesis.speak(utter);
    } catch {
      resolve(false);
    }
  });
}

export interface SpeakOptions {
  rate?: number;
  preferCloudTts?: boolean;
  voiceName?: string;
  key?: string;
  repeatCount?: number;
}

export async function speakEnglish(text: string, options?: SpeakOptions): Promise<boolean> {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return false;

  const rate = options?.rate ?? 1;
  const voiceName = options?.voiceName || DEFAULT_VOICE;
  const key = options?.key || `${clean}:${rate}`;
  const repeatCount = Math.max(1, Math.min(3, options?.repeatCount ?? 1));
  const useCloud = options?.preferCloudTts !== false;

  // Prevent duplicate request if exact same item is already loading
  if (currentSnapshot.loadingKey === key) {
    return false;
  }

  stopSpeaking();
  const gen = playbackGeneration;
  emitSnapshot({ errorKey: null });

  const cacheKey = makeCacheKey(clean, voiceName);
  const memCached = memoryBlobCache.get(cacheKey);

  // Fast synchronous-start path when audio is already in RAM cache (crucial for iPhone Safari)
  let audioEntry: CachedAudioBlob | null = memCached || null;
  if (!audioEntry && useCloud) {
    unlockSafariAudio();
    emitSnapshot({ loadingKey: key, playingKey: null });
    audioEntry = await fetchAndCacheAudio(clean, voiceName);
    if (gen !== playbackGeneration) return false;
  }

  const el = getSharedAudioElement();

  for (let loop = 0; loop < repeatCount; loop += 1) {
    if (gen !== playbackGeneration) return false;

    emitSnapshot({ loadingKey: null, playingKey: key });
    let played = false;

    if (audioEntry && el) {
      played = await playCachedBlob(el, audioEntry.blobUrl, rate, gen);
    }

    if (!played && gen === playbackGeneration) {
      played = await speakViaBrowserFallback(clean, rate, gen);
    }

    if (!played && gen === playbackGeneration) {
      emitSnapshot({ loadingKey: null, playingKey: null, errorKey: key });
      return false;
    }

    if (loop < repeatCount - 1 && gen === playbackGeneration) {
      await new Promise<void>((resolve) => {
        autoRepeatTimer = window.setTimeout(() => {
          autoRepeatTimer = null;
          resolve();
        }, 420);
      });
    }
  }

  if (gen === playbackGeneration) {
    emitSnapshot({ loadingKey: null, playingKey: null });
  }
  return true;
}

export function useSpeechPlayer() {
  const [snap, setSnap] = useState<AudioPlaybackSnapshot>(currentSnapshot);
  const [autoRepeat, setAutoRepeat] = useState(false);

  useEffect(() => {
    listeners.add(setSnap);
    return () => {
      listeners.delete(setSnap);
    };
  }, []);

  async function play(text: string, opts?: Omit<SpeakOptions, 'repeatCount'> & { repeatCount?: number }) {
    return speakEnglish(text, {
      ...opts,
      preferCloudTts: opts?.preferCloudTts ?? true,
      repeatCount: opts?.repeatCount ?? (autoRepeat ? 2 : 1),
    });
  }

  return {
    playingKey: snap.playingKey,
    loadingKey: snap.loadingKey,
    errorKey: snap.errorKey,
    autoRepeat,
    setAutoRepeat,
    play,
    stop: stopSpeaking,
    clearError: () => emitSnapshot({ errorKey: null }),
  };
}

export interface RecordedClip {
  base64Audio: string;
  mimeType: string;
  objectUrl: string;
  transcript: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  start: () => void;
  stop: () => void;
}

export function useVoiceRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptRef = useRef<string>('');
  const streamRef = useRef<MediaStream | null>(null);

  async function startRecording() {
    setMicError(null);
    transcriptRef.current = '';
    chunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone API is unavailable in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorderRef.current = recorder;
      recorder.start();

      // Optional browser SpeechRecognition alongside MediaRecorder for instant transcript
      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.lang = 'en-US';
          rec.interimResults = true;
          rec.continuous = true;
          rec.onresult = (ev) => {
            const parts: string[] = [];
            for (let i = 0; i < ev.results.length; i += 1) {
              const item = ev.results[i]?.[0]?.transcript;
              if (item) parts.push(item);
            }
            transcriptRef.current = parts.join(' ').trim();
          };
          rec.start();
          recognitionRef.current = rec;
        } catch {
          recognitionRef.current = null;
        }
      }

      setIsRecording(true);
    } catch {
      setMicError('Microphone permission denied or no audio device detected.');
    }
  }

  async function stopRecording(): Promise<RecordedClip | null> {
    if (!recorderRef.current) {
      setIsRecording(false);
      return null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    const recorder = recorderRef.current;
    const result = await new Promise<RecordedClip | null>((resolve) => {
      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const objectUrl = URL.createObjectURL(blob);
        const arrayBuf = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i]);
        }
        const base64Audio = btoa(binary);
        resolve({
          base64Audio,
          mimeType,
          objectUrl,
          transcript: transcriptRef.current,
        });
      };
      recorder.stop();
    });

    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setIsRecording(false);
    return result;
  }

  return { isRecording, micError, startRecording, stopRecording };
}
