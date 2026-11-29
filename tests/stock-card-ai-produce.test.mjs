import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('production-queue API exposes sourceStockVideoId and both queue and worker preserve strict FIFO order', () => {
  const queueRoute = readFileSync(
    new URL('../src/app/api/projects/[projectId]/production-queue/route.ts', import.meta.url),
    'utf8'
  );
  const worker = readFileSync(
    new URL('../src/lib/server/production-worker.ts', import.meta.url),
    'utf8'
  );

  assert.ok(queueRoute.includes('sourceStockVideoId?: string;'), 'ProductionQueueItem must declare sourceStockVideoId');
  assert.ok(queueRoute.includes('sourceStockVideoId: req.sourceStockVideoId'), 'mapRow must forward sourceStockVideoId');
  assert.ok(queueRoute.includes('ORDER BY created_at ASC, rowid ASC'), 'queue API must order FIFO with rowid tie-breaker');
  assert.ok(worker.includes('ORDER BY created_at ASC, rowid ASC'), 'worker must claim FIFO with rowid tie-breaker');
});

test('buildStockCardAiProducePayload isolates per-card content while preserving template settings', async () => {
  const helperUrl = new URL('../src/lib/stock-card-produce.ts', import.meta.url);
  assert.ok(existsSync(helperUrl), 'stock-card-produce.ts must exist');
  const { buildStockCardAiProducePayload } = await import(helperUrl.href);

  const baseStudioState = {
    selectedVideoId: 'vid-A',
    frameStyle: 'modern_card',
    headline: 'Eski Video Başlığı',
    subtitle: 'Eski Alt Başlık',
    headlineColor: '#ffffff',
    subtitleColor: '#cbd5e1',
    headlineFontSize: 34,
    subtitleFontSize: 20,
    headlineBgColor: 'rgba(10, 12, 20, 0.82)',
    accentColor: '#6d5dfc',
    logoUrl: '/logo.png',
    logoPosition: 'top_right',
    logoSize: 130,
    showBrandName: false,
    brandNameText: '',
    brandNameLayout: 'row',
    brandNameColor: '#ffffff',
    customOverlayId: 'ov-1',
    outroId: 'outro-1',
    musicTrack: '/audio/ambient_track.mp3',
    musicSelection: null,
    originalVolume: 1,
    musicVolume: 0.4,
    trimStartSeconds: 2.5,
    trimEndSeconds: 1.5,
    maxDurationSeconds: 11,
    voiceoverId: 'vo-A',
    voiceoverText: 'Video A dış ses metni',
    ttsVoice: 'random',
    ttsVoiceUsed: 'Kore',
    ttsEmotion: 'excited',
    ttsSpeed: 1.0,
    voiceVolume: 1.0,
    voiceDelaySeconds: 0,
    voiceDurationPolicy: 'fit_voice',
    autoDucking: true,
    patternInterruptZoom: true,
    subtitleConfig: {
      enabled: true,
      text: 'Video A özel altyazısı',
      style: 'glass_pill',
      color: 'yellow',
      position: 'bottom',
      fontSize: 56,
      wordsPerLine: 3,
      uppercase: true,
    },
    socialCaption: 'Video A açıklaması',
    socialHashtags: ['#VideoA'],
    includeBrandCta: false,
    aiToneStyle: 'hook_info',
    engagementGoal: 'comments',
    hookFormula: 'negative_curiosity',
    commentTriggerEnabled: true,
    useVisionAnalysis: true,
    aiTopicHint: '',
  };

  // 1. Clicking AI Üret on a different card (vid-B) must NOT leak vid-A's headline, voiceover, trim, or caption
  const payloadB = buildStockCardAiProducePayload('vid-B', baseStudioState);
  assert.equal(payloadB.async, true);
  assert.equal(payloadB.stockVideoId, 'vid-B');
  assert.equal(payloadB.autoAiScript, true);
  assert.equal(payloadB.autoHookHeadline, true);
  assert.equal(payloadB.autoSocialCaption, true);
  assert.equal(payloadB.headline, undefined, 'must NOT leak headline from selected video');
  assert.equal(payloadB.subtitle, undefined, 'must NOT leak subtitle from selected video');
  assert.equal(payloadB.voiceoverId, undefined, 'must NOT leak voiceoverId from selected video');
  assert.equal(payloadB.voiceoverText, undefined, 'must NOT leak voiceoverText from selected video');
  assert.equal(payloadB.ttsVoiceUsed, undefined, 'must NOT reuse resolved random voice from another video');
  assert.equal(payloadB.socialCaption, undefined, 'must NOT leak socialCaption from selected video');
  assert.equal(payloadB.socialHashtags, undefined, 'must NOT leak socialHashtags from selected video');
  assert.equal(payloadB.trimStartSeconds, 0, 'must NOT carry trimStartSeconds from another video');
  assert.equal(payloadB.trimEndSeconds, 0, 'must NOT carry trimEndSeconds from another video');
  assert.equal(payloadB.maxDurationSeconds, undefined, 'must NOT carry maxDurationSeconds from another video');
  assert.equal(payloadB.subtitleConfig.text, undefined, 'must NOT carry customSubtitleText from another video');
  // Template settings must be preserved
  assert.equal(payloadB.frameStyle, 'modern_card');
  assert.equal(payloadB.ttsVoice, 'random');
  assert.equal(payloadB.subtitleConfig.style, 'glass_pill');
  assert.equal(payloadB.patternInterruptZoom, true);
  assert.equal(payloadB.includeBrandCta, false);
  assert.equal(payloadB.engagementGoal, 'comments');
  assert.equal(payloadB.useVisionAnalysis, true);

  // 2. Clicking AI Üret on the currently selected card (vid-A) reuses already-prepared preview outputs
  const payloadA = buildStockCardAiProducePayload('vid-A', baseStudioState);
  assert.equal(payloadA.stockVideoId, 'vid-A');
  assert.equal(payloadA.headline, 'Eski Video Başlığı');
  assert.equal(payloadA.voiceoverId, 'vo-A');
  assert.equal(payloadA.voiceoverText, 'Video A dış ses metni');
  assert.equal(payloadA.socialCaption, 'Video A açıklaması');
  assert.equal(payloadA.trimStartSeconds, 2.5);
  assert.equal(payloadA.autoAiScript, true);
});

test('stock archive cards replace Özelleştir button with AI Üret and render live queue processing overlay', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(!ui.includes('<span>Özelleştir</span>'), 'must replace Özelleştir card button');
  assert.ok(ui.includes('AI Üret'), 'must render AI Üret button on archive cards');
  assert.ok(ui.includes('handleAiProduceCard'), 'must define handleAiProduceCard handler');
  assert.ok(ui.includes('stockQueueJobs'), 'must track active production-queue jobs in stock studio');
  assert.ok(ui.includes('stock-card-processing-overlay'), 'must render processing overlay on active stock cards');
});
