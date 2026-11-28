import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const genUrl = new URL('../src/lib/server/stock-script-generator.ts', import.meta.url);

test('buildStockScriptPrompt respects autoHookHeadline and autoSocialCaption flags independently', async () => {
  assert.ok(existsSync(genUrl), 'stock-script-generator.ts must exist');
  const { buildStockScriptPrompt, sanitizeGeneratedStockScript } = await import(genUrl.href);

  const promptOnlyVoice = buildStockScriptPrompt({
    brand: { brandName: 'Atölye', industry: 'Mobilya', tone: 'Sıcak' },
    brandConcept: {},
    videoName: 'mese_masa.mp4',
    durationSeconds: 15,
    voiceSpeed: 1.0,
    toneStyle: 'story',
    autoHookHeadline: false,
    autoSocialCaption: false,
  });
  assert.ok(!promptOnlyVoice.includes('"hookHeadline"'), 'must omit hookHeadline when disabled');
  assert.ok(!promptOnlyVoice.includes('"socialDescription"'), 'must omit socialDescription when disabled');

  const promptAll = buildStockScriptPrompt({
    brand: { brandName: 'Atölye', industry: 'Mobilya', tone: 'Sıcak' },
    brandConcept: {},
    videoName: 'mese_masa.mp4',
    durationSeconds: 15,
    voiceSpeed: 1.0,
    toneStyle: 'hook_info',
    autoHookHeadline: true,
    autoSocialCaption: true,
  });
  assert.ok(promptAll.includes('"hookHeadline"'));
  assert.ok(promptAll.includes('"socialDescription"'));

  const sanitized = sanitizeGeneratedStockScript(
    {
      voiceoverText: '  Harika **meşe** masa #mobilya 🔥 hemen izle!  ',
      hookHeadline: '  MEŞE MASA SIRRI  ',
      hookSubtitle: 'Doğal doku',
      socialDescription: 'Evinize sıcaklık katın.',
      hashtags: ['MeseMasa', '#Dekorasyon'],
    },
    { autoHookHeadline: false, autoSocialCaption: true }
  );
  assert.equal(sanitized.voiceoverText, 'Harika meşe masa hemen izle!');
  assert.equal(sanitized.hookHeadline, undefined, 'disabled hookHeadline must be stripped');
  assert.equal(sanitized.socialDescription, 'Evinize sıcaklık katın.');
  assert.deepEqual(sanitized.hashtags, ['#MeseMasa', '#Dekorasyon']);
});
