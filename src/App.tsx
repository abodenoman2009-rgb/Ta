import { lazy, Suspense, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  BookOpen,
  Bot,
  Globe,
  Home,
  Menu,
  MessageSquareHeart,
  Moon,
  Shield,
  Sun,
  User as UserIcon,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  SEED_COMMUNITY_POSTS,
  SEED_VIDEOS,
  SEED_VOCAB_WORDS,
} from './domain/curriculum';
import { UI_COPY } from './domain/i18n';
import { computeLevelProgress } from './domain/learningEngine';
import type {
  AppView,
  CommunityComment,
  CommunityPost,
  ModerationReport,
  ThemeMode,
  UiLanguage,
  UserProfile,
  VideoLesson,
  VocabWord,
  WordProgress,
} from './domain/types';
import { auth, googleAuthProvider } from './services/firebase';
import { stopSpeaking } from './services/audioClient';
import {
  addCommunityCommentAtomic,
  createCommunityPostDoc,
  createReportDoc,
  fetchPostComments,
  fetchPublicCommunityPosts,
  fetchPublishedCurriculumWords,
  fetchReportsAdmin,
  fetchWordProgressMap,
  loadOrCreateUserProfile,
  saveCurriculumWordAdmin,
  toggleLikePostDoc,
  updateReportStatusAdmin,
  updateUserPrivateFields,
  updateUserPublicFields,
  upsertWordProgress,
} from './services/firestoreSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DashboardView } from './components/DashboardView';

const loadVocabularyStudio = () =>
  import('./components/VocabularyStudio').then((m) => ({ default: m.VocabularyStudio }));
const loadVideoShadowingStudio = () =>
  import('./components/VideoShadowingStudio').then((m) => ({ default: m.VideoShadowingStudio }));
const loadAiTutorView = () =>
  import('./components/AiTutorView').then((m) => ({ default: m.AiTutorView }));
const loadLivePracticeView = () =>
  import('./components/LivePracticeView').then((m) => ({ default: m.LivePracticeView }));
const loadCommunityView = () =>
  import('./components/CommunityView').then((m) => ({ default: m.CommunityView }));
const loadProfileView = () =>
  import('./components/ProfileAndAdminView').then((m) => ({ default: m.ProfileView }));
const loadAdminView = () =>
  import('./components/ProfileAndAdminView').then((m) => ({ default: m.AdminView }));

const VocabularyStudio = lazy(loadVocabularyStudio);
const VideoShadowingStudio = lazy(loadVideoShadowingStudio);
const AiTutorView = lazy(loadAiTutorView);
const LivePracticeView = lazy(loadLivePracticeView);
const CommunityView = lazy(loadCommunityView);
const ProfileView = lazy(loadProfileView);
const AdminView = lazy(loadAdminView);

function prefetchViewChunk(target: AppView) {
  switch (target) {
    case 'learn':
      void loadVocabularyStudio();
      break;
    case 'videos':
      void loadVideoShadowingStudio();
      break;
    case 'ai-tutor':
      void loadAiTutorView();
      break;
    case 'practice':
      void loadLivePracticeView();
      break;
    case 'community':
      void loadCommunityView();
      break;
    case 'profile':
      void loadProfileView();
      break;
    case 'admin':
      void loadAdminView();
      break;
    default:
      break;
  }
}

const GUEST_PROFILE: UserProfile = {
  uid: 'guest_learner',
  displayName: 'Youssef Kareem',
  level: 'A1',
  nativeLanguage: 'Arabic',
  dailyGoalMinutes: 10,
  minutesStudiedToday: 4,
  streakDays: 3,
  learnedWordsCount: 0,
  planTier: 'free',
  aiMessagesUsedToday: 0,
  videoImportsUsedToday: 0,
  isAdmin: false,
};

function AppShell() {
  const [view, setView] = useState<AppView>('dashboard');
  const [lang, setLang] = useState<UiLanguage>('ar');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile>(GUEST_PROFILE);

  const [words, setWords] = useState<VocabWord[]>(SEED_VOCAB_WORDS);
  const [videos, setVideos] = useState<VideoLesson[]>(SEED_VIDEOS);
  const [progressMap, setProgressMap] = useState<Record<string, WordProgress>>({});
  const [activeWord, setActiveWord] = useState<VocabWord | null>(null);
  const [selectedVideo, setSelectedVideo] = useState<VideoLesson | null>(null);

  const [posts, setPosts] = useState<CommunityPost[]>(SEED_COMMUNITY_POSTS);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommunityComment[]>>({});
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [authBusy, setAuthBusy] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Sync HTML dir, lang, and dark mode class
  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Listen to Firebase Auth and hydrate persisted user + shared collections
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(GUEST_PROFILE);
        return;
      }

      try {
        const loaded = await loadOrCreateUserProfile(user, { uiLanguage: lang, theme });
        setProfile(loaded.profile);
        setLang(loaded.uiLanguage);
        setTheme(loaded.theme);

        const [prog, remoteWords, remotePosts] = await Promise.all([
          fetchWordProgressMap(user.uid),
          fetchPublishedCurriculumWords(),
          fetchPublicCommunityPosts(),
        ]);
        setProgressMap(prog);
        if (remoteWords.length > 0) {
          setWords((prev) => {
            const seen = new Set(prev.map((w) => w.id));
            return [...prev, ...remoteWords.filter((w) => !seen.has(w.id))];
          });
        }
        if (remotePosts.length > 0) {
          setPosts(remotePosts);
        }
        if (loaded.profile.isAdmin) {
          const rep = await fetchReportsAdmin();
          setReports(rep);
        }
      } catch (err) {
        console.error('Failed to hydrate Firestore user state:', err);
      }
    });
    return () => unsub();
  }, []);

  async function handleSignIn() {
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    await signOut(auth);
  }

  async function handleChangeLanguage(next: UiLanguage) {
    setLang(next);
    if (firebaseUser) {
      await updateUserPrivateFields(firebaseUser.uid, { uiLanguage: next });
    }
  }

  async function handleChangeTheme(next: ThemeMode) {
    setTheme(next);
    if (firebaseUser) {
      await updateUserPrivateFields(firebaseUser.uid, { theme: next });
    }
  }

  async function handleUpdateWordProgress(wordId: string, next: WordProgress) {
    const updatedMap = { ...progressMap, [wordId]: next };
    setProgressMap(updatedMap);
    const summary = computeLevelProgress(words, updatedMap);
    setProfile((p) => ({
      ...p,
      learnedWordsCount: summary.learnedCount,
      minutesStudiedToday: Math.min(60, p.minutesStudiedToday + (next.completed ? 2 : 0)),
    }));

    if (firebaseUser) {
      await upsertWordProgress(firebaseUser.uid, next);
      await updateUserPublicFields(firebaseUser.uid, {
        learnedWordsCount: summary.learnedCount,
      });
    }
  }

  async function handleUpdateProfile(updates: Partial<UserProfile>) {
    setProfile((prev) => ({ ...prev, ...updates }));
    if (firebaseUser) {
      await updateUserPublicFields(firebaseUser.uid, {
        displayName: updates.displayName,
        level: updates.level,
        nativeLanguage: updates.nativeLanguage,
        dailyGoalMinutes: updates.dailyGoalMinutes,
      });
    }
  }

  async function handleIncrementAiUsage() {
    const nextCount = profile.aiMessagesUsedToday + 1;
    setProfile((p) => ({ ...p, aiMessagesUsedToday: nextCount }));
    if (firebaseUser) {
      await updateUserPrivateFields(firebaseUser.uid, { aiMessagesUsedToday: nextCount });
    }
  }

  async function handleCreatePost(content: string) {
    const postId = `post_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const newPost: CommunityPost = {
      id: postId,
      authorUid: profile.uid,
      authorName: profile.displayName,
      authorLevel: profile.level,
      content,
      visibility: 'public',
      likesCount: 0,
      commentsCount: 0,
      createdAt: new Date().toISOString(),
    };
    setPosts((prev) => [newPost, ...prev]);
    if (firebaseUser) {
      await createCommunityPostDoc({
        id: postId,
        authorUid: firebaseUser.uid,
        authorName: profile.displayName,
        authorLevel: profile.level,
        content,
      });
    }
  }

  async function handleToggleLike(post: CommunityPost) {
    const delta = post.likedByMe ? -1 : 1;
    const nextLikes = Math.max(0, post.likesCount + delta);
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, likesCount: nextLikes, likedByMe: !p.likedByMe } : p
      )
    );
    if (firebaseUser && !post.id.startsWith('post_seed_')) {
      await toggleLikePostDoc(post.id, nextLikes);
    }
  }

  async function handleLoadComments(postId: string) {
    if (firebaseUser && !postId.startsWith('post_seed_')) {
      const list = await fetchPostComments(postId);
      setCommentsByPost((prev) => ({ ...prev, [postId]: list }));
    }
  }

  async function handleAddComment(postId: string, content: string) {
    const commentId = `cmt_${Date.now().toString(36)}`;
    const targetPost = posts.find((p) => p.id === postId);
    const currentCount = targetPost?.commentsCount ?? 0;
    const newComment: CommunityComment = {
      id: commentId,
      postId,
      authorUid: profile.uid,
      authorName: profile.displayName,
      content,
      createdAt: new Date().toISOString(),
    };
    setCommentsByPost((prev) => ({
      ...prev,
      [postId]: [...(prev[postId] || []), newComment],
    }));
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p))
    );
    if (firebaseUser && !postId.startsWith('post_seed_')) {
      await addCommunityCommentAtomic({
        id: commentId,
        postId,
        authorUid: firebaseUser.uid,
        authorName: profile.displayName,
        content,
        currentCommentsCount: currentCount,
      });
    }
  }

  async function handleReport(targetType: 'post' | 'user' | 'comment', targetId: string, reason: string) {
    const reportId = `rep_${Date.now().toString(36)}`;
    const rep: ModerationReport = {
      id: reportId,
      reporterUid: profile.uid,
      targetType,
      targetId,
      reason,
      status: 'open',
      createdAt: new Date().toISOString(),
    };
    setReports((prev) => [rep, ...prev]);
    if (firebaseUser) {
      await createReportDoc({
        id: reportId,
        reporterUid: firebaseUser.uid,
        targetType,
        targetId,
        reason,
      });
    }
  }

  const t = UI_COPY[lang];

  const navItems: { id: AppView; label: string; icon: typeof Home }[] = [
    { id: 'dashboard', label: t.navDashboard, icon: Home },
    { id: 'learn', label: t.navLearn, icon: BookOpen },
    { id: 'videos', label: t.navVideos, icon: Video },
    { id: 'ai-tutor', label: t.navAiTutor, icon: Bot },
    { id: 'practice', label: t.navPractice, icon: Users },
    { id: 'community', label: t.navCommunity, icon: MessageSquareHeart },
    { id: 'profile', label: t.navProfile, icon: UserIcon },
    { id: 'admin', label: t.navAdmin, icon: Shield },
  ];

  const mobileTabs = navItems.slice(0, 5);

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Workspace Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 z-30">
        <div className="h-16 px-6 flex items-center border-b border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-50 font-display whitespace-nowrap"
          >
            {t.brand}
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => prefetchViewChunk(item.id)}
                onFocus={() => prefetchViewChunk(item.id)}
                onClick={() => {
                  stopSpeaking();
                  setView(item.id);
                  if (item.id !== 'learn') setActiveWord(null);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleChangeLanguage(lang === 'ar' ? 'en' : 'ar')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
            <button
              type="button"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:ps-64 flex flex-col min-w-0">
        {/* Top Bar Contract: 1-row clean header */}
        <header className="sticky top-0 z-20 h-14 lg:h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className="lg:hidden text-base font-extrabold text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
            >
              {t.brand}
            </button>
            <span className="hidden lg:inline text-sm font-semibold text-slate-800 dark:text-slate-200 truncate">
              {navItems.find((i) => i.id === view)?.label}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex lg:hidden items-center gap-1.5">
              <button
                type="button"
                aria-label="More pages"
                onClick={() => setMobileMenuOpen((o) => !o)}
                className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
              <button
                type="button"
                aria-label="Toggle language"
                onClick={() => handleChangeLanguage(lang === 'ar' ? 'en' : 'ar')}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {lang === 'ar' ? 'EN' : 'AR'}
              </button>
              <button
                type="button"
                aria-label="Toggle theme"
                onClick={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
                className="p-1.5 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>

            {firebaseUser ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setView('profile')}
                  className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:underline whitespace-nowrap"
                >
                  {profile.displayName}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  {t.signOut}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {t.signIn}
              </button>
            )}
          </div>
        </header>

        {mobileMenuOpen && (
          <div className="lg:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap gap-2">
            {navItems.slice(5).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onTouchStart={() => prefetchViewChunk(item.id)}
                  onClick={() => {
                    stopSpeaking();
                    setView(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border ${
                    view === item.id
                      ? 'border-teal-600 text-teal-700 dark:text-teal-400 bg-teal-50 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          <Suspense
            fallback={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'جارٍ تحميل القسم...' : 'Loading section...'}
              </div>
            }
          >
            {view === 'dashboard' && (
              <DashboardView
                lang={lang}
                profile={profile}
                words={words}
                videos={videos}
                progressMap={progressMap}
                onNavigate={(next) => {
                  stopSpeaking();
                  setView(next);
                }}
                onStartWord={(w) => {
                  stopSpeaking();
                  setActiveWord(w);
                  setView('learn');
                }}
                onOpenVideo={(v) => {
                  stopSpeaking();
                  setSelectedVideo(v);
                  setView('videos');
                }}
              />
            )}

            {view === 'learn' && (
              <VocabularyStudio
                lang={lang}
                words={words}
                progressMap={progressMap}
                activeWord={activeWord}
                onSelectWord={setActiveWord}
                onUpdateProgress={handleUpdateWordProgress}
              />
            )}

            {view === 'videos' && (
              <VideoShadowingStudio
                lang={lang}
                videos={videos}
                selectedVideo={selectedVideo}
                onSelectVideo={setSelectedVideo}
                onAddVideo={(v) => {
                  setVideos((prev) => [v, ...prev]);
                  setProfile((p) => ({ ...p, videoImportsUsedToday: p.videoImportsUsedToday + 1 }));
                }}
              />
            )}

            {view === 'ai-tutor' && (
              <AiTutorView
                lang={lang}
                userLevel={profile.level}
                planTier={profile.planTier}
                messagesUsedToday={profile.aiMessagesUsedToday}
                onIncrementAiUsage={handleIncrementAiUsage}
              />
            )}

            {view === 'practice' && (
              <LivePracticeView
                lang={lang}
                profile={profile}
                onReportTarget={(type, id, reason) => handleReport(type, id, reason)}
              />
            )}

            {view === 'community' && (
              <CommunityView
                lang={lang}
                profile={profile}
                posts={posts}
                commentsByPost={commentsByPost}
                onCreatePost={handleCreatePost}
                onToggleLike={handleToggleLike}
                onLoadComments={handleLoadComments}
                onAddComment={handleAddComment}
                onReportPost={(id, reason) => handleReport('post', id, reason)}
              />
            )}

            {view === 'profile' && (
              <ProfileView
                lang={lang}
                theme={theme}
                profile={profile}
                isSignedIn={Boolean(firebaseUser)}
                onUpdateProfile={handleUpdateProfile}
                onChangeLanguage={handleChangeLanguage}
                onChangeTheme={handleChangeTheme}
              />
            )}

            {view === 'admin' && (
              <AdminView
                lang={lang}
                isAdmin={profile.isAdmin}
                words={words}
                reports={reports}
                onAddWord={async (w) => {
                  setWords((prev) => [w, ...prev]);
                  if (firebaseUser && profile.isAdmin) {
                    await saveCurriculumWordAdmin(w);
                  }
                }}
                onResolveReport={async (reportId, status) => {
                  setReports((prev) =>
                    prev.map((r) => (r.id === reportId ? { ...r, status } : r))
                  );
                  if (firebaseUser && profile.isAdmin) {
                    await updateReportStatusAdmin(reportId, status);
                  }
                }}
              />
            )}
          </Suspense>
        </main>

        {/* Mobile Fixed Bottom Tab Bar (<= 15% combined sticky height) */}
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center"
        >
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onTouchStart={() => prefetchViewChunk(item.id)}
                onClick={() => {
                  stopSpeaking();
                  setView(item.id);
                  if (item.id !== 'learn') setActiveWord(null);
                }}
                className={`flex flex-col items-center justify-center h-full gap-1 ${
                  active ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium truncate max-w-[64px]">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
