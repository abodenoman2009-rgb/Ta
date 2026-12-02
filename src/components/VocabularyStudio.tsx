import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Loader2,
  Mic,
  Repeat,
  RotateCcw,
  Square,
  Star,
  Volume2,
  XCircle,
} from 'lucide-react';
import { CEFR_LEVELS } from '../domain/curriculum';
import { UI_COPY } from '../domain/i18n';
import {
  computeWordStars,
  evaluatePronunciationTranscript,
  evaluateSentenceConstruction,
  evaluateSentenceDictation,
  evaluateWordTyping,
  getHintMask,
  type PronunciationEvaluation,
  type SentenceDictationEvaluation,
} from '../domain/learningEngine';
import { preloadSpeech, stopSpeaking, useSpeechPlayer, useVoiceRecorder } from '../services/audioClient';
import type { CefrLevel, UiLanguage, VocabWord, WordProgress } from '../domain/types';

interface VocabularyStudioProps {
  lang: UiLanguage;
  words: VocabWord[];
  progressMap: Record<string, WordProgress>;
  activeWord: VocabWord | null;
  onSelectWord: (word: VocabWord | null) => void;
  onUpdateProgress: (wordId: string, next: WordProgress) => void;
}

export function VocabularyStudio({
  lang,
  words,
  progressMap,
  activeWord,
  onSelectWord,
  onUpdateProgress,
}: VocabularyStudioProps) {
  const t = UI_COPY[lang];
  const [levelFilter, setLevelFilter] = useState<'ALL' | CefrLevel>('ALL');
  const [modeFilter, setModeFilter] = useState<'all' | 'saved' | 'review'>('all');

  // 7-stage lesson state
  const [stage, setStage] = useState<number>(1);
  const [mistakesInSession, setMistakesInSession] = useState<number>(0);
  const [typedWord, setTypedWord] = useState('');
  const [dictatedWord, setDictatedWord] = useState('');
  const [builtSentence, setBuiltSentence] = useState('');
  const [sentenceDictation, setSentenceDictation] = useState('');
  const [manualSpeechInput, setManualSpeechInput] = useState('');
  const [stagePassed, setStagePassed] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [dictationResult, setDictationResult] = useState<SentenceDictationEvaluation | null>(null);
  const [pronResult, setPronResult] = useState<PronunciationEvaluation | null>(null);
  const [evaluatingSpeech, setEvaluatingSpeech] = useState(false);

  const { isRecording, micError, startRecording, stopRecording } = useVoiceRecorder();
  const {
    playingKey,
    loadingKey,
    errorKey,
    autoRepeat,
    setAutoRepeat,
    play: playSpeech,
    clearError,
  } = useSpeechPlayer();

  // Preload word + example audio when opening a lesson (never auto-plays)
  useEffect(() => {
    if (activeWord) {
      void preloadSpeech([activeWord.word, activeWord.exampleEn]);
    }
    return () => {
      stopSpeaking();
    };
  }, [activeWord?.id]);

  // Preload visible vocabulary cards quietly in background
  useEffect(() => {
    if (activeWord) return;
    const sample = words
      .filter((w) => levelFilter === 'ALL' || w.level === levelFilter)
      .slice(0, 6)
      .map((w) => w.word);
    void preloadSpeech(sample);
  }, [activeWord, levelFilter, words]);

  function openWordLesson(w: VocabWord) {
    stopSpeaking();
    onSelectWord(w);
    setStage(1);
    setMistakesInSession(0);
    resetStageInputs();
  }

  function resetStageInputs() {
    setTypedWord('');
    setDictatedWord('');
    setBuiltSentence('');
    setSentenceDictation('');
    setManualSpeechInput('');
    setStagePassed(false);
    setFeedback(null);
    setDictationResult(null);
    setPronResult(null);
  }

  function toggleSave(word: VocabWord) {
    const prev = progressMap[word.id] || {
      wordId: word.id,
      highestStage: 1,
      completed: false,
      stars: 0,
      mistakesCount: 0,
      saved: false,
      needsReview: false,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProgress(word.id, {
      ...prev,
      saved: !prev.saved,
      updatedAt: new Date().toISOString(),
    });
  }

  function recordMistake(word: VocabWord) {
    setMistakesInSession((m) => m + 1);
    const prev = progressMap[word.id] || {
      wordId: word.id,
      highestStage: stage,
      completed: false,
      stars: 0,
      mistakesCount: 0,
      saved: false,
      needsReview: true,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProgress(word.id, {
      ...prev,
      mistakesCount: prev.mistakesCount + 1,
      needsReview: true,
      updatedAt: new Date().toISOString(),
    });
  }

  function advanceStage(word: VocabWord) {
    const nextStage = Math.min(7, stage + 1);
    const prev = progressMap[word.id] || {
      wordId: word.id,
      highestStage: 1,
      completed: false,
      stars: 0,
      mistakesCount: 0,
      saved: false,
      needsReview: false,
      updatedAt: new Date().toISOString(),
    };
    onUpdateProgress(word.id, {
      ...prev,
      highestStage: Math.max(prev.highestStage, nextStage),
      updatedAt: new Date().toISOString(),
    });
    setStage(nextStage);
    resetStageInputs();
  }

  function completeLesson(word: VocabWord) {
    const prev = progressMap[word.id] || {
      wordId: word.id,
      highestStage: 7,
      completed: false,
      stars: 0,
      mistakesCount: 0,
      saved: false,
      needsReview: false,
      updatedAt: new Date().toISOString(),
    };
    const stars = computeWordStars(mistakesInSession);
    onUpdateProgress(word.id, {
      ...prev,
      highestStage: 7,
      completed: true,
      stars: Math.max(prev.stars, stars),
      needsReview: mistakesInSession > 0,
      updatedAt: new Date().toISOString(),
    });
    onSelectWord(null);
  }

  if (activeWord) {
    const isSaved = Boolean(progressMap[activeWord.id]?.saved);
    const stageTitles = [
      lang === 'ar' ? '1. مراجعة الكلمة والصوت' : '1. Word Review',
      lang === 'ar' ? '2. الكتابة مع تلميحات' : '2. Guided Typing',
      lang === 'ar' ? '3. كتابة الكلمة من الاستماع' : '3. Listening Spelling',
      lang === 'ar' ? '4. كتابة جملة باستخدام الكلمة' : '4. Sentence Construction',
      lang === 'ar' ? '5. إملاء الجملة من الاستماع' : '5. Sentence Dictation',
      lang === 'ar' ? '6. نطق الجملة وتقييمه' : '6. Pronunciation Practice',
      lang === 'ar' ? '7. المراجعة والنتيجة' : '7. Mistakes Review & Summary',
    ];

    async function handleToggleMic() {
      if (!activeWord) return;
      if (isRecording) {
        setEvaluatingSpeech(true);
        const clip = await stopRecording();
        try {
          if (clip) {
            const res = await fetch('/api/speech/evaluate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                targetSentence: activeWord.exampleEn,
                transcript: clip.transcript || manualSpeechInput,
                base64Audio: clip.transcript ? undefined : clip.base64Audio,
                mimeType: clip.mimeType,
              }),
            });
            if (res.ok) {
              const data = (await res.json()) as PronunciationEvaluation;
              setPronResult(data);
              setStagePassed(data.passed);
              if (!data.passed) recordMistake(activeWord);
            }
          }
        } finally {
          setEvaluatingSpeech(false);
        }
      } else {
        await startRecording();
      }
    }

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onSelectWord(null)}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{lang === 'ar' ? 'العودة للمفردات' : 'Back to Curriculum'}</span>
          </button>
          <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
            {activeWord.level} · {t.stageLabel} {stage} / 7
          </div>
        </div>

        {/* Progress Bar */}
        <div className="grid grid-cols-7 gap-1.5">
          {[1, 2, 3, 4, 5, 6, 7].map((s) => (
            <div
              key={s}
              className={`h-1.5 rounded-full transition-colors ${
                s <= stage ? 'bg-teal-600' : 'bg-slate-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
                {stageTitles[stage - 1]}
              </div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-slate-50 mt-1">
                {stage === 1 || stage === 4 || stage === 7
                  ? activeWord.word
                  : lang === 'ar'
                    ? 'اختبار المرحلة'
                    : 'Practice Check'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => toggleSave(activeWord)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                isSaved
                  ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>{isSaved ? t.savedWord : t.saveWord}</span>
            </button>
          </div>

          {/* Stage 1: Review */}
          {stage === 1 && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-5 aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                {activeWord.imageUrl ? (
                  <img
                    src={activeWord.imageUrl}
                    alt={activeWord.word}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="p-6 text-center">
                    <div className="text-3xl font-bold text-teal-700 dark:text-teal-400 font-display">
                      {activeWord.word}
                    </div>
                    <div className="text-xs font-mono text-slate-500 mt-1">{activeWord.ipa}</div>
                  </div>
                )}
              </div>
              <div className="md:col-span-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void playSpeech(activeWord.word, { key: 's1_word', rate: 1 })}
                    className="text-start group"
                    aria-label={`Pronounce ${activeWord.word}`}
                  >
                    <div
                      className="text-3xl font-bold text-slate-900 dark:text-slate-50 group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors"
                      dir="ltr"
                    >
                      {activeWord.word}
                    </div>
                    <div className="text-sm font-mono text-slate-500 dark:text-slate-400" dir="ltr">
                      {activeWord.ipa}
                    </div>
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingKey === 's1_word'}
                      onClick={() => void playSpeech(activeWord.word, { key: 's1_word', rate: 1 })}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                        playingKey === 's1_word'
                          ? 'bg-emerald-700'
                          : 'bg-teal-700 hover:bg-teal-800 disabled:opacity-70'
                      }`}
                    >
                      {loadingKey === 's1_word' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                      <span>{loadingKey === 's1_word' ? t.loadingAudio : t.listenWord}</span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingKey === 's1_word_slow'}
                      onClick={() => void playSpeech(activeWord.word, { key: 's1_word_slow', rate: 0.72 })}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                        playingKey === 's1_word_slow'
                          ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {loadingKey === 's1_word_slow' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                      <span>{t.listenSlow}</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={autoRepeat}
                      onClick={() => setAutoRepeat(!autoRepeat)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                        autoRepeat
                          ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-700'
                      }`}
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      <span>{t.autoRepeatLabel}</span>
                    </button>
                  </div>
                </div>
                {errorKey?.startsWith('s1_') && (
                  <button
                    type="button"
                    onClick={() => {
                      clearError();
                      void playSpeech(activeWord.word, { key: 's1_word', rate: 1 });
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t.retryAudio}</span>
                  </button>
                )}
                <div className="text-lg font-semibold text-teal-700 dark:text-teal-400">
                  {activeWord.translationAr}
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-300" dir="ltr">
                  {activeWord.definitionEn}
                </p>
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void playSpeech(activeWord.exampleEn, { key: 's1_ex', rate: 1 })}
                      className="text-start text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 transition-colors"
                      dir="ltr"
                    >
                      {activeWord.exampleEn}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label="Play example sentence"
                        disabled={loadingKey === 's1_ex'}
                        onClick={() => void playSpeech(activeWord.exampleEn, { key: 's1_ex', rate: 1 })}
                        className={`p-1.5 rounded-md transition-colors ${
                          playingKey === 's1_ex'
                            ? 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300'
                            : 'text-slate-600 dark:text-slate-300 hover:text-teal-700'
                        }`}
                      >
                        {loadingKey === 's1_ex' ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Volume2 className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label="Play example sentence slowly"
                        disabled={loadingKey === 's1_ex_slow'}
                        onClick={() => void playSpeech(activeWord.exampleEn, { key: 's1_ex_slow', rate: 0.72 })}
                        className={`px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
                          playingKey === 's1_ex_slow'
                            ? 'border-teal-600 text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        0.7x
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{activeWord.exampleAr}</p>
                </div>
              </div>
            </div>
          )}

          {/* Stage 2: Guided Typing with Hints */}
          {stage === 2 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  {activeWord.translationAr} · <span dir="ltr">{activeWord.definitionEn}</span>
                </div>
                <div className="text-lg font-mono tracking-widest text-teal-700 dark:text-teal-400" dir="ltr">
                  {getHintMask(activeWord.word, Math.max(2, Math.ceil(activeWord.word.length / 3)))}
                </div>
              </div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                {lang === 'ar' ? 'اكتب الكلمة الإنجليزية:' : 'Type the English word:'}
              </label>
              <input
                type="text"
                dir="ltr"
                value={typedWord}
                onChange={(e) => setTypedWord(e.target.value)}
                placeholder="Type here..."
                className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const res = evaluateWordTyping(activeWord.word, typedWord);
                  setStagePassed(res.isMatch);
                  if (!res.isMatch) recordMistake(activeWord);
                  setFeedback({
                    ok: res.isMatch,
                    text: res.isMatch
                      ? lang === 'ar' ? 'صحيح! إملاء ممتاز.' : 'Correct spelling!'
                      : lang === 'ar' ? `حاول مرة أخرى. التلميح: ${activeWord.word.slice(0, 3)}...` : 'Not quite yet. Check the letters and try again.',
                  });
                }}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {t.checkAnswer}
              </button>
            </div>
          )}

          {/* Stage 3: Listening Dictation (No Hints) */}
          {stage === 3 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={loadingKey === 's3_word'}
                  onClick={() => void playSpeech(activeWord.word, { key: 's3_word', rate: 1 })}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium rounded-lg disabled:opacity-70"
                >
                  {loadingKey === 's3_word' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                  <span>{lang === 'ar' ? 'استمع للكلمة' : 'Play Word Audio'}</span>
                </button>
                <button
                  type="button"
                  disabled={loadingKey === 's3_word_slow'}
                  onClick={() => void playSpeech(activeWord.word, { key: 's3_word_slow', rate: 0.72 })}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t.listenSlow}</span>
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar' ? 'اكتب الكلمة بدون تلميحات' : 'Write the word from audio without hints'}
                </span>
              </div>
              <input
                type="text"
                dir="ltr"
                value={dictatedWord}
                onChange={(e) => setDictatedWord(e.target.value)}
                placeholder="Type the word you heard..."
                className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const res = evaluateWordTyping(activeWord.word, dictatedWord);
                  setStagePassed(res.isMatch);
                  if (!res.isMatch) recordMistake(activeWord);
                  setFeedback({
                    ok: res.isMatch,
                    text: res.isMatch
                      ? lang === 'ar' ? 'إجابة صحيحة!' : 'Spot on!'
                      : lang === 'ar' ? 'الكلمة غير مطابقة، استمع مرة أخرى.' : 'Does not match yet. Replay audio and retry.',
                  });
                }}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {t.checkAnswer}
              </button>
            </div>
          )}

          {/* Stage 4: Sentence Construction */}
          {stage === 4 && (
            <div className="space-y-4">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {lang === 'ar'
                  ? `اكتب جملة إنجليزية كاملة تستخدم فيها كلمة "${activeWord.word}".`
                  : `Write a complete English sentence using "${activeWord.word}".`}
              </p>
              <textarea
                rows={3}
                dir="ltr"
                value={builtSentence}
                onChange={(e) => setBuiltSentence(e.target.value)}
                placeholder={`Example: ${activeWord.exampleEn}`}
                className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const res = evaluateSentenceConstruction(activeWord.word, builtSentence);
                  setStagePassed(res.isValid);
                  if (!res.isValid) recordMistake(activeWord);
                  setFeedback({
                    ok: res.isValid,
                    text: lang === 'ar' ? res.feedbackAr : res.feedbackEn,
                  });
                }}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {t.checkAnswer}
              </button>
            </div>
          )}

          {/* Stage 5: Sentence Dictation */}
          {stage === 5 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={loadingKey === 's5_sent'}
                  onClick={() => void playSpeech(activeWord.exampleEn, { key: 's5_sent', rate: 1 })}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium rounded-lg disabled:opacity-70"
                >
                  {loadingKey === 's5_sent' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                  <span>{lang === 'ar' ? 'استمع للجملة' : 'Play Sentence'}</span>
                </button>
                <button
                  type="button"
                  disabled={loadingKey === 's5_sent_slow'}
                  onClick={() => void playSpeech(activeWord.exampleEn, { key: 's5_sent_slow', rate: 0.72 })}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{t.listenSlow}</span>
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">{activeWord.exampleAr}</span>
              </div>
              <input
                type="text"
                dir="ltr"
                value={sentenceDictation}
                onChange={(e) => setSentenceDictation(e.target.value)}
                placeholder="Type the full sentence you heard..."
                className="w-full px-4 py-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const res = evaluateSentenceDictation(activeWord.exampleEn, sentenceDictation);
                  setDictationResult(res);
                  setStagePassed(res.isPass);
                  if (!res.isPass) recordMistake(activeWord);
                }}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                {t.checkAnswer}
              </button>

              {dictationResult && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                  <div className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
                    {lang === 'ar' ? `الدقة: ${dictationResult.accuracy}%` : `Accuracy: ${dictationResult.accuracy}%`}
                  </div>
                  <div className="flex flex-wrap gap-2" dir="ltr">
                    {dictationResult.tokens.map((tok, i) => (
                      <span
                        key={`${tok.word}_${i}`}
                        className={`text-sm font-medium ${
                          tok.status === 'correct'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400 underline'
                        }`}
                      >
                        {tok.status === 'missing' ? `[${tok.expected}]` : tok.word}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Stage 6: Pronunciation Practice */}
          {stage === 6 && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void playSpeech(activeWord.exampleEn, { key: 's6_sent', rate: 1 })}
                    className="text-start text-base font-semibold text-slate-900 dark:text-slate-100 hover:text-teal-700"
                    dir="ltr"
                  >
                    {activeWord.exampleEn}
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={loadingKey === 's6_sent'}
                      onClick={() => void playSpeech(activeWord.exampleEn, { key: 's6_sent', rate: 1 })}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 dark:text-teal-400"
                    >
                      {loadingKey === 's6_sent' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                      <span>{t.listenWord}</span>
                    </button>
                    <button
                      type="button"
                      disabled={loadingKey === 's6_sent_slow'}
                      onClick={() => void playSpeech(activeWord.exampleEn, { key: 's6_sent_slow', rate: 0.72 })}
                      className="text-xs font-medium text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1"
                    >
                      {t.listenSlow}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">{activeWord.exampleAr}</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleToggleMic}
                  disabled={evaluatingSpeech}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors ${
                    isRecording
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'bg-teal-700 text-white hover:bg-teal-800'
                  }`}
                >
                  {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>
                    {isRecording
                      ? lang === 'ar' ? 'إيقاف وتقييم النطق' : 'Stop & Score'
                      : evaluatingSpeech
                        ? lang === 'ar' ? 'جارٍ التقييم...' : 'Scoring...'
                        : lang === 'ar' ? 'سجّل نطقك' : 'Record Pronunciation'}
                  </span>
                </button>
              </div>

              {micError && (
                <p className="text-xs text-amber-700 dark:text-amber-400">{micError}</p>
              )}

              {/* Accessible text fallback when no mic is attached */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <label className="block text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'ar'
                    ? 'أو أدخل النص المنطوق للتحقق السريع (عند عدم توفر ميكروفون):'
                    : 'Or test pronunciation scoring with transcript input:'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={manualSpeechInput}
                    onChange={(e) => setManualSpeechInput(e.target.value)}
                    placeholder={activeWord.exampleEn}
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const res = evaluatePronunciationTranscript(activeWord.exampleEn, manualSpeechInput);
                      setPronResult(res);
                      setStagePassed(res.passed);
                      if (!res.passed) recordMistake(activeWord);
                    }}
                    className="px-4 py-2 text-sm font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg"
                  >
                    {t.checkAnswer}
                  </button>
                </div>
              </div>

              {pronResult && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {lang === 'ar' ? pronResult.feedbackAr : pronResult.feedbackEn}
                    </span>
                    <span className="text-sm font-mono-tabular font-bold text-teal-700 dark:text-teal-400">
                      {pronResult.score}%
                    </span>
                  </div>
                  {pronResult.missedWords.length > 0 && (
                    <p className="text-xs text-rose-600 dark:text-rose-400" dir="ltr">
                      Missed / unclear: {pronResult.missedWords.concat(pronResult.unclearWords).join(', ')}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Stage 7: Review & Stars */}
          {stage === 7 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-amber-500">
                {Array.from({ length: computeWordStars(mistakesInSession) }).map((_, i) => (
                  <Star key={i} className="w-6 h-6 fill-current" />
                ))}
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300">
                {mistakesInSession === 0
                  ? lang === 'ar'
                    ? `أتممت كلمة "${activeWord.word}" بدون أي أخطاء!`
                    : `You mastered "${activeWord.word}" with zero mistakes!`
                  : lang === 'ar'
                    ? `أتممت التدريب مع ${mistakesInSession} أخطاء، وتمت إضافتها لقائمة المراجعة.`
                    : `Lesson complete with ${mistakesInSession} mistake(s). Added to your spaced review queue.`}
              </p>
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-sm space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100" dir="ltr">
                  {activeWord.word} — {activeWord.translationAr}
                </div>
                <div className="text-slate-600 dark:text-slate-400" dir="ltr">{activeWord.exampleEn}</div>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`flex items-center gap-2 text-sm font-medium ${
                feedback.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {feedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
              {lang === 'ar' ? `الأخطاء في الجلسة: ${mistakesInSession}` : `Session mistakes: ${mistakesInSession}`}
            </div>
            {stage < 7 ? (
              <button
                type="button"
                disabled={stage > 1 && !stagePassed}
                onClick={() => advanceStage(activeWord)}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors"
              >
                {t.nextStage}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => completeLesson(activeWord)}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors"
              >
                {t.finishLesson}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const filteredWords = words.filter((w) => {
    if (levelFilter !== 'ALL' && w.level !== levelFilter) return false;
    const p = progressMap[w.id];
    if (modeFilter === 'saved' && !p?.saved) return false;
    if (modeFilter === 'review' && !p?.needsReview) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.learnTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {lang === 'ar'
              ? '7 مراحل تدريبية لكل كلمة: المراجعة، الإملاء، الاستماع، الجمل، والنطق.'
              : '7 progressive stages per word: review, guided typing, listening, sentence building, and speaking.'}
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setModeFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              modeFilter === 'all'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.allLevels}
          </button>
          <button
            type="button"
            onClick={() => setModeFilter('saved')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              modeFilter === 'saved'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.savedFilter}
          </button>
          <button
            type="button"
            onClick={() => setModeFilter('review')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              modeFilter === 'review'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {t.reviewFilter}
          </button>
        </div>
      </div>

      {/* CEFR Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setLevelFilter('ALL')}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            levelFilter === 'ALL'
              ? 'bg-teal-700 text-white border-teal-700'
              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
          }`}
        >
          {t.allLevels}
        </button>
        {CEFR_LEVELS.map((lvl) => (
          <button
            key={lvl.code}
            type="button"
            onClick={() => setLevelFilter(lvl.code)}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              levelFilter === lvl.code
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            {lvl.code} · {lang === 'ar' ? lvl.labelAr : lvl.labelEn}
          </button>
        ))}
      </div>

      {/* Vocabulary Grid */}
      {filteredWords.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          {lang === 'ar' ? 'لا توجد كلمات مطابقة لهذا التصنيف حاليًا.' : 'No vocabulary words match this filter yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredWords.map((w) => {
            const prog = progressMap[w.id];
            return (
              <div
                key={w.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {w.level} · {lang === 'ar' ? w.chapterTitleAr : w.chapterTitleEn}
                    </span>
                    <button
                      type="button"
                      aria-label={`Save ${w.word}`}
                      onClick={() => toggleSave(w)}
                      className={prog?.saved ? 'text-amber-500' : 'text-slate-400 hover:text-slate-600'}
                    >
                      <Bookmark className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-50" dir="ltr">
                      {w.word}
                    </h3>
                    <span className="text-base font-semibold text-teal-700 dark:text-teal-400">
                      {w.translationAr}
                    </span>
                  </div>

                  <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-2" dir="ltr">
                    {w.definitionEn}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                    {prog?.completed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{prog.stars}★</span>
                      </span>
                    ) : (
                      <span>{lang === 'ar' ? '7 مراحل' : '7 stages'}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label={`Listen to ${w.word}`}
                      disabled={loadingKey === `card_${w.id}`}
                      onClick={() => void playSpeech(w.word, { key: `card_${w.id}`, rate: 1 })}
                      className={`p-2 rounded-lg border transition-colors ${
                        playingKey === `card_${w.id}`
                          ? 'border-teal-600 bg-teal-50 text-teal-700 dark:bg-teal-950/40 dark:text-teal-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {loadingKey === `card_${w.id}` ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openWordLesson(w)}
                      className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      {t.startWordLesson}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
