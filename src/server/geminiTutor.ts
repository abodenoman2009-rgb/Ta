import { GoogleGenAI, Modality, ThinkingLevel, Type, type LiveServerMessage } from '@google/genai';
import type { CefrLevel } from '../domain/types.ts';
import { wrapPcm16ToWav } from './ttsCache.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface TutorChatRequest {
  message: string;
  level: CefrLevel;
  mode: 'free_talk' | 'roleplay';
  scenarioTitle: string;
  scenarioRole: string;
  history: { sender: 'user' | 'tutor'; text: string }[];
}

export interface TutorChatResponse {
  reply: string;
  hasError: boolean;
  correction: string;
  explanationAr: string;
}

export async function generateTutorReply(input: TutorChatRequest): Promise<TutorChatResponse> {
  const ai = getAiClient();

  const historyLines = input.history
    .slice(-10)
    .map((m) => `${m.sender === 'user' ? 'Learner' : 'Nora'}: ${m.text}`)
    .join('\n');

  const systemInstruction = [
    `You are Nora, a warm, encouraging English tutor helping an Arabic-speaking learner at CEFR level ${input.level}.`,
    `Mode: ${input.mode === 'roleplay' ? `Roleplay (${input.scenarioTitle}) playing the role of ${input.scenarioRole}` : 'Free Talk conversation'}.`,
    `Adapt your English vocabulary, sentence length, and complexity strictly to CEFR ${input.level}.`,
    `1. Examine the learner's latest message for grammar, tense, article, preposition, or phrasing mistakes.`,
    `2. If there is a mistake, set hasError to true, provide a concise natural corrected sentence in "correction", and explain WHY in clear, simple Arabic in "explanationAr".`,
    `3. If there is no mistake, set hasError to false, leave "correction" empty, and give a short encouraging Arabic note in "explanationAr" (e.g., phrasing praise or a helpful tip).`,
    `4. Always continue the conversation naturally in "reply" with 1-2 short sentences and a follow-up question so the dialogue never stalls.`,
  ].join('\n');

  const prompt = [
    historyLines ? `Recent conversation:\n${historyLines}\n` : '',
    `Learner's new message: "${input.message}"`,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING, description: 'Natural English conversational reply continuing the dialogue.' },
          hasError: { type: Type.BOOLEAN, description: 'True if the learner message has a grammar or phrasing error.' },
          correction: { type: Type.STRING, description: 'Corrected English sentence if hasError is true, otherwise empty string.' },
          explanationAr: { type: Type.STRING, description: 'Clear Arabic explanation of the correction or brief encouragement.' },
        },
        required: ['reply', 'hasError', 'correction', 'explanationAr'],
      },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as Partial<TutorChatResponse>;
  return {
    reply: parsed.reply || "That's interesting! Could you tell me a bit more about that?",
    hasError: Boolean(parsed.hasError),
    correction: parsed.correction || '',
    explanationAr: parsed.explanationAr || 'أحسنت! استمر في المحادثة.',
  };
}

export async function generateTutorSessionSummary(input: {
  level: CefrLevel;
  scenarioTitle: string;
  history: { sender: 'user' | 'tutor'; text: string; correction?: string }[];
}): Promise<{ score: number; summaryEn: string; summaryAr: string; focusTipAr: string }> {
  const ai = getAiClient();
  const transcript = input.history
    .map((m) => `${m.sender === 'user' ? 'Learner' : 'Nora'}: ${m.text}${m.correction ? ` [Corrected: ${m.correction}]` : ''}`)
    .join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Evaluate this ${input.level} English practice session (${input.scenarioTitle}):\n${transcript}`,
    config: {
      systemInstruction: 'Provide constructive session feedback for an Arabic-speaking English learner.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          score: { type: Type.INTEGER, description: 'Overall performance score from 50 to 100.' },
          summaryEn: { type: Type.STRING, description: '2-sentence English summary of strengths and progress.' },
          summaryAr: { type: Type.STRING, description: '2-sentence Arabic summary of strengths and progress.' },
          focusTipAr: { type: Type.STRING, description: 'One actionable Arabic tip for next practice.' },
        },
        required: ['score', 'summaryEn', 'summaryAr', 'focusTipAr'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim());
  return {
    score: typeof parsed.score === 'number' ? Math.max(0, Math.min(100, parsed.score)) : 82,
    summaryEn: parsed.summaryEn || 'Good effort maintaining a natural conversation.',
    summaryAr: parsed.summaryAr || 'أداء جيد جدًا في الحفاظ على تدفق المحادثة.',
    focusTipAr: parsed.focusTipAr || 'واصل التدريب اليومي على الأزمنة وبناء الجمل الكاملة.',
  };
}

export const DEFAULT_AMERICAN_MALE_VOICE = 'Charon';

type GeminiTtsStrategy =
  | 'lite_v1beta_meta'
  | 'lite_v1alpha_meta'
  | 'lite_v1beta_plain'
  | 'lite_no_speech_cfg'
  | 'flash_v1beta_plain'
  | 'live_v1beta'
  | 'live_v1alpha';
let workingGeminiStrategy: GeminiTtsStrategy | null = null;
let lastTtsDiagnostic: string[] = [];

export function getLastTtsDiagnostic() {
  return lastTtsDiagnostic;
}

function getAiClientWithVersion(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function synthesizeViaGeminiLive(
  ai: GoogleGenAI,
  text: string,
  voiceName: string,
  slow?: boolean
): Promise<{ buffer: Buffer | null; error?: string }> {
  return new Promise<{ buffer: Buffer | null; error?: string }>((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    let sessionRef: Awaited<ReturnType<typeof ai.live.connect>> | null = null;

    const finish = (buf: Buffer | null, error?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sessionRef?.close();
      } catch {
        // ignore close errors
      }
      resolve({ buffer: buf, error });
    };

    const timer = setTimeout(() => {
      finish(chunks.length > 0 ? wrapPcm16ToWav(Buffer.concat(chunks), 24000, 1) : null, 'live_timeout');
    }, 6000);

    ai.live
      .connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction: [
            'You are a General American English pronunciation voice engine.',
            'Speak ONLY the exact English word or sentence sent by the user.',
            'Do not add greetings, explanations, or extra words.',
            slow
              ? 'Speak slowly, calmly, and articulately for an English beginner.'
              : 'Speak naturally, clearly, and calmly like a young adult American male.',
          ].join(' '),
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            for (const part of message.serverContent?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                chunks.push(Buffer.from(part.inlineData.data, 'base64'));
              }
            }
            if (message.serverContent?.turnComplete) {
              finish(chunks.length > 0 ? wrapPcm16ToWav(Buffer.concat(chunks), 24000, 1) : null);
            }
          },
          onerror: (ev) => finish(null, `live_onerror:${String((ev as { message?: string })?.message || ev)}`),
          onclose: (ev) => {
            finish(
              chunks.length > 0 ? wrapPcm16ToWav(Buffer.concat(chunks), 24000, 1) : null,
              chunks.length === 0 ? `live_onclose:${String((ev as { reason?: string; code?: number })?.code || '')}:${String((ev as { reason?: string })?.reason || '')}` : undefined
            );
          },
        },
      })
      .then((session) => {
        sessionRef = session;
        session.sendClientContent({
          turns: [{ role: 'user', parts: [{ text }] }],
          turnComplete: true,
        });
      })
      .catch((err) => finish(null, `live_connect_err:${err instanceof Error ? err.message : String(err)}`));
  });
}

export async function synthesizeNaturalSpeech(input: {
  text: string;
  voiceName?: string;
  slow?: boolean;
}): Promise<{ buffer: Buffer; mimeType: string; provider: string; voiceName: string } | null> {
  const voiceName = input.voiceName || DEFAULT_AMERICAN_MALE_VOICE;
  const cleanText = input.text.trim();
  if (!cleanText) return null;
  const errs: string[] = [];

  // 1. Optional ElevenLabs Neural Voice (outputs compact MP3 directly)
  const elevenKey = process.env.ELEVENLABS_API_KEY;
  if (elevenKey) {
    try {
      const voiceId = process.env.ELEVENLABS_VOICE_ID || 'pNInz6obpgDQGcFmaJgB';
      const resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: {
          'xi-api-key': elevenKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: cleanText,
          model_id: 'eleven_turbo_v2_5',
          voice_settings: {
            stability: 0.65,
            similarity_boost: 0.8,
            speed: input.slow ? 0.78 : 1.0,
          },
        }),
      });
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.byteLength > 128) {
          return { buffer: buf, mimeType: 'audio/mpeg', provider: 'elevenlabs', voiceName };
        }
      }
      errs.push(`elevenlabs:${resp.status}`);
    } catch (err) {
      errs.push(`elevenlabs:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Optional OpenAI Neural TTS (outputs compact MP3 directly)
  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) {
    try {
      const resp = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini-tts',
          voice: 'ash',
          input: cleanText,
          instructions: input.slow
            ? 'Speak in a calm, clear young adult General American male voice at a slightly slower learner-friendly pace.'
            : 'Speak in a calm, clear, natural young adult General American male voice.',
          response_format: 'mp3',
        }),
      });
      if (resp.ok) {
        const buf = Buffer.from(await resp.arrayBuffer());
        if (buf.byteLength > 128) {
          return { buffer: buf, mimeType: 'audio/mpeg', provider: 'openai-tts', voiceName: 'ash' };
        }
      }
      errs.push(`openai:${resp.status}`);
    } catch (err) {
      errs.push(`openai:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Built-in Gemini Neural Audio / TTS
  if (!process.env.GEMINI_API_KEY) {
    lastTtsDiagnostic = ['no_gemini_api_key'];
    return null;
  }

  const styleDesc = input.slow
    ? 'Young adult American male speaker, calm, clear General American accent, deliberate and easy to understand'
    : 'Young adult American male speaker, calm, natural General American accent, crisp articulation';

  const allStrategies: GeminiTtsStrategy[] = [
    'lite_v1beta_meta',
    'lite_v1alpha_meta',
    'lite_v1beta_plain',
    'lite_no_speech_cfg',
    'flash_v1beta_plain',
    'live_v1beta',
    'live_v1alpha',
  ];
  const strategies = workingGeminiStrategy
    ? [workingGeminiStrategy, ...allStrategies.filter((s) => s !== workingGeminiStrategy)]
    : allStrategies;

  for (const strategy of strategies) {
    try {
      if (strategy === 'lite_v1beta_meta' || strategy === 'lite_v1alpha_meta') {
        const client = getAiClientWithVersion(strategy === 'lite_v1alpha_meta' ? 'v1alpha' : 'v1beta');
        const response = await client.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [{ role: 'user', parts: [{ text: cleanText, speechMetadata: { style: styleDesc } }] }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
          },
        });
        const b64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        const mimeType = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.mimeType || 'audio/wav';
        if (b64) {
          workingGeminiStrategy = strategy;
          lastTtsDiagnostic = [];
          return { buffer: Buffer.from(b64, 'base64'), mimeType, provider: 'gemini-3.8-flash-lite-tts', voiceName };
        }
        errs.push(`${strategy}:empty`);
      } else if (strategy === 'lite_v1beta_plain' || strategy === 'flash_v1beta_plain') {
        const client = getAiClientWithVersion('v1beta');
        const model = strategy === 'lite_v1beta_plain' ? 'gemini-3.8-flash-lite-tts' : 'gemini-3.8-flash-tts';
        const response = await client.models.generateContent({
          model,
          contents: [{ role: 'user', parts: [{ text: cleanText }] }],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
          },
        });
        const b64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        const mimeType = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.mimeType || 'audio/wav';
        if (b64) {
          workingGeminiStrategy = strategy;
          lastTtsDiagnostic = [];
          return { buffer: Buffer.from(b64, 'base64'), mimeType, provider: model, voiceName };
        }
        errs.push(`${strategy}:empty`);
      } else if (strategy === 'lite_no_speech_cfg') {
        const client = getAiClient();
        const response = await client.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [{ role: 'user', parts: [{ text: cleanText }] }],
          config: { responseModalities: ['AUDIO'] },
        });
        const b64 = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        const mimeType = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.mimeType || 'audio/wav';
        if (b64) {
          workingGeminiStrategy = strategy;
          lastTtsDiagnostic = [];
          return { buffer: Buffer.from(b64, 'base64'), mimeType, provider: 'gemini-3.8-flash-lite-tts', voiceName };
        }
        errs.push(`${strategy}:empty`);
      } else if (strategy === 'live_v1beta' || strategy === 'live_v1alpha') {
        const client = getAiClientWithVersion(strategy === 'live_v1alpha' ? 'v1alpha' : 'v1beta');
        const liveRes = await synthesizeViaGeminiLive(client, cleanText, voiceName, input.slow);
        if (liveRes.buffer) {
          workingGeminiStrategy = strategy;
          lastTtsDiagnostic = [];
          return { buffer: liveRes.buffer, mimeType: 'audio/wav', provider: 'gemini-3.8-live', voiceName };
        }
        errs.push(`${strategy}:${liveRes.error || 'empty'}`);
      }
    } catch (err) {
      errs.push(`${strategy}:${err instanceof Error ? err.message : String(err)}`);
    }
  }

  lastTtsDiagnostic = errs;
  return null;
}

export async function generateSpeechWav(input: {
  text: string;
  voiceName?: string;
  style?: string;
}): Promise<{ audioBase64: string; mimeType: string; provider?: string }> {
  const result = await synthesizeNaturalSpeech({
    text: input.text,
    voiceName: input.voiceName,
    slow: Boolean(input.style?.toLowerCase().includes('slow')),
  });
  if (!result) {
    throw new Error('TTS model did not return audio data.');
  }
  return {
    audioBase64: result.buffer.toString('base64'),
    mimeType: result.mimeType,
    provider: result.provider,
  };
}

export async function transcribeSpokenAudio(input: {
  base64Audio: string;
  mimeType: string;
}): Promise<string> {
  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: input.mimeType || 'audio/webm',
            data: input.base64Audio,
          },
        },
        {
          text: 'Transcribe the English speech verbatim. Return only the spoken words without extra commentary.',
        },
      ],
    },
  });
  return (response.text ?? '').trim();
}
