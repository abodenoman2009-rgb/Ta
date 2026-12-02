export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type UiLanguage = 'ar' | 'en';
export type ThemeMode = 'light' | 'dark';
export type PlanTier = 'free' | 'pro';
export type AppView =
  | 'dashboard'
  | 'learn'
  | 'videos'
  | 'ai-tutor'
  | 'practice'
  | 'community'
  | 'profile'
  | 'admin';

export interface VocabWord {
  id: string;
  word: string;
  ipa: string;
  level: CefrLevel;
  chapterId: string;
  chapterTitleEn: string;
  chapterTitleAr: string;
  translationAr: string;
  definitionEn: string;
  exampleEn: string;
  exampleAr: string;
  imageUrl?: string;
  accentTone?: string;
  published: boolean;
}

export interface WordProgress {
  wordId: string;
  highestStage: number; // 1..7
  completed: boolean;
  stars: number; // 0..3
  mistakesCount: number;
  saved: boolean;
  needsReview: boolean;
  updatedAt: string;
}

export interface WordTiming {
  text: string;
  start: number;
  end: number;
}

export interface VideoSentence {
  id: string;
  start: number;
  end: number;
  english: string;
  arabic: string;
  words: WordTiming[];
}

export interface VideoLesson {
  id: string;
  title: string;
  titleAr: string;
  level: CefrLevel;
  topic: string;
  topicAr: string;
  durationSec: number;
  difficultyLabel: string;
  difficultyLabelAr: string;
  sourceType: 'curated' | 'youtube' | 'custom';
  youtubeId?: string;
  thumbnailUrl?: string;
  sentences: VideoSentence[];
}

export interface AiScenario {
  id: string;
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
  recommendedLevel: CefrLevel;
  openingPrompt: string;
  roleLabelEn: string;
  roleLabelAr: string;
}

export interface AiChatMessage {
  id: string;
  sender: 'user' | 'tutor';
  text: string;
  correction?: string;
  explanationAr?: string;
  createdAt: string;
}

export interface AiSession {
  id: string;
  mode: 'free_talk' | 'roleplay';
  scenarioId?: string;
  level: CefrLevel;
  title: string;
  messages: AiChatMessage[];
  summary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PracticeParticipant {
  clientId: string;
  displayName: string;
  level: CefrLevel;
  muted: boolean;
}

export interface PracticeRoom {
  id: string;
  title: string;
  topic: string;
  level: CefrLevel;
  maxParticipants: number;
  hostClientId: string;
  participants: PracticeParticipant[];
  createdAt: string;
}

export interface RoomChatMessage {
  id: string;
  roomId: string;
  senderClientId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface DirectPeerMessage {
  id: string;
  fromId: string;
  fromName: string;
  toId: string;
  text: string;
  createdAt: string;
}

export interface CommunityPost {
  id: string;
  authorUid: string;
  authorName: string;
  authorLevel: CefrLevel;
  content: string;
  audioTranscript?: string;
  visibility: 'public';
  likesCount: number;
  commentsCount: number;
  likedByMe?: boolean;
  createdAt: string;
}

export interface CommunityComment {
  id: string;
  postId: string;
  authorUid: string;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface ModerationReport {
  id: string;
  reporterUid: string;
  targetType: 'post' | 'user' | 'comment';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email?: string;
  photoUrl?: string;
  level: CefrLevel;
  nativeLanguage: string;
  dailyGoalMinutes: 5 | 10 | 15;
  minutesStudiedToday: number;
  streakDays: number;
  learnedWordsCount: number;
  planTier: PlanTier;
  aiMessagesUsedToday: number;
  videoImportsUsedToday: number;
  isAdmin: boolean;
}
