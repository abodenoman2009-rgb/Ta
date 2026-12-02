import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTtsCacheKey, normalizeTtsText, wrapPcm16ToWav } from './ttsCache';

test('normalizeTtsText collapses whitespace consistently', () => {
  assert.equal(normalizeTtsText('  Good   morning!\n '), 'Good morning!');
});

test('buildTtsCacheKey distinguishes slow vs normal and stays deterministic', () => {
  const k1 = buildTtsCacheKey({ text: 'apple', voiceName: 'Charon', slow: false });
  const k2 = buildTtsCacheKey({ text: '  apple  ', voiceName: 'Charon', slow: false });
  const k3 = buildTtsCacheKey({ text: 'apple', voiceName: 'Charon', slow: true });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test('wrapPcm16ToWav produces valid 44-byte RIFF WAV header', () => {
  const pcm = new Uint8Array([1, 2, 3, 4]);
  const wav = wrapPcm16ToWav(pcm, 24000, 1);
  assert.equal(wav.byteLength, 48);
  assert.equal(wav.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wav.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(40), 4);
});
