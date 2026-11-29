import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('stock studio page size is set to 15 for both tabs', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.match(ui, /const PAGE_SIZE = 15;/, 'PAGE_SIZE must be exactly 15');
  assert.ok(ui.includes('paginatedVideos'), 'must have paginatedVideos');
  assert.ok(ui.includes('paginatedRenderedVideos'), 'rendered tab must also paginate 15 per page');
  assert.ok(ui.includes('totalRenderedPages > 1'), 'rendered tab must render pagination controls when exceeding 15');
});

test('stock studio excludes google vids from rendered tab', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('!v.isGoogleVids'), 'must filter out isGoogleVids videos');
  assert.ok(ui.includes('!v.googleVidsUrl'), 'must filter out videos with googleVidsUrl');
  assert.ok(ui.includes('isGoogleVids?: boolean;'), 'RenderedItem must declare isGoogleVids');
});

test('stock studio sorts both stock and rendered videos newest first', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('sortedRenderedVideos'), 'must have sortedRenderedVideos memo');
  assert.match(ui, /return timeB - timeA;/, 'must sort descending by timestamp');
});

test('google drive API requests createdTime and modifiedTime with newest-first ordering', () => {
  const gdrive = readFileSync(new URL('../src/lib/server/google-drive.ts', import.meta.url), 'utf8');
  assert.ok(gdrive.includes('orderBy=createdTime desc'), 'Drive API must order by createdTime desc');
  assert.ok(gdrive.includes('createdTime?: string;'), 'DriveVideoFile must declare createdTime');
  assert.ok(gdrive.includes('modifiedTime?: string;'), 'DriveVideoFile must declare modifiedTime');
});

test('stock videos route limits and persists Drive createdTime', () => {
  const route = readFileSync(new URL('../src/app/api/projects/[projectId]/stock-videos/route.ts', import.meta.url), 'utf8');
  assert.match(route, /limit.*300/, 'default limit must be expanded to 300');
  assert.ok(route.includes('file.createdTime || file.modifiedTime || now'), 'must prioritize Drive createdTime');
});

test('videos API recognizes stockVideoId and ffmpeg model as stock renders', () => {
  const videosRoute = readFileSync(new URL('../src/app/api/videos/route.ts', import.meta.url), 'utf8');
  assert.ok(videosRoute.includes('requestState.stockVideoId'), 'must detect stockVideoId in request');
  assert.ok(videosRoute.includes('row.model === "ffmpeg-frame-engine"'), 'must detect ffmpeg-frame-engine model');
});

test('stock studio exposes Gemini TTS voiceover, 5 subtitle styles, and toggleable auto hook/caption generation', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('autoHookHeadline'), 'must track autoHookHeadline toggle');
  assert.ok(ui.includes('autoSocialCaption'), 'must track autoSocialCaption toggle');
  assert.ok(ui.includes('/stock-videos/script'), 'must call /stock-videos/script API');
  assert.ok(ui.includes('/stock-videos/voiceover'), 'must call /stock-videos/voiceover API');
  assert.ok(ui.includes('captionStyle'), 'must configure captionStyle');
  assert.ok(ui.includes('glass_pill') && ui.includes('karaoke_glow'), 'must include stylish subtitle presets');
  assert.ok(ui.includes('autoDucking'), 'must support autoDucking toggle');
});

test('Firma Ayarlarını Sabitle persists every customizer template setting without gaps', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  const settingsRoute = readFileSync(new URL('../src/app/api/projects/[projectId]/stock-videos/settings/route.ts', import.meta.url), 'utf8');
  const expectedKeys = [
    'frameStyle', 'headlineColor', 'subtitleColor', 'headlineFontSize', 'subtitleFontSize', 'headlineBgColor',
    'logoPosition', 'logoSize', 'showBrandName', 'brandNameText', 'brandNameLayout', 'brandNameColor',
    'selectedOverlayId', 'musicTrack', 'originalVolume', 'musicVolume', 'selectedOutroId',
    'ttsVoice', 'ttsSpeed', 'ttsEmotion', 'voiceVolume', 'voiceDelaySeconds', 'autoDucking', 'voiceDurationPolicy',
    'captionStyle', 'captionColor', 'captionPosition', 'captionFontSize', 'captionWordsPerLine', 'captionUppercase',
    'autoHookHeadline', 'autoSocialCaption', 'includeBrandCta', 'aiToneStyle', 'useVisionAnalysis',
    'engagementGoal', 'hookFormula', 'commentTriggerEnabled', 'patternInterruptZoom', 'autoAiScript',
  ];

  const saveFnMatch = ui.match(/async function handleSaveSettings\(\)[\s\S]*?setSavingSettings\(false\);/);
  assert.ok(saveFnMatch, 'handleSaveSettings must exist');
  for (const key of expectedKeys) {
    assert.ok(saveFnMatch[0].includes(key), `handleSaveSettings must save ${key}`);
    assert.ok(settingsRoute.includes(key), `settings API must handle ${key}`);
  }
  assert.ok(ui.includes('typeof s.brandNameText === "string"'), 'empty brandNameText must hydrate cleanly');
  assert.ok(ui.includes('typeof s.selectedOverlayId === "string"'), 'empty selectedOverlayId must hydrate cleanly');
  assert.ok(ui.includes('typeof s.selectedOutroId === "string"'), 'empty selectedOutroId must hydrate cleanly');
});

test('stock studio supports autoAiScript on render, places voiceover accordion first, and cleans auto headlines on video switch', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  const renderMatch = ui.match(/async function handleRender\(\)[\s\S]*?setRendering\(false\);/);
  assert.ok(renderMatch, 'handleRender must exist');
  for (const field of [
    'autoAiScript',
    'autoHookHeadline',
    'autoSocialCaption',
    'includeBrandCta',
    'aiToneStyle',
    'engagementGoal',
    'hookFormula',
    'commentTriggerEnabled',
    'useVisionAnalysis',
    'aiTopicHint',
  ]) {
    assert.ok(renderMatch[0].includes(field), `handleRender must forward ${field}`);
  }
  assert.ok(ui.includes('isAutoFilledHeadlineRef'), 'must track auto-filled headline vs manual headline');
  const voiceIdx = ui.indexOf('id="voiceover"');
  const frameIdx = ui.indexOf('id="frame"');
  assert.ok(voiceIdx !== -1 && frameIdx !== -1 && voiceIdx < frameIdx, 'voiceover accordion must appear before frame accordion');
});

test('video preview stage includes one-click AI Önizle button with busy and ready indicators', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('handleAiPreview'), 'must define handleAiPreview handler');
  assert.ok(ui.includes('aiPreviewPhase'), 'must track aiPreviewPhase state');
  assert.ok(ui.includes('AI Önizle'), 'must render AI Önizle button in preview section');
});

test('stock studio omits redundant feedback and root indicator strips between header and grid', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(!ui.includes('stock-root-indicator-bar'), 'must not render redundant root folder banner');
  assert.ok(!ui.includes('generation-notice'), 'must not render top feedback notice banner');
});
