import type { CefrLevel, VocabWord, WordProgress } from './types';

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getHintMask(word: string, revealedCount: number): string {
  const clean = word.trim();
  const count = Math.max(1, Math.min(clean.length, revealedCount));
  return clean
    .split('')
    .map((ch, idx) => (idx < count || ch === ' ' ? ch : '_'))
    .join(' ');
}

export interface WordTypingEvaluation {
  isMatch: boolean;
  normalizedExpected: string;
  normalizedAttempt: string;
}

export function evaluateWordTyping(target: string, attempt: string): WordTypingEvaluation {
  const normalizedExpected = normalizeText(target);
  const normalizedAttempt = normalizeText(attempt);
  return {
    isMatch: normalizedExpected.length > 0 && normalizedExpected === normalizedAttempt,
    normalizedExpected,
    normalizedAttempt,
  };
}

export interface WordDiffToken {
  word: string;
  expected?: string;
  status: 'correct' | 'wrong' | 'missing';
}

export interface SentenceDictationEvaluation {
  accuracy: number;
  isPass: boolean;
  tokens: WordDiffToken[];
}

export function evaluateSentenceDictation(
  targetSentence: string,
  attemptSentence: string
): SentenceDictationEvaluation {
  const expectedWords = normalizeText(targetSentence).split(' ').filter(Boolean);
  const attemptWords = normalizeText(attemptSentence).split(' ').filter(Boolean);

  if (expectedWords.length === 0) {
    return { accuracy: 0, isPass: false, tokens: [] };
  }

  let matched = 0;
  const tokens: WordDiffToken[] = expectedWords.map((expected, idx) => {
    const actual = attemptWords[idx];
    if (!actual) {
      return { word: expected, expected, status: 'missing' };
    }
    if (actual === expected) {
      matched += 1;
      return { word: actual, expected, status: 'correct' };
    }
    return { word: actual, expected, status: 'wrong' };
  });

  const accuracy = Math.round((matched / expectedWords.length) * 100);
  return {
    accuracy,
    isPass: accuracy >= 80,
    tokens,
  };
}

export interface SentenceConstructionEvaluation {
  isValid: boolean;
  feedbackEn: string;
  feedbackAr: string;
}

export function evaluateSentenceConstruction(
  targetWord: string,
  userSentence: string
): SentenceConstructionEvaluation {
  const trimmed = userSentence.trim();
  const words = normalizeText(trimmed).split(' ').filter(Boolean);
  const targetNorm = normalizeText(targetWord);

  if (words.length < 3) {
    return {
      isValid: false,
      feedbackEn: 'Write a complete sentence with at least 3 words.',
      feedbackAr: 'اكتب جملة كاملة تحتوي على 3 كلمات على الأقل.',
    };
  }

  const containsTarget = words.some(
    (w) => w === targetNorm || w === `${targetNorm}s` || w === `${targetNorm}es` || w === `${targetNorm}ed` || w === `${targetNorm}ing`
  );

  if (!containsTarget) {
    return {
      isValid: false,
      feedbackEn: `Include the word "${targetWord}" in your sentence.`,
      feedbackAr: `قم بتضمين كلمة "${targetWord}" داخل جملتك.`,
    };
  }

  return {
    isValid: true,
    feedbackEn: 'Great sentence! Clear context and accurate word usage.',
    feedbackAr: 'جملة ممتازة! استخدام واضح وصحيح للكلمة.',
  };
}

export interface PronunciationEvaluation {
  score: number;
  passed: boolean;
  clearWords: string[];
  unclearWords: string[];
  missedWords: string[];
  feedbackEn: string;
  feedbackAr: string;
}

export function evaluatePronunciationTranscript(
  targetSentence: string,
  spokenTranscript: string
): PronunciationEvaluation {
  const expectedWords = normalizeText(targetSentence).split(' ').filter(Boolean);
  const spokenWords = normalizeText(spokenTranscript).split(' ').filter(Boolean);

  if (expectedWords.length === 0) {
    return {
      score: 0,
      passed: false,
      clearWords: [],
      unclearWords: [],
      missedWords: [],
      feedbackEn: 'No target sentence available.',
      feedbackAr: 'لا توجد جملة مستهدفة للتقييم.',
    };
  }

  if (spokenWords.length === 0) {
    return {
      score: 0,
      passed: false,
      clearWords: [],
      unclearWords: [],
      missedWords: expectedWords,
      feedbackEn: 'No speech detected. Speak clearly near the microphone and try again.',
      feedbackAr: 'لم يتم التقاط صوت واضح. تحدث بوضوح بالقرب من الميكروفون وأعد المحاولة.',
    };
  }

  const spokenSet = new Set(spokenWords);
  const clearWords: string[] = [];
  const unclearWords: string[] = [];
  const missedWords: string[] = [];

  for (const exp of expectedWords) {
    if (spokenSet.has(exp)) {
      clearWords.push(exp);
    } else if (spokenWords.some((s) => s.startsWith(exp.slice(0, 3)) && Math.abs(s.length - exp.length) <= 3)) {
      unclearWords.push(exp);
    } else {
      missedWords.push(exp);
    }
  }

  const weighted = clearWords.length + unclearWords.length * 0.5;
  const score = Math.min(100, Math.round((weighted / expectedWords.length) * 100));
  const passed = score >= 70;

  const focusWord = unclearWords[0] || missedWords[0];
  const feedbackEn = passed
    ? focusWord
      ? `Good pronunciation (${score}%). Try articulating "${focusWord}" a bit more clearly.`
      : `Excellent pronunciation (${score}%). Every word sounded clear and natural.`
    : focusWord
      ? `Score ${score}%. Repeat the word "${focusWord}" slowly and try again.`
      : `Score ${score}%. Listen to the model voice once more and repeat steadily.`;

  const feedbackAr = passed
    ? focusWord
      ? `نطق جيد (${score}%). جرّب نطق كلمة "${focusWord}" بوضوح أكبر.`
      : `نطق ممتاز (${score}%). جميع الكلمات واضحة وطبيعية.`
    : focusWord
      ? `النتيجة ${score}%. أعد نطق كلمة "${focusWord}" ببطء ثم حاول مرة أخرى.`
      : `النتيجة ${score}%. استمع للنطق الأصلي مرة أخرى وكرر الجملة بثبات.`;

  return {
    score,
    passed,
    clearWords,
    unclearWords,
    missedWords,
    feedbackEn,
    feedbackAr,
  };
}

export function computeWordStars(mistakesCount: number): number {
  if (mistakesCount <= 0) return 3;
  if (mistakesCount <= 2) return 2;
  return 1;
}

export interface ProgressSummary {
  learnedCount: number;
  totalWords: number;
  completionPercent: number;
  totalStars: number;
  savedCount: number;
  reviewCount: number;
  byLevel: Record<CefrLevel, { total: number; learned: number; stars: number }>;
}

export function computeLevelProgress(
  words: VocabWord[],
  progressMap: Record<string, WordProgress>
): ProgressSummary {
  const levels: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const byLevel = Object.fromEntries(
    levels.map((lvl) => [lvl, { total: 0, learned: 0, stars: 0 }])
  ) as Record<CefrLevel, { total: number; learned: number; stars: number }>;

  let learnedCount = 0;
  let totalStars = 0;
  let savedCount = 0;
  let reviewCount = 0;

  for (const w of words) {
    byLevel[w.level].total += 1;
    const p = progressMap[w.id];
    if (p) {
      if (p.completed) {
        learnedCount += 1;
        byLevel[w.level].learned += 1;
      }
      totalStars += p.stars;
      byLevel[w.level].stars += p.stars;
      if (p.saved) savedCount += 1;
      if (p.needsReview) reviewCount += 1;
    }
  }

  const totalWords = words.length;
  const completionPercent = totalWords === 0 ? 0 : Math.round((learnedCount / totalWords) * 100);

  return {
    learnedCount,
    totalWords,
    completionPercent,
    totalStars,
    savedCount,
    reviewCount,
    byLevel,
  };
}
