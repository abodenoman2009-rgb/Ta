import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  CefrLevel,
  CommunityComment,
  CommunityPost,
  ModerationReport,
  ThemeMode,
  UiLanguage,
  UserProfile,
  VocabWord,
  WordProgress,
} from '../domain/types';

function tsToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return typeof val === 'string' ? val : new Date().toISOString();
}

export const ADMIN_EMAIL = 'abodenoman2009@gmail.com';

const CURRICULUM_CACHE_KEY = 'lisan_cache_curriculum_v1';
const POSTS_CACHE_KEY = 'lisan_cache_posts_v1';
const CURRICULUM_TTL_MS = 5 * 60_000;
const POSTS_TTL_MS = 60_000;

function readSessionCache<T>(key: string, ttlMs: number): T | null {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt: number; data: T };
    if (Date.now() - parsed.savedAt > ttlMs) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

function writeSessionCache<T>(key: string, data: T): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // ignore quota errors
  }
}

function invalidateSessionCache(key: string): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export async function loadOrCreateUserProfile(
  user: User,
  defaults: { uiLanguage: UiLanguage; theme: ThemeMode }
): Promise<{ profile: UserProfile; uiLanguage: UiLanguage; theme: ThemeMode }> {
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;

  let pubData: Record<string, unknown> | null = null;
  let privData: Record<string, unknown> | null = null;

  try {
    const pubSnap = await getDoc(doc(db, 'users', user.uid));
    if (pubSnap.exists()) {
      pubData = pubSnap.data();
    } else {
      const initialPub = {
        uid: user.uid,
        displayName: (user.displayName || 'Learner').slice(0, 80),
        photoUrl: user.photoURL || '',
        level: 'A1',
        nativeLanguage: 'Arabic',
        dailyGoalMinutes: 10,
        streakDays: 1,
        learnedWordsCount: 0,
        planTier: 'free',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', user.uid), initialPub);
      pubData = initialPub;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, publicPath);
  }

  try {
    const privSnap = await getDoc(doc(db, 'users', user.uid, 'private', 'info'));
    if (privSnap.exists()) {
      privData = privSnap.data();
    } else {
      const initialPriv = {
        uid: user.uid,
        email: user.email || '',
        uiLanguage: defaults.uiLanguage,
        theme: defaults.theme,
        aiMessagesUsedToday: 0,
        videoImportsUsedToday: 0,
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', user.uid, 'private', 'info'), initialPriv);
      privData = initialPriv;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, privatePath);
  }

  const isAdmin = Boolean(user.emailVerified && user.email === ADMIN_EMAIL);

  return {
    profile: {
      uid: user.uid,
      displayName: String(pubData?.displayName || user.displayName || 'Learner'),
      email: user.email || undefined,
      photoUrl: String(pubData?.photoUrl || user.photoURL || ''),
      level: (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(String(pubData?.level))
        ? pubData?.level
        : 'A1') as CefrLevel,
      nativeLanguage: String(pubData?.nativeLanguage || 'Arabic'),
      dailyGoalMinutes: ([5, 10, 15].includes(Number(pubData?.dailyGoalMinutes))
        ? Number(pubData?.dailyGoalMinutes)
        : 10) as 5 | 10 | 15,
      minutesStudiedToday: 0,
      streakDays: Number(pubData?.streakDays || 1),
      learnedWordsCount: Number(pubData?.learnedWordsCount || 0),
      planTier: pubData?.planTier === 'pro' ? 'pro' : 'free',
      aiMessagesUsedToday: Number(privData?.aiMessagesUsedToday || 0),
      videoImportsUsedToday: Number(privData?.videoImportsUsedToday || 0),
      isAdmin,
    },
    uiLanguage: privData?.uiLanguage === 'en' ? 'en' : 'ar',
    theme: privData?.theme === 'dark' ? 'dark' : 'light',
  };
}

export async function updateUserPublicFields(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'level' | 'nativeLanguage' | 'dailyGoalMinutes' | 'streakDays' | 'learnedWordsCount'>>
) {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUserPrivateFields(
  uid: string,
  updates: Partial<{ uiLanguage: UiLanguage; theme: ThemeMode; aiMessagesUsedToday: number; videoImportsUsedToday: number }>
) {
  const path = `users/${uid}/private/info`;
  try {
    await updateDoc(doc(db, 'users', uid, 'private', 'info'), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchWordProgressMap(uid: string): Promise<Record<string, WordProgress>> {
  const path = `users/${uid}/progress`;
  try {
    const q = query(collection(db, 'users', uid, 'progress'), where('uid', '==', uid));
    const snap = await getDocs(q);
    const map: Record<string, WordProgress> = {};
    for (const d of snap.docs) {
      const data = d.data();
      map[d.id] = {
        wordId: d.id,
        highestStage: Number(data.highestStage || 1),
        completed: Boolean(data.completed),
        stars: Number(data.stars || 0),
        mistakesCount: Number(data.mistakesCount || 0),
        saved: Boolean(data.saved),
        needsReview: Boolean(data.needsReview),
        updatedAt: tsToIso(data.updatedAt),
      };
    }
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertWordProgress(uid: string, progress: WordProgress) {
  const path = `users/${uid}/progress/${progress.wordId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'progress', progress.wordId), {
      uid,
      wordId: progress.wordId,
      highestStage: progress.highestStage,
      completed: progress.completed,
      stars: progress.stars,
      mistakesCount: progress.mistakesCount,
      saved: progress.saved,
      needsReview: progress.needsReview,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchPublishedCurriculumWords(): Promise<VocabWord[]> {
  const cached = readSessionCache<VocabWord[]>(CURRICULUM_CACHE_KEY, CURRICULUM_TTL_MS);
  if (cached) return cached;

  const path = 'curriculum_words';
  try {
    const q = query(collection(db, 'curriculum_words'), where('published', '==', true), limit(100));
    const snap = await getDocs(q);
    const words = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        word: String(data.word),
        ipa: String(data.ipa || ''),
        level: data.level as CefrLevel,
        chapterId: String(data.chapterId),
        chapterTitleEn: String(data.chapterTitleEn),
        chapterTitleAr: String(data.chapterTitleAr),
        translationAr: String(data.translationAr),
        definitionEn: String(data.definitionEn),
        exampleEn: String(data.exampleEn),
        exampleAr: String(data.exampleAr),
        published: Boolean(data.published),
      };
    });
    writeSessionCache(CURRICULUM_CACHE_KEY, words);
    return words;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCurriculumWordAdmin(word: Omit<VocabWord, 'imageUrl' | 'accentTone'>) {
  const path = `curriculum_words/${word.id}`;
  try {
    await setDoc(doc(db, 'curriculum_words', word.id), {
      id: word.id,
      word: word.word.slice(0, 80),
      ipa: word.ipa.slice(0, 80),
      level: word.level,
      chapterId: word.chapterId.slice(0, 64),
      chapterTitleEn: word.chapterTitleEn.slice(0, 100),
      chapterTitleAr: word.chapterTitleAr.slice(0, 100),
      translationAr: word.translationAr.slice(0, 160),
      definitionEn: word.definitionEn.slice(0, 300),
      exampleEn: word.exampleEn.slice(0, 300),
      exampleAr: word.exampleAr.slice(0, 300),
      published: word.published,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    invalidateSessionCache(CURRICULUM_CACHE_KEY);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchPublicCommunityPosts(): Promise<CommunityPost[]> {
  const cached = readSessionCache<CommunityPost[]>(POSTS_CACHE_KEY, POSTS_TTL_MS);
  if (cached) return cached;

  const path = 'community_posts';
  try {
    const q = query(
      collection(db, 'community_posts'),
      where('visibility', '==', 'public'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    const posts = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        authorUid: String(data.authorUid),
        authorName: String(data.authorName),
        authorLevel: data.authorLevel as CefrLevel,
        content: String(data.content),
        visibility: 'public' as const,
        likesCount: Number(data.likesCount || 0),
        commentsCount: Number(data.commentsCount || 0),
        createdAt: tsToIso(data.createdAt),
      };
    });
    writeSessionCache(POSTS_CACHE_KEY, posts);
    return posts;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCommunityPostDoc(post: {
  id: string;
  authorUid: string;
  authorName: string;
  authorLevel: CefrLevel;
  content: string;
}) {
  const path = `community_posts/${post.id}`;
  try {
    await setDoc(doc(db, 'community_posts', post.id), {
      id: post.id,
      authorUid: post.authorUid,
      authorName: post.authorName.slice(0, 80),
      authorLevel: post.authorLevel,
      content: post.content.slice(0, 1000),
      visibility: 'public',
      likesCount: 0,
      commentsCount: 0,
      createdAt: serverTimestamp(),
    });
    invalidateSessionCache(POSTS_CACHE_KEY);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function addCommunityCommentAtomic(comment: {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  content: string;
  currentCommentsCount: number;
}) {
  const path = `community_posts/${comment.postId}/comments/${comment.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'community_posts', comment.postId, 'comments', comment.id), {
      id: comment.id,
      postId: comment.postId,
      authorUid: comment.authorUid,
      authorName: comment.authorName.slice(0, 80),
      content: comment.content.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'community_posts', comment.postId), {
      commentsCount: comment.currentCommentsCount + 1,
    });
    await batch.commit();
    invalidateSessionCache(POSTS_CACHE_KEY);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchPostComments(postId: string): Promise<CommunityComment[]> {
  const path = `community_posts/${postId}/comments`;
  try {
    const q = query(
      collection(db, 'community_posts', postId, 'comments'),
      where('postId', '==', postId),
      orderBy('createdAt', 'asc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        postId: String(data.postId),
        authorUid: String(data.authorUid),
        authorName: String(data.authorName),
        content: String(data.content),
        createdAt: tsToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function toggleLikePostDoc(postId: string, nextCount: number) {
  const path = `community_posts/${postId}`;
  try {
    await updateDoc(doc(db, 'community_posts', postId), {
      likesCount: nextCount,
    });
    invalidateSessionCache(POSTS_CACHE_KEY);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createReportDoc(report: {
  id: string;
  reporterUid: string;
  targetType: 'post' | 'user' | 'comment';
  targetId: string;
  reason: string;
}) {
  const path = `reports/${report.id}`;
  try {
    await setDoc(doc(db, 'reports', report.id), {
      ...report,
      reason: report.reason.slice(0, 400),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchReportsAdmin(): Promise<ModerationReport[]> {
  const path = 'reports';
  try {
    const q = query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        reporterUid: String(data.reporterUid),
        targetType: data.targetType as 'post' | 'user' | 'comment',
        targetId: String(data.targetId),
        reason: String(data.reason),
        status: data.status as 'open' | 'resolved' | 'dismissed',
        createdAt: tsToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateReportStatusAdmin(reportId: string, status: 'resolved' | 'dismissed') {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
