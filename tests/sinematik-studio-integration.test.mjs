import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

test('studio videos route exists and is configured for merged films only', () => {
  const routePath = new URL('../src/app/api/projects/[projectId]/studio-videos/route.ts', import.meta.url).pathname;
  assert.ok(existsSync(routePath), 'studio-videos route must exist');
  const code = readFileSync(routePath, 'utf8');
  assert.ok(code.includes('FROM video_merges m'), 'must query video_merges table');
  assert.ok(!code.includes('FROM storyboards'), 'must NOT query storyboards (single scenes)');
  assert.ok(code.includes("m.status = 'completed'"), 'must only fetch completed merges');
  assert.ok(code.includes('studio_merge_'), 'must format ID with studio_merge_ prefix');
});

test('studio stream route supports HTTP range and poster thumbnails', () => {
  const streamPath = new URL('../src/app/api/projects/[projectId]/studio-videos/[id]/stream/route.ts', import.meta.url).pathname;
  assert.ok(existsSync(streamPath), 'stream route must exist');
  const code = readFileSync(streamPath, 'utf8');
  assert.ok(code.includes('isThumb'), 'must support thumbnail generation');
  assert.ok(code.includes('bytes='), 'must support HTTP range headers');
  assert.ok(code.includes('206'), 'must respond with 206 Partial Content for streaming');
});

test('stock videos studio UI contains 🎬 Stüdyo tab and studio video player', () => {
  const ui = readFileSync(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('activeTab === "studio"'), 'must support studio activeTab');
  assert.ok(ui.includes('🎬 Stüdyo'), 'must render Stüdyo tab button');
  assert.ok(ui.includes('studioVideos'), 'must have studioVideos state');
  assert.ok(ui.includes('Stüdyoda Düzenle'), 'must offer Stüdyoda Düzenle button to load into canvas');
});

test('publishing studio UI contains 🎬 Stüdyo media filter tab', () => {
  const ui = readFileSync(new URL('../src/features/publishing/publishing-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('mediaCategoryFilter === "studio"'), 'must support studio category filter');
  assert.ok(ui.includes('🎬 Stüdyo'), 'must render Stüdyo tab in composer toolbar');
  assert.ok(ui.includes('Sinematik Stüdyo (Tam Film)'), 'must tag merged film assets correctly');
  assert.ok(ui.includes('setIsAiGenerated(true)'), 'must auto-enable AI generated flag for studio videos');
});

test('stock renderer accepts studio_merge_ videos and reads them directly from disk', () => {
  const renderer = readFileSync(new URL('../src/lib/server/stock-video-renderer.ts', import.meta.url), 'utf8');
  assert.ok(renderer.includes('studio_merge_'), 'renderer must detect studio_merge_ ID');
  assert.ok(renderer.includes('video_merges'), 'renderer must look up merged video path');
});
