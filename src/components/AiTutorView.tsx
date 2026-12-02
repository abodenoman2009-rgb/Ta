import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Loader2, Mic, Send, Square, Volume2 } from 'lucide-react';
import { AI_SCENARIOS, CEFR_LEVELS } from '../domain/curriculum';
import { UI_COPY } from '../domain/i18n';
import { preloadSpeech, speakEnglish, stopSpeaking, useSpeechPlayer, useVoiceRecorder } from '../services/audioClient';
import type { AiChatMessage, AiScenario, CefrLevel, UiLanguage } from '../domain/types';

interface AiTutorViewProps {
  lang: UiLanguage;
  userLevel: CefrLevel;
  planTier: 'free' | 'pro';
  messagesUsedToday: number;
  onIncrementAiUsage: () => void;
}

export function AiTutorView({
  lang,
  userLevel,
  planTier,
  messagesUsedToday,
  onIncrementAiUsage,
}: AiTutorViewProps) {
  const t = UI_COPY[lang];
  const [selectedScenario, setSelectedScenario] = useState<AiScenario>(AI_SCENARIOS[2]); // Coffee Shop default
  const [tutorLevel, setTutorLevel] = useState<CefrLevel>(userLevel);
  const [voiceRate, setVoiceRate] = useState<number>(1);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(true);
  const [messages, setMessages] = useState<AiChatMessage[]>([
    {
      id: 'init_1',
      sender: 'tutor',
      text: AI_SCENARIOS[2].openingPrompt,
      createdAt: new Date().toISOString(),
    },
  ]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sessionSummary, setSessionSummary] = useState<{
    score: number;
    summaryEn: string;
    summaryAr: string;
    focusTipAr: string;
  } | null>(null);
  const [summarizing, setSummarizing] = useState(false);

  const { isRecording, micError, startRecording, stopRecording } = useVoiceRecorder();
  const { playingKey, loadingKey } = useSpeechPlayer();

  useEffect(() => {
    void preloadSpeech([selectedScenario.openingPrompt]);
    return () => {
      stopSpeaking();
    };
  }, [selectedScenario.id]);

  const dailyLimit = planTier === 'pro' ? 200 : 25;

  function chooseScenario(scenario: AiScenario) {
    setSelectedScenario(scenario);
    setSessionSummary(null);
    setErrorMsg(null);
    setMessages([
      {
        id: `init_${scenario.id}_${Date.now()}`,
        sender: 'tutor',
        text: scenario.openingPrompt,
        createdAt: new Date().toISOString(),
      },
    ]);
  }

  async function sendTurn(textToSend: string) {
    const clean = textToSend.trim();
    if (!clean || sending) return;
    if (messagesUsedToday >= dailyLimit) {
      setErrorMsg(
        lang === 'ar'
          ? 'وصلت إلى الحد اليومي للرسائل في الباقة المجانية.'
          : 'You reached your daily free-tier message limit.'
      );
      return;
    }

    setErrorMsg(null);
    const userMsg: AiChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setDraft('');
    setSending(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          level: tutorLevel,
          mode: selectedScenario.id === 'free_talk' ? 'free_talk' : 'roleplay',
          scenarioTitle: selectedScenario.titleEn,
          scenarioRole: selectedScenario.roleLabelEn,
          history: nextHistory.map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'AI Tutor request failed.');
        return;
      }

      onIncrementAiUsage();
      const tutorMsg: AiChatMessage = {
        id: `t_${Date.now()}`,
        sender: 'tutor',
        text: data.reply,
        correction: data.hasError && data.correction ? data.correction : undefined,
        explanationAr: data.explanationAr,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tutorMsg]);

      if (autoSpeak && data.reply) {
        speakEnglish(data.reply, { rate: voiceRate, preferCloudTts: true });
      }
    } catch {
      setErrorMsg(lang === 'ar' ? 'تعذر الاتصال بالمعلم الذكي.' : 'Could not reach AI Tutor server.');
    } finally {
      setSending(false);
    }
  }

  async function handleVoiceButton() {
    if (isRecording) {
      const clip = await stopRecording();
      if (!clip) return;
      if (clip.transcript) {
        await sendTurn(clip.transcript);
      } else {
        // Transcribe via server Gemini endpoint
        setSending(true);
        try {
          const res = await fetch('/api/speech/evaluate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              targetSentence: selectedScenario.openingPrompt,
              base64Audio: clip.base64Audio,
              mimeType: clip.mimeType,
            }),
          });
          const data = await res.json();
          setSending(false);
          if (data.transcript) {
            await sendTurn(data.transcript);
          } else {
            setErrorMsg(lang === 'ar' ? 'لم نتمكن من سماع النص، جرّب الكتابة.' : 'Could not transcribe audio. Try typing instead.');
          }
        } catch {
          setSending(false);
        }
      }
    } else {
      await startRecording();
    }
  }

  async function handleEndAndEvaluate() {
    if (messages.length < 2 || summarizing) return;
    setSummarizing(true);
    try {
      const res = await fetch('/api/ai/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          level: tutorLevel,
          scenarioTitle: selectedScenario.titleEn,
          history: messages.map((m) => ({
            sender: m.sender,
            text: m.text,
            correction: m.correction,
          })),
        }),
      });
      if (res.ok) {
        setSessionSummary(await res.json());
      }
    } finally {
      setSummarizing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.aiTutorTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {lang === 'ar'
              ? 'تحدث مع نورا بالصوت أو النص مع تصحيح الأخطاء وشرحها بالعربية دون إيقاف الحوار.'
              : 'Practice voice or text conversations with Nora, including instant grammar feedback and Arabic explanations.'}
          </p>
        </div>
        <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
          {messagesUsedToday} / {dailyLimit} {lang === 'ar' ? 'رسالة اليوم' : 'turns today'}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Scenario & Settings Sidebar */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-3">
              <img
                src="/src/assets/images/tutor_avatar_nora_1796243345750.jpg"
                alt="Nora AI Tutor"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700"
              />
              <div>
                <div className="font-bold text-slate-900 dark:text-slate-100">Nora</div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? selectedScenario.roleLabelAr : selectedScenario.roleLabelEn}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  {lang === 'ar' ? 'مستوى اللغة' : 'Tutor Level'}
                </label>
                <select
                  value={tutorLevel}
                  onChange={(e) => setTutorLevel(e.target.value as CefrLevel)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {CEFR_LEVELS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  {lang === 'ar' ? 'سرعة الصوت' : 'Voice Speed'}
                </label>
                <select
                  value={voiceRate}
                  onChange={(e) => setVoiceRate(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value={0.8}>0.8x</option>
                  <option value={1}>1.0x</option>
                  <option value={1.15}>1.15x</option>
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <span>{lang === 'ar' ? 'نطق ردود المعلمة تلقائيًا' : 'Auto-speak tutor replies'}</span>
              <input
                type="checkbox"
                checked={autoSpeak}
                onChange={(e) => setAutoSpeak(e.target.checked)}
                className="accent-teal-700"
              />
            </label>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-2">
              {t.roleplayScenarios}
            </div>
            <div className="space-y-1 max-h-80 overflow-y-auto">
              {AI_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => chooseScenario(sc)}
                  className={`w-full text-start px-3 py-2.5 rounded-xl transition-colors ${
                    selectedScenario.id === sc.id
                      ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">
                      {lang === 'ar' ? sc.titleAr : sc.titleEn}
                    </span>
                    <span className="text-xs font-mono-tabular text-slate-400">{sc.recommendedLevel}</span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                    {lang === 'ar' ? sc.descriptionAr : sc.descriptionEn}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Conversation Thread */}
        <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col min-h-[540px]">
          <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {lang === 'ar' ? selectedScenario.titleAr : selectedScenario.titleEn}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {tutorLevel} · {lang === 'ar' ? selectedScenario.roleLabelAr : selectedScenario.roleLabelEn}
              </div>
            </div>
            <button
              type="button"
              disabled={messages.length < 2 || summarizing}
              onClick={handleEndAndEvaluate}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Award className="w-3.5 h-3.5 text-teal-600" />
              <span>{summarizing ? (lang === 'ar' ? 'جارٍ التقييم...' : 'Evaluating...') : (lang === 'ar' ? 'تقييم الجلسة' : 'Evaluate Session')}</span>
            </button>
          </div>

          <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[420px]">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    m.sender === 'user'
                      ? 'bg-teal-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <span dir="ltr">{m.text}</span>
                    {m.sender === 'tutor' && (
                      <button
                        type="button"
                        aria-label="Listen to tutor message"
                        disabled={loadingKey === `ai_${m.id}`}
                        onClick={() =>
                          void speakEnglish(m.text, {
                            rate: voiceRate,
                            preferCloudTts: true,
                            key: `ai_${m.id}`,
                          })
                        }
                        className={`p-1 shrink-0 transition-colors ${
                          playingKey === `ai_${m.id}`
                            ? 'text-teal-700 dark:text-teal-400'
                            : 'text-slate-500 hover:text-teal-700 dark:text-slate-400'
                        }`}
                      >
                        {loadingKey === `ai_${m.id}` ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {m.sender === 'tutor' && (m.correction || m.explanationAr) && (
                  <div className="mt-2 max-w-[85%] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 px-4 py-2.5 text-xs space-y-1">
                    {m.correction && (
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400" dir="ltr">
                        <CheckCircle2 className="inline w-3.5 h-3.5 me-1" />
                        Better: {m.correction}
                      </div>
                    )}
                    {m.explanationAr && (
                      <div className="text-slate-600 dark:text-slate-300" dir="rtl">{m.explanationAr}</div>
                    )}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'نورا تفكر وتجهز الرد...' : 'Nora is typing...'}
              </div>
            )}
          </div>

          {sessionSummary && (
            <div className="mx-6 mb-4 p-4 rounded-xl bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 space-y-1.5">
              <div className="flex items-center justify-between text-sm font-bold text-teal-900 dark:text-teal-200">
                <span>{lang === 'ar' ? 'تقييم المحادثة' : 'Session Evaluation'}</span>
                <span className="font-mono-tabular">{sessionSummary.score}/100</span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? sessionSummary.summaryAr : sessionSummary.summaryEn}
              </p>
              <p className="text-xs font-medium text-teal-800 dark:text-teal-300">
                {sessionSummary.focusTipAr}
              </p>
            </div>
          )}

          {errorMsg && (
            <div className="px-6 pb-2 text-xs text-rose-600 dark:text-rose-400">{errorMsg}</div>
          )}
          {micError && (
            <div className="px-6 pb-2 text-xs text-amber-700 dark:text-amber-400">{micError}</div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendTurn(draft);
            }}
            className="p-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2"
          >
            <button
              type="button"
              aria-label={isRecording ? 'Stop voice recording' : 'Start voice input'}
              onClick={handleVoiceButton}
              className={`p-2.5 rounded-lg border transition-colors shrink-0 ${
                isRecording
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <input
              type="text"
              dir="ltr"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب رسالتك بالإنجليزية...' : 'Type your reply in English...'}
              className="flex-1 px-4 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 rounded-lg whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>{t.sendMessage}</span>
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
