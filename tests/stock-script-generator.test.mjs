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

test('includeBrandCta=false omits brand name/CTA and applies Agency Agents engagement triggers', async () => {
  const { buildStockScriptPrompt } = await import(genUrl.href);

  const brandFreePrompt = buildStockScriptPrompt({
    brand: {
      brandName: 'Atölye Hanem',
      industry: 'Robotik Eğitim',
      tone: 'Samimi',
      defaultCta: 'Atölye programını keşfet!',
    },
    brandConcept: { summary: 'Atölye Hanem çocuk atölyeleri' },
    videoName: 'robot_kol.mp4',
    durationSeconds: 15,
    voiceSpeed: 1.0,
    toneStyle: 'hook_info',
    autoHookHeadline: true,
    autoSocialCaption: true,
    includeBrandCta: false,
    engagementGoal: 'comments',
    hookFormula: 'negative_curiosity',
    commentTriggerEnabled: true,
  });

  assert.ok(!brandFreePrompt.includes('Atölye Hanem'), 'must NOT leak brandName when includeBrandCta=false');
  assert.ok(!brandFreePrompt.includes('Atölye programını keşfet'), 'must NOT leak defaultCta when includeBrandCta=false');
  assert.ok(brandFreePrompt.includes('SAF İÇERİK KURALI'), 'must enforce brand-free content rule');
  assert.ok(brandFreePrompt.includes('Negatif Merak'), 'must apply selected hookFormula');
  assert.ok(brandFreePrompt.includes('1 yorum = 10 beğeni'), 'must apply comment trigger directive');

  const brandedPrompt = buildStockScriptPrompt({
    brand: { brandName: 'Atölye Hanem', defaultCta: 'Atölye programını keşfet!' },
    brandConcept: {},
    videoName: 'robot_kol.mp4',
    durationSeconds: 15,
    voiceSpeed: 1.0,
    toneStyle: 'hook_info',
    autoHookHeadline: false,
    autoSocialCaption: false,
    includeBrandCta: true,
    engagementGoal: 'saves',
    hookFormula: 'auto',
    commentTriggerEnabled: false,
  });

  assert.ok(brandedPrompt.includes('Atölye Hanem'), 'must include brandName when includeBrandCta=true');
  assert.ok(brandedPrompt.includes('Atölye programını keşfet'), 'must include defaultCta when includeBrandCta=true');
});

test('shouldRunAutoScriptOnRender skips AI when autoAiScript is false or active fields are already filled', async () => {
  const mod = await import(genUrl.href);
  assert.equal(typeof mod.shouldRunAutoScriptOnRender, 'function');

  assert.equal(
    mod.shouldRunAutoScriptOnRender({
      autoAiScript: false,
      voiceoverText: '',
      headline: '',
      socialCaption: '',
      autoHookHeadline: true,
      autoSocialCaption: true,
    }),
    false
  );

  assert.equal(
    mod.shouldRunAutoScriptOnRender({
      autoAiScript: true,
      voiceoverText: '',
      headline: '',
      socialCaption: '',
      autoHookHeadline: true,
      autoSocialCaption: false,
    }),
    true
  );

  assert.equal(
    mod.shouldRunAutoScriptOnRender({
      autoAiScript: true,
      voiceoverText: 'Hazır metin',
      headline: '',
      socialCaption: '',
      autoHookHeadline: true,
      autoSocialCaption: false,
    }),
    true
  );

  assert.equal(
    mod.shouldRunAutoScriptOnRender({
      autoAiScript: true,
      voiceoverText: 'Zaten hazır metin',
      headline: 'Zaten hazır başlık',
      socialCaption: 'Zaten hazır açıklama',
      autoHookHeadline: true,
      autoSocialCaption: true,
    }),
    false,
    'must not double-spend LLM tokens when all active fields are already filled'
  );
});
