import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Link2,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { CEFR_LEVELS } from '../domain/curriculum';
import { UI_COPY } from '../domain/i18n';
import {
  evaluatePronunciationTranscript,
  evaluateSentenceDictation,
  type PronunciationEvaluation,
  type SentenceDictationEvaluation,
} from '../domain/learningEngine';
import {
  preloadSpeech,
  speakEnglish,
  stopSpeaking,
  useSpeechPlayer,
  useVoiceRecorder,
  type RecordedClip,
} from '../services/audioClient';
import type { CefrLevel, UiLanguage, VideoLesson } from '../domain/types';

interface VideoShadowingStudioProps {
  lang: UiLanguage;
  videos: VideoLesson[];
  selectedVideo: VideoLesson | null;
  onSelectVideo: (video: VideoLesson | null) => void;
  onAddVideo: (video: VideoLesson) => void;
}

type PlayerMode = 'listen' | 'shadow' | 'type';

export function VideoShadowingStudio({
  lang,
  videos,
  selectedVideo,
  onSelectVideo,
  onAddVideo,
}: VideoShadowingStudioProps) {
  const t = UI_COPY[lang];
  const [levelFilter, setLevelFilter] = useState<'ALL' | CefrLevel>('ALL');
  const [showImport, setShowImport] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importLines, setImportLines] = useState('');
  const [importLevel, setImportLevel] = useState<CefrLevel>('B1');
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Active player state
  const activeVideo = selectedVideo || videos[0];
  const [mode, setMode] = useState<PlayerMode>('listen');
  const [sentenceIdx, setSentenceIdx] = useState(0);
  const [speed, setSpeed] = useState<number>(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);
  const timerRef = useRef<number | null>(null);

  // Shadow & Type state
  const [lastClip, setLastClip] = useState<RecordedClip | null>(null);
  const [shadowTranscript, setShadowTranscript] = useState('');
  const [shadowScore, setShadowScore] = useState<PronunciationEvaluation | null>(null);
  const [typeInput, setTypeInput] = useState('');
  const [typeResult, setTypeResult] = useState<SentenceDictationEvaluation | null>(null);

  const { isRecording, micError, startRecording, stopRecording } = useVoiceRecorder();
  const { loadingKey } = useSpeechPlayer();

  useEffect(() => {
    setSentenceIdx(0);
    setActiveWordIdx(-1);
    setIsPlaying(false);
    setShadowScore(null);
    setTypeInput('');
    setTypeResult(null);
    if (activeVideo?.sentences?.length) {
      void preloadSpeech(activeVideo.sentences.slice(0, 3).map((s) => s.english));
    }
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      stopSpeaking();
    };
  }, [activeVideo?.id]);

  // Preload upcoming sentence cleanly as learner steps through sentences
  useEffect(() => {
    if (!activeVideo?.sentences) return;
    const upcoming = activeVideo.sentences
      .slice(sentenceIdx, sentenceIdx + 2)
      .map((s) => s.english);
    void preloadSpeech(upcoming);
  }, [activeVideo?.id, sentenceIdx]);

  function stopPlaybackTimer() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    stopSpeaking();
    setIsPlaying(false);
    setActiveWordIdx(-1);
  }

  async function playCurrentSentence() {
    if (!activeVideo) return;
    const sentence = activeVideo.sentences[sentenceIdx];
    if (!sentence) return;

    if (isPlaying) {
      stopPlaybackTimer();
      return;
    }

    setIsPlaying(true);
    setActiveWordIdx(0);
    const wordsCount = Math.max(1, sentence.words.length);
    const estDurationMs = ((sentence.end - sentence.start) * 1000) / speed;
    const wordIntervalMs = Math.max(180, Math.round(estDurationMs / wordsCount));

    let idx = 0;
    timerRef.current = window.setInterval(() => {
      idx += 1;
      if (idx < wordsCount) {
        setActiveWordIdx(idx);
      } else if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }, wordIntervalMs);

    await speakEnglish(sentence.english, {
      rate: speed,
      preferCloudTts: true,
      key: `vid_play_${sentence.id}`,
    });
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsPlaying(false);
    setActiveWordIdx(-1);
  }

  function changeSentence(nextIdx: number) {
    if (!activeVideo) return;
    stopPlaybackTimer();
    const clamped = Math.max(0, Math.min(activeVideo.sentences.length - 1, nextIdx));
    setSentenceIdx(clamped);
    setShadowScore(null);
    setTypeInput('');
    setTypeResult(null);
    setLastClip(null);
  }

  async function handleShadowMic() {
    const sentence = activeVideo?.sentences[sentenceIdx];
    if (!sentence) return;
    if (isRecording) {
      const clip = await stopRecording();
      if (clip) {
        setLastClip(clip);
        const res = await fetch('/api/speech/evaluate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetSentence: sentence.english,
            transcript: clip.transcript || shadowTranscript,
            base64Audio: clip.transcript ? undefined : clip.base64Audio,
            mimeType: clip.mimeType,
          }),
        });
        if (res.ok) {
          setShadowScore((await res.json()) as PronunciationEvaluation);
        }
      }
    } else {
      await startRecording();
    }
  }

  async function handleImportVideo(e: React.FormEvent) {
    e.preventDefault();
    setImportError(null);
    setImportLoading(true);
    try {
      const res = await fetch('/api/videos/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          youtubeUrl: importUrl,
          transcriptLines: importLines,
          level: importLevel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setImportError(data.error || 'Import failed.');
        return;
      }
      onAddVideo(data as VideoLesson);
      onSelectVideo(data as VideoLesson);
      setShowImport(false);
      setImportUrl('');
      setImportLines('');
    } catch {
      setImportError('Network error while importing video.');
    } finally {
      setImportLoading(false);
    }
  }

  const currentSentence = activeVideo?.sentences[sentenceIdx];
  const filteredVideos = videos.filter((v) => levelFilter === 'ALL' || v.level === levelFilter);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{t.videosTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {lang === 'ar'
              ? 'استمع للجملة مع تمييز الكلمات، ثم كررها بصوتك أو اكتبها إملائيًا.'
              : 'Follow synchronized word highlights, shadow with voice scoring, or test dictation.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowImport(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Link2 className="w-4 h-4" />
          <span>{t.importYoutube}</span>
        </button>
      </div>

      {/* Main Shadowing Player */}
      {activeVideo && currentSentence && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {/* Left/Top Stage: Video + Synchronized Subtitles */}
          <div className="lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-slate-800">
            <div className="relative aspect-video bg-slate-950 overflow-hidden">
              {activeVideo.youtubeId ? (
                <iframe
                  title={activeVideo.title}
                  src={`https://www.youtube.com/embed/${activeVideo.youtubeId}?enablejsapi=1`}
                  className="w-full h-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <>
                  {activeVideo.thumbnailUrl && (
                    <img
                      src={activeVideo.thumbnailUrl}
                      alt={activeVideo.title}
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-65"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/45 to-transparent flex flex-col justify-between p-6">
                    <div className="flex items-center justify-between text-xs text-slate-200 font-mono-tabular">
                      <span>{activeVideo.level} · {lang === 'ar' ? activeVideo.topicAr : activeVideo.topic}</span>
                      <span>{sentenceIdx + 1} / {activeVideo.sentences.length}</span>
                    </div>
                    <div className="space-y-2 text-center">
                      {mode === 'type' ? (
                        <p className="text-sm text-slate-300">
                          {lang === 'ar'
                            ? 'النص الإنجليزي مخفي في وضع الإملاء — استمع واكتب ما تسمعه.'
                            : 'English captions hidden in Type Mode — listen and dictate below.'}
                        </p>
                      ) : (
                        <div className="flex flex-wrap justify-center gap-x-2 gap-y-1 text-xl sm:text-2xl font-bold text-white" dir="ltr">
                          {currentSentence.words.map((w, i) => (
                            <span
                              key={`${w.text}_${i}`}
                              className={`transition-colors ${
                                i === activeWordIdx ? 'text-teal-300 underline decoration-2 underline-offset-4' : 'text-white'
                              }`}
                            >
                              {w.text}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-sm sm:text-base text-slate-200">{currentSentence.arabic}</p>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Playback Toolbar */}
            <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-900/80">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous sentence"
                  disabled={sentenceIdx === 0}
                  onClick={() => changeSentence(sentenceIdx - 1)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={playCurrentSentence}
                  disabled={loadingKey === `vid_play_${currentSentence.id}`}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg disabled:opacity-75"
                >
                  {loadingKey === `vid_play_${currentSentence.id}` ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="w-4 h-4" />
                  ) : (
                    <Play className="w-4 h-4" />
                  )}
                  <span>
                    {loadingKey === `vid_play_${currentSentence.id}`
                      ? t.loadingAudio
                      : isPlaying
                        ? lang === 'ar'
                          ? 'إيقاف'
                          : 'Pause'
                        : lang === 'ar'
                          ? 'تشغيل الجملة'
                          : 'Play Sentence'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="Replay sentence"
                  onClick={() => {
                    stopPlaybackTimer();
                    playCurrentSentence();
                  }}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next sentence"
                  disabled={sentenceIdx >= activeVideo.sentences.length - 1}
                  onClick={() => changeSentence(sentenceIdx + 1)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-1 p-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                {[0.75, 1, 1.25].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSpeed(r)}
                    className={`px-2.5 py-1 text-xs font-mono-tabular rounded-md ${
                      speed === r
                        ? 'bg-teal-700 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {r}x
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Deck: Mode Switch + Interactive Exercise + Sentence List */}
          <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(['listen', 'shadow', 'type'] as PlayerMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`py-2 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      mode === m
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {m === 'listen' ? t.modeListen : m === 'shadow' ? t.modeShadow : t.modeType}
                  </button>
                ))}
              </div>

              {mode === 'listen' && (
                <div className="space-y-2 max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {activeVideo.sentences.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => changeSentence(idx)}
                      className={`w-full text-start py-2.5 px-3 rounded-lg transition-colors ${
                        idx === sentenceIdx
                          ? 'bg-teal-50 dark:bg-teal-950/40 text-teal-900 dark:text-teal-200'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="text-sm font-medium" dir="ltr">{s.english}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{s.arabic}</div>
                    </button>
                  ))}
                </div>
              )}

              {mode === 'shadow' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 space-y-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100" dir="ltr">
                      {currentSentence.english}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{currentSentence.arabic}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleShadowMic}
                      className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg text-white ${
                        isRecording ? 'bg-rose-600 hover:bg-rose-700' : 'bg-teal-700 hover:bg-teal-800'
                      }`}
                    >
                      {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      <span>
                        {isRecording
                          ? lang === 'ar' ? 'إيقاف وتقييم' : 'Stop & Score'
                          : lang === 'ar' ? 'كرر الجملة بصوتك' : 'Record Shadowing'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void speakEnglish(currentSentence.english, {
                          rate: speed,
                          preferCloudTts: true,
                          key: `vid_model_${currentSentence.id}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'الأصلي' : 'Model'}</span>
                    </button>
                  </div>

                  {micError && <p className="text-xs text-amber-700 dark:text-amber-400">{micError}</p>}

                  {lastClip?.objectUrl && (
                    <audio controls src={lastClip.objectUrl} className="w-full h-9" />
                  )}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={shadowTranscript}
                      onChange={(e) => setShadowTranscript(e.target.value)}
                      placeholder="Quick transcript test..."
                      className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShadowScore(evaluatePronunciationTranscript(currentSentence.english, shadowTranscript))}
                      className="px-3 py-2 text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg"
                    >
                      {t.checkAnswer}
                    </button>
                  </div>

                  {shadowScore && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-slate-800 dark:text-slate-200">
                          {lang === 'ar' ? shadowScore.feedbackAr : shadowScore.feedbackEn}
                        </span>
                        <span className="font-mono-tabular text-teal-700 dark:text-teal-400">{shadowScore.score}%</span>
                      </div>
                      {shadowScore.clearWords.length > 0 && (
                        <div className="text-xs text-emerald-700 dark:text-emerald-400" dir="ltr">
                          Clear: {shadowScore.clearWords.join(', ')}
                        </div>
                      )}
                      {shadowScore.missedWords.length > 0 && (
                        <div className="text-xs text-rose-600 dark:text-rose-400" dir="ltr">
                          Practice again: {shadowScore.missedWords.join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {mode === 'type' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {currentSentence.arabic}
                  </p>
                  <textarea
                    rows={3}
                    dir="ltr"
                    value={typeInput}
                    onChange={(e) => setTypeInput(e.target.value)}
                    placeholder="Type what you hear..."
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => setTypeResult(evaluateSentenceDictation(currentSentence.english, typeInput))}
                    className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    {t.checkAnswer}
                  </button>

                  {typeResult && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 space-y-2">
                      <div className="flex items-center justify-between text-xs font-mono-tabular">
                        <span className={typeResult.isPass ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                          {typeResult.isPass ? <CheckCircle2 className="inline w-3.5 h-3.5 me-1" /> : null}
                          {lang === 'ar' ? `الدقة ${typeResult.accuracy}%` : `Accuracy ${typeResult.accuracy}%`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5" dir="ltr">
                        {typeResult.tokens.map((tok, i) => (
                          <span
                            key={`${tok.word}_${i}`}
                            className={`text-xs font-medium ${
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
            </div>
          </div>
        </section>
      )}

      {/* Video Library */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLevelFilter('ALL')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
              levelFilter === 'ALL'
                ? 'bg-teal-700 text-white border-teal-700'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            {t.allLevels}
          </button>
          {CEFR_LEVELS.map((l) => (
            <button
              key={l.code}
              type="button"
              onClick={() => setLevelFilter(l.code)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                levelFilter === l.code
                  ? 'bg-teal-700 text-white border-teal-700'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
              }`}
            >
              {l.code}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {filteredVideos.map((vid) => (
            <button
              key={vid.id}
              type="button"
              onClick={() => onSelectVideo(vid)}
              className={`text-start bg-white dark:bg-slate-900 border rounded-xl overflow-hidden transition-colors ${
                activeVideo?.id === vid.id
                  ? 'border-teal-600 ring-1 ring-teal-600'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="h-32 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                {vid.thumbnailUrl ? (
                  <img
                    src={vid.thumbnailUrl}
                    alt={vid.title}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs font-mono text-slate-500">
                    {vid.level} · {vid.topic}
                  </div>
                )}
              </div>
              <div className="p-4 space-y-1">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {vid.level} · {vid.durationSec}s · {lang === 'ar' ? vid.difficultyLabelAr : vid.difficultyLabel}
                </div>
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                  {lang === 'ar' ? vid.titleAr : vid.title}
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Import Video Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t.importYoutube}</h3>
              <button type="button" aria-label="Close modal" onClick={() => setShowImport(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleImportVideo} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'رابط YouTube عام (اختياري):' : 'Public YouTube URL (optional):'}
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'المستوى:' : 'CEFR Level:'}
                </label>
                <select
                  value={importLevel}
                  onChange={(e) => setImportLevel(e.target.value as CefrLevel)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  {CEFR_LEVELS.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.code} — {l.labelEn}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'ar'
                    ? 'جمل النص للتدريب (سطر لكل جملة، ويمكن إضافة | الترجمة العربية):'
                    : 'Transcript lines (one sentence per line, optional: English | Arabic):'}
                </label>
                <textarea
                  rows={4}
                  required
                  dir="ltr"
                  value={importLines}
                  onChange={(e) => setImportLines(e.target.value)}
                  placeholder={'Hello everyone, welcome back! | مرحبًا بالجميع، أهلاً بعودتكم!\nToday we practice natural speaking. | اليوم نتدرب على التحدث الطبيعي.'}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              {importError && <p className="text-xs text-rose-600 dark:text-rose-400">{importError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={importLoading}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50"
                >
                  {importLoading ? (lang === 'ar' ? 'جارٍ الاستيراد...' : 'Importing...') : (lang === 'ar' ? 'إضافة للمكتبة' : 'Add to Library')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
