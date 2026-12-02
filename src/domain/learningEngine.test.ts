import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLevelProgress,
  computeWordStars,
  evaluatePronunciationTranscript,
  evaluateSentenceConstruction,
  evaluateSentenceDictation,
  evaluateWordTyping,
  getHintMask,
} from './learningEngine';
import { SEED_VOCAB_WORDS } from './curriculum';

test('getHintMask reveals requested prefix letters cleanly', () => {
  assert.equal(getHintMask('apple', 2), 'a p _ _ _');
  assert.equal(getHintMask('apple', 5), 'a p p l e');
});

test('evaluateWordTyping ignores case and trailing punctuation', () => {
  assert.equal(evaluateWordTyping('apple', '  Apple! ').isMatch, true);
  assert.equal(evaluateWordTyping('apple', 'aple').isMatch, false);
});

test('evaluateSentenceDictation scores exact and partial matches', () => {
  const perfect = evaluateSentenceDictation('She eats an apple every day.', 'she eats an apple every day');
  assert.equal(perfect.accuracy, 100);
  assert.equal(perfect.isPass, true);

  const partial = evaluateSentenceDictation('She eats an apple every day.', 'she eats orange');
  assert.equal(partial.isPass, false);
  assert.equal(partial.tokens[2].status, 'wrong');
  assert.equal(partial.tokens[3].status, 'missing');
});

test('evaluateSentenceConstruction enforces target word inclusion and sentence length', () => {
  assert.equal(evaluateSentenceConstruction('apple', 'apple').isValid, false);
  assert.equal(evaluateSentenceConstruction('apple', 'I like green bananas').isValid, false);
  assert.equal(evaluateSentenceConstruction('apple', 'I eat a fresh apple daily.').isValid, true);
});

test('evaluatePronunciationTranscript identifies clear and missed words', () => {
  const res = evaluatePronunciationTranscript('This chair is very comfortable.', 'this chair is very');
  assert.equal(res.score, 80);
  assert.equal(res.passed, true);
  assert.deepEqual(res.missedWords, ['comfortable']);
});

test('computeWordStars awards 3, 2, or 1 stars based on mistakes', () => {
  assert.equal(computeWordStars(0), 3);
  assert.equal(computeWordStars(2), 2);
  assert.equal(computeWordStars(4), 1);
});

test('computeLevelProgress aggregates learned words and review flags', () => {
  const summary = computeLevelProgress(SEED_VOCAB_WORDS, {
    w_a1_apple: {
      wordId: 'w_a1_apple',
      highestStage: 7,
      completed: true,
      stars: 3,
      mistakesCount: 0,
      saved: true,
      needsReview: false,
      updatedAt: '2026-12-01T00:00:00Z',
    },
    w_a1_coffee: {
      wordId: 'w_a1_coffee',
      highestStage: 4,
      completed: false,
      stars: 0,
      mistakesCount: 2,
      saved: false,
      needsReview: true,
      updatedAt: '2026-12-01T00:00:00Z',
    },
  });
  assert.equal(summary.learnedCount, 1);
  assert.equal(summary.totalStars, 3);
  assert.equal(summary.savedCount, 1);
  assert.equal(summary.reviewCount, 1);
  assert.equal(summary.byLevel.A1.learned, 1);
});
