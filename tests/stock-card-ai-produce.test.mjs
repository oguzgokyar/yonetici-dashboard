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
  assert.ok(ui.includes('pinnedSettings'), 'must track pinnedSettings from Firma Ayarlarını Sabitle');
});

test('resolveStockRenderWithPinnedSettings applies all pinned company settings and brand assets on server', async () => {
  const pinnedModUrl = new URL('../src/lib/server/stock-pinned-settings.ts', import.meta.url);
  assert.ok(existsSync(pinnedModUrl), 'stock-pinned-settings.ts must exist');
  const { resolveStockRenderWithPinnedSettings } = await import(pinnedModUrl.href);

  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE projects (id TEXT PRIMARY KEY, brand_json TEXT);
    CREATE TABLE stock_project_settings (
      project_id TEXT PRIMARY KEY,
      frame_style TEXT,
      headline_color TEXT,
      subtitle_color TEXT,
      headline_font_size INTEGER,
      subtitle_font_size INTEGER,
      headline_bg_color TEXT,
      logo_position TEXT,
      logo_size INTEGER,
      show_brand_name INTEGER,
      brand_name_text TEXT,
      brand_name_layout TEXT,
      brand_name_color TEXT,
      selected_overlay_id TEXT,
      music_track TEXT,
      original_volume REAL,
      music_volume REAL,
      selected_outro_id TEXT,
      tts_voice TEXT,
      tts_speed REAL,
      tts_emotion TEXT,
      voice_volume REAL,
      auto_ducking INTEGER,
      voice_duration_policy TEXT,
      caption_style TEXT,
      caption_color TEXT,
      caption_position TEXT,
      caption_font_size INTEGER,
      caption_words_per_line INTEGER,
      caption_uppercase INTEGER,
      auto_hook_headline INTEGER,
      auto_social_caption INTEGER,
      voice_delay_seconds REAL,
      ai_tone_style TEXT,
      use_vision_analysis INTEGER,
      include_brand_cta INTEGER,
      engagement_goal TEXT,
      hook_formula TEXT,
      comment_trigger_enabled INTEGER,
      pattern_interrupt_zoom INTEGER,
      auto_ai_script INTEGER
    );
  `);

  db.prepare('INSERT INTO projects (id, brand_json) VALUES (?, ?)').run(
    'p1',
    JSON.stringify({ primaryColor: '#ff5500', logo: '/uploads/brand-logo.png', brandName: 'Atölye Hanem' })
  );
  db.prepare(`
    INSERT INTO stock_project_settings VALUES (
      'p1', 'modern_card', '#fef08a', '#93c5fd', 42, 24, '#111827',
      'bottom_center', 150, 1, 'Özel Marka', 'stack', '#f97316',
      'ov-pinned', '/audio/pinned.mp3', 0.6, 0.25, 'outro-pinned',
      'random', 1.15, 'excited', 1.2, 1, 'fit_voice',
      'karaoke_glow', 'cyan', 'mid_low', 62, 2, 0,
      1, 1, 0.4, 'story', 1, 1, 'saves', 'contrarian', 1, 1, 1
    )
  `).run();

  try {
    const resolved = resolveStockRenderWithPinnedSettings(db, 'p1', {
      async: true,
      stockVideoId: 'vid-1',
      usePinnedSettings: true,
      // Simulate stale/default client fields that should be overridden by pinned company settings
      frameStyle: 'none',
      ttsVoice: 'Kore',
      autoAiScript: true,
      autoHookHeadline: true,
      autoSocialCaption: true,
    });

    assert.equal(resolved.frameStyle, 'modern_card');
    assert.equal(resolved.headlineColor, '#fef08a');
    assert.equal(resolved.subtitleColor, '#93c5fd');
    assert.equal(resolved.headlineFontSize, 42);
    assert.equal(resolved.subtitleFontSize, 24);
    assert.equal(resolved.headlineBgColor, '#111827');
    assert.equal(resolved.accentColor, '#ff5500');
    assert.equal(resolved.logoUrl, '/uploads/brand-logo.png');
    assert.equal(resolved.logoPosition, 'bottom_center');
    assert.equal(resolved.logoSize, 150);
    assert.equal(resolved.showBrandName, true);
    assert.equal(resolved.brandNameText, 'Özel Marka');
    assert.equal(resolved.brandNameLayout, 'stack');
    assert.equal(resolved.brandNameColor, '#f97316');
    assert.equal(resolved.customOverlayId, 'ov-pinned');
    assert.equal(resolved.musicTrack, '/audio/pinned.mp3');
    assert.equal(resolved.originalVolume, 0.6);
    assert.equal(resolved.musicVolume, 0.25);
    assert.equal(resolved.outroId, 'outro-pinned');
    assert.equal(resolved.ttsVoice, 'random');
    assert.equal(resolved.ttsSpeed, 1.15);
    assert.equal(resolved.ttsEmotion, 'excited');
    assert.equal(resolved.voiceVolume, 1.2);
    assert.equal(resolved.voiceDelaySeconds, 0.4);
    assert.equal(resolved.autoDucking, true);
    assert.equal(resolved.voiceDurationPolicy, 'fit_voice');
    assert.equal(resolved.subtitleConfig?.style, 'karaoke_glow');
    assert.equal(resolved.subtitleConfig?.color, 'cyan');
    assert.equal(resolved.subtitleConfig?.position, 'mid_low');
    assert.equal(resolved.subtitleConfig?.fontSize, 62);
    assert.equal(resolved.subtitleConfig?.wordsPerLine, 2);
    assert.equal(resolved.subtitleConfig?.uppercase, false);
    assert.equal(resolved.aiToneStyle, 'story');
    assert.equal(resolved.useVisionAnalysis, true);
    assert.equal(resolved.includeBrandCta, true);
    assert.equal(resolved.engagementGoal, 'saves');
    assert.equal(resolved.hookFormula, 'contrarian');
    assert.equal(resolved.commentTriggerEnabled, true);
    assert.equal(resolved.patternInterruptZoom, true);
  } finally {
    db.close();
  }
});
