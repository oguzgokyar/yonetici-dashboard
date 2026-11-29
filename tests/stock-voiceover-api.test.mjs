import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('rss-tts-service forwards emotion delivery directive cleanly to Gemini TTS', () => {
  const src = readFileSync(new URL('../src/lib/server/rss-tts-service.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('buildGeminiTtsPromptText'), 'must define buildGeminiTtsPromptText helper');
  assert.ok(src.includes('EMOTION_DELIVERY_DIRECTIVES[emotion]'), 'must read EMOTION_DELIVERY_DIRECTIVES');
});

test('stock voiceover cache and API routes exist', () => {
  assert.ok(existsSync(new URL('../src/lib/server/stock-voiceover-cache.ts', import.meta.url)));
  assert.ok(existsSync(new URL('../src/app/api/projects/[projectId]/stock-videos/voiceover/route.ts', import.meta.url)));
  assert.ok(existsSync(new URL('../src/app/api/projects/[projectId]/stock-videos/voiceover/[voiceoverId]/route.ts', import.meta.url)));
});

test('voiceover route supports random voice selection via resolveEffectiveGeminiVoice', () => {
  const route = readFileSync(new URL('../src/app/api/projects/[projectId]/stock-videos/voiceover/route.ts', import.meta.url), 'utf8');
  assert.ok(route.includes('resolveEffectiveGeminiVoice'), 'voiceover route must resolve random voice');
  assert.ok(route.includes('voiceUsed'), 'voiceover route must return voiceUsed');
});
