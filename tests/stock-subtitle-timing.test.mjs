import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const modUrl = new URL('../src/lib/subtitle-timing.ts', import.meta.url);

test('alignTurkishPhonetics distributes words across speech duration with pause weighting', async () => {
  assert.ok(existsSync(modUrl), 'src/lib/subtitle-timing.ts must exist');
  const {
    alignTurkishPhonetics,
    groupTimedWords,
    estimateSpeechSeconds,
    recommendedWordBudget,
    cleanTextForTts,
  } = await import(modUrl.href);

  const words = alignTurkishPhonetics('Dur! Bu yöntemi bilmiyor muydun? Hemen dene.', 6.0, {
    delaySeconds: 0.2,
    uppercase: true,
  });
  assert.equal(words.length, 7);
  assert.equal(words[0].word, 'DUR!');
  assert.ok(words[0].startMs >= 200);
  assert.ok(words[words.length - 1].endMs <= 6250);
  for (let i = 1; i < words.length; i++) {
    assert.ok(words[i].startMs >= words[i - 1].endMs, 'words must be monotonic');
  }

  const chunks = groupTimedWords(words, 2);
  assert.equal(chunks.length, 4);
  assert.equal(chunks[0].words.length, 2);

  const est = estimateSpeechSeconds('Bu kısa bir test cümlesidir.', 1.0);
  assert.ok(est > 1.5 && est < 4.5, `unexpected estimate ${est}`);

  const budget = recommendedWordBudget(15, 1.0);
  assert.ok(budget >= 25 && budget <= 36, `unexpected budget ${budget}`);

  const cleaned = cleanTextForTts('  Harika **video** #keşfet https://example.com 🔥 hemen izle!  ');
  assert.equal(cleaned, 'Harika video hemen izle!');
});

test('resolveEffectiveGeminiVoice resolves fixed voices directly and randomizes from pool', async () => {
  const { resolveEffectiveGeminiVoice, GEMINI_VOICE_POOL } = await import(modUrl.href);

  assert.equal(resolveEffectiveGeminiVoice('Aoede'), 'Aoede');
  assert.ok(Array.isArray(GEMINI_VOICE_POOL) && GEMINI_VOICE_POOL.length === 5);

  const picked = resolveEffectiveGeminiVoice('random');
  assert.ok(GEMINI_VOICE_POOL.includes(picked), `picked voice ${picked} must belong to pool`);

  for (let i = 0; i < 10; i++) {
    const next = resolveEffectiveGeminiVoice('random', 'Kore');
    assert.notEqual(next, 'Kore', 'must avoid excluded voice when alternatives exist');
  }
});
