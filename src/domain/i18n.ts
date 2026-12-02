import type { UiLanguage } from './types';

export const UI_COPY: Record<
  UiLanguage,
  {
    brand: string;
    navDashboard: string;
    navLearn: string;
    navVideos: string;
    navAiTutor: string;
    navPractice: string;
    navCommunity: string;
    navProfile: string;
    navAdmin: string;
    signIn: string;
    signOut: string;
    dashboardHeadline: string;
    dashboardSub: string;
    currentLevel: string;
    wordsLearned: string;
    dayStreak: string;
    dailyGoal: string;
    overallProgress: string;
    continueLesson: string;
    suggestedLesson: string;
    videoOfTheDay: string;
    startAiChat: string;
    startLivePractice: string;
    wordsToReview: string;
    noReviewWords: string;
    learnTitle: string;
    allLevels: string;
    savedFilter: string;
    reviewFilter: string;
    startWordLesson: string;
    stageLabel: string;
    listenWord: string;
    listenSlow: string;
    autoRepeatLabel: string;
    loadingAudio: string;
    retryAudio: string;
    saveWord: string;
    savedWord: string;
    checkAnswer: string;
    nextStage: string;
    finishLesson: string;
    videosTitle: string;
    importYoutube: string;
    modeListen: string;
    modeShadow: string;
    modeType: string;
    aiTutorTitle: string;
    freeTalk: string;
    roleplayScenarios: string;
    sendMessage: string;
    practiceTitle: string;
    createRoom: string;
    communityTitle: string;
    publishPost: string;
    profileTitle: string;
    adminTitle: string;
  }
> = {
  ar: {
    brand: 'لسان · Lisan',
    navDashboard: 'الرئيسية',
    navLearn: 'المفردات',
    navVideos: 'الفيديوهات',
    navAiTutor: 'المعلم الذكي',
    navPractice: 'المحادثة',
    navCommunity: 'المجتمع',
    navProfile: 'حسابي',
    navAdmin: 'الإدارة',
    signIn: 'دخول بحساب Google',
    signOut: 'تسجيل الخروج',
    dashboardHeadline: 'مسارك اليومي لإتقان الإنجليزية',
    dashboardSub: 'تعلّم الكلمات بالاستماع والكتابة والنطق، ثم تدرب مع المعلم الذكي ومتعلمين حقيقيين.',
    currentLevel: 'المستوى الحالي',
    wordsLearned: 'كلمة متقنة',
    dayStreak: 'أيام متتالية',
    dailyGoal: 'الهدف اليومي',
    overallProgress: 'نسبة التقدم',
    continueLesson: 'متابعة الدرس',
    suggestedLesson: 'درس مقترح لك',
    videoOfTheDay: 'فيديو اليوم للتقليد',
    startAiChat: 'ابدأ محادثة مع الذكاء الاصطناعي',
    startLivePractice: 'ابدأ محادثة مع متعلم حقيقي',
    wordsToReview: 'كلمات تحتاج مراجعة',
    noReviewWords: 'لا توجد أخطاء متراكمة حاليًا. استمر في التقدم!',
    learnTitle: 'منهج المفردات من A1 إلى C2',
    allLevels: 'كل المستويات',
    savedFilter: 'المحفوظة',
    reviewFilter: 'المراجعة',
    startWordLesson: 'ابدأ التدريب',
    stageLabel: 'المرحلة',
    listenWord: 'استمع للنطق',
    listenSlow: 'استماع بطيء',
    autoRepeatLabel: 'التكرار التلقائي',
    loadingAudio: 'جارٍ التحميل...',
    retryAudio: 'تعذر الصوت — إعادة المحاولة',
    saveWord: 'حفظ للمراجعة',
    savedWord: 'محفوظة',
    checkAnswer: 'تحقق من الإجابة',
    nextStage: 'المرحلة التالية',
    finishLesson: 'إنهاء وحفظ التقدم',
    videosTitle: 'استوديو الفيديوهات والتقليد الصوتي',
    importYoutube: 'استيراد فيديو أو نص',
    modeListen: 'وضع الاستماع',
    modeShadow: 'وضع التقليد الصوتي',
    modeType: 'وضع الإملاء والكتابة',
    aiTutorTitle: 'المعلمة نورا — تدريب المحادثة بالذكاء الاصطناعي',
    freeTalk: 'محادثة حرة',
    roleplayScenarios: 'مواقف واقعية',
    sendMessage: 'إرسال',
    practiceTitle: 'غرف المحادثة الصوتية والمكالمات الحقيقية',
    createRoom: 'إنشاء غرفة جديدة',
    communityTitle: 'مجتمع متعلمي الإنجليزية',
    publishPost: 'نشر المشاركة',
    profileTitle: 'الملف الشخصي والباقة',
    adminTitle: 'لوحة إدارة المحتوى والبلاغات',
  },
  en: {
    brand: 'Lisan · لسان',
    navDashboard: 'Home',
    navLearn: 'Vocabulary',
    navVideos: 'Videos',
    navAiTutor: 'AI Tutor',
    navPractice: 'Live Rooms',
    navCommunity: 'Community',
    navProfile: 'Profile',
    navAdmin: 'Admin',
    signIn: 'Sign in with Google',
    signOut: 'Sign out',
    dashboardHeadline: 'Your daily path to fluent English',
    dashboardSub: 'Master words through listening, typing, and pronunciation, then speak with your AI tutor and real learners.',
    currentLevel: 'Current Level',
    wordsLearned: 'Words Learned',
    dayStreak: 'Day Streak',
    dailyGoal: 'Daily Goal',
    overallProgress: 'Overall Progress',
    continueLesson: 'Continue Lesson',
    suggestedLesson: 'Suggested Next Lesson',
    videoOfTheDay: 'Video of the Day',
    startAiChat: 'Start AI Tutor Chat',
    startLivePractice: 'Talk with Real Learners',
    wordsToReview: 'Words to Review',
    noReviewWords: 'No pending mistakes right now. Keep up the momentum!',
    learnTitle: 'A1 to C2 Vocabulary Curriculum',
    allLevels: 'All Levels',
    savedFilter: 'Saved',
    reviewFilter: 'Needs Review',
    startWordLesson: 'Start 7-Stage Lesson',
    stageLabel: 'Stage',
    listenWord: 'Listen',
    listenSlow: 'Slow',
    autoRepeatLabel: 'Auto-Repeat',
    loadingAudio: 'Loading...',
    retryAudio: 'Audio error — Retry',
    saveWord: 'Save Word',
    savedWord: 'Saved',
    checkAnswer: 'Check Answer',
    nextStage: 'Next Stage',
    finishLesson: 'Complete & Save',
    videosTitle: 'Video Shadowing Studio',
    importYoutube: 'Import Video / Subtitles',
    modeListen: 'Listen Mode',
    modeShadow: 'Shadow Mode',
    modeType: 'Type Mode',
    aiTutorTitle: 'Nora — AI English Conversation Tutor',
    freeTalk: 'Free Talk',
    roleplayScenarios: 'Roleplay Scenarios',
    sendMessage: 'Send',
    practiceTitle: 'Live Voice Rooms & Real-Time Chat',
    createRoom: 'Create Room',
    communityTitle: 'English Learners Community',
    publishPost: 'Publish Post',
    profileTitle: 'Learner Profile & Plan',
    adminTitle: 'Admin CMS & Moderation',
  },
};
