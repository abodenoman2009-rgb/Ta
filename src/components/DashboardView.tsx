import { ArrowLeft, ArrowRight, BookOpen, Bot, Flame, Play, Sparkles, Star, Users } from 'lucide-react';
import { UI_COPY } from '../domain/i18n';
import { computeLevelProgress } from '../domain/learningEngine';
import type { AppView, UiLanguage, UserProfile, VideoLesson, VocabWord, WordProgress } from '../domain/types';

interface DashboardViewProps {
  lang: UiLanguage;
  profile: UserProfile;
  words: VocabWord[];
  videos: VideoLesson[];
  progressMap: Record<string, WordProgress>;
  onNavigate: (view: AppView) => void;
  onStartWord: (word: VocabWord) => void;
  onOpenVideo: (video: VideoLesson) => void;
}

export function DashboardView({
  lang,
  profile,
  words,
  videos,
  progressMap,
  onNavigate,
  onStartWord,
  onOpenVideo,
}: DashboardViewProps) {
  const t = UI_COPY[lang];
  const summary = computeLevelProgress(words, progressMap);
  const isRtl = lang === 'ar';
  const DirArrow = isRtl ? ArrowLeft : ArrowRight;

  // Find continue word (in progress) or suggested next word matching user's level
  const inProgressWord = words.find((w) => {
    const p = progressMap[w.id];
    return p && !p.completed;
  });
  const nextWord =
    words.find((w) => w.level === profile.level && !progressMap[w.id]?.completed) ||
    words.find((w) => !progressMap[w.id]?.completed) ||
    words[0];

  const reviewWords = words.filter((w) => progressMap[w.id]?.needsReview || progressMap[w.id]?.saved);
  const featuredVideo = videos.find((v) => v.level === profile.level) || videos[0];

  const goalPct = Math.min(100, Math.round((profile.minutesStudiedToday / profile.dailyGoalMinutes) * 100));

  return (
    <div className="space-y-8">
      {/* Hero Split Banner */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <div className="text-xs font-medium text-teal-700 dark:text-teal-400">
              <span>{profile.level}</span>
              <span aria-hidden="true"> · </span>
              <span>{lang === 'ar' ? `هدف اليوم ${profile.dailyGoalMinutes} دقائق` : `${profile.dailyGoalMinutes} min daily goal`}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50 leading-tight [text-wrap:balance]">
              {t.dashboardHeadline}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
              {t.dashboardSub}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {nextWord && (
              <button
                type="button"
                onClick={() => onStartWord(inProgressWord || nextWord)}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-4 h-4" />
                <span>{inProgressWord ? t.continueLesson : t.suggestedLesson}: { (inProgressWord || nextWord).word }</span>
                <DirArrow className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('ai-tutor')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>{t.startAiChat}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('practice')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4" />
              <span>{t.startLivePractice}</span>
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[220px] bg-slate-100 dark:bg-slate-800">
          <img
            src="/src/assets/images/hero_language_studio_1796243345134.jpg"
            alt="Modern sunlit study desk with notebook and headphones"
            decoding="async"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* 4-Column KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.currentLevel}</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-50">
              {profile.level}
            </span>
            <span className="text-xs font-mono-tabular text-teal-700 dark:text-teal-400">
              {summary.completionPercent}%
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.wordsLearned}</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-50">
              {summary.learnedCount}
            </span>
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              / {summary.totalWords}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.dayStreak}</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-50">
              {profile.streakDays}
            </span>
            <Flame className="w-5 h-5 text-amber-600 dark:text-amber-400" />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.dailyGoal}</div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono-tabular text-slate-900 dark:text-slate-50">
              {profile.minutesStudiedToday}/{profile.dailyGoalMinutes}m
            </span>
            <span className="text-xs font-mono-tabular text-emerald-700 dark:text-emerald-400">
              {goalPct}%
            </span>
          </div>
          <div className="mt-2 h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
            <div className="h-full bg-teal-600 rounded-full transition-all" style={{ width: `${goalPct}%` }} />
          </div>
        </div>
      </section>

      {/* Two-column Action Workspace: Video of the Day + Review Queue */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {featuredVideo && (
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
            <div className="p-6 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">{t.videoOfTheDay}</div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {lang === 'ar' ? featuredVideo.titleAr : featuredVideo.title}
                </h2>
              </div>
              <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {featuredVideo.level} · {featuredVideo.durationSec}s
              </div>
            </div>
            <div className="relative h-52 bg-slate-200 dark:bg-slate-800">
              {featuredVideo.thumbnailUrl && (
                <img
                  src={featuredVideo.thumbnailUrl}
                  alt={featuredVideo.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/30 to-transparent flex items-end p-6">
                <div className="flex items-center justify-between w-full gap-4">
                  <div className="text-white">
                    <p className="text-sm font-medium" dir="ltr">{featuredVideo.sentences[0]?.english}</p>
                    <p className="text-xs text-slate-200 mt-0.5" dir="rtl">{featuredVideo.sentences[0]?.arabic}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenVideo(featuredVideo)}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-white text-slate-900 text-sm font-semibold rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'ابدأ التقليد' : 'Practice'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                {t.wordsToReview}
              </h2>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                {reviewWords.length}
              </span>
            </div>

            {reviewWords.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Sparkles className="w-6 h-6 mx-auto text-teal-600 dark:text-teal-400" />
                <p className="text-sm text-slate-600 dark:text-slate-400">{t.noReviewWords}</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {reviewWords.slice(0, 4).map((w) => {
                  const prog = progressMap[w.id];
                  return (
                    <div key={w.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{w.word}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {w.translationAr} · {w.level}
                          {prog?.mistakesCount ? ` · ${prog.mistakesCount} ${lang === 'ar' ? 'أخطاء' : 'mistakes'}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onStartWord(w)}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap shrink-0"
                      >
                        {lang === 'ar' ? 'مراجعة' : 'Review'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Star className="w-3.5 h-3.5 text-amber-500" />
              <span className="font-mono-tabular">{summary.totalStars}</span>
              <span>{lang === 'ar' ? 'نجوم مكتسبة' : 'stars earned'}</span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('learn')}
              className="text-teal-700 dark:text-teal-400 font-medium hover:underline"
            >
              {lang === 'ar' ? 'عرض كل المستويات' : 'Browse all levels'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
