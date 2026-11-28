import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const assModUrl = new URL('../src/lib/server/stock-ass-subtitles.ts', import.meta.url);
const timingModUrl = new URL('../src/lib/subtitle-timing.ts', import.meta.url);

test('builds all 5 stylish Montserrat ASS styles with safe-zone adjustments and rounded pill vector layer', async () => {
  assert.ok(existsSync(assModUrl), 'stock-ass-subtitles.ts must exist');
  const { buildStockAssContent } = await import(assModUrl.href);
  const { computeSafeSubtitleMarginV } = await import(timingModUrl.href);

  const mNormal = computeSafeSubtitleMarginV({ position: 'bottom', frameStyle: 'blur_padding', logoPosition: 'top_right' });
  const mBottomLogo = computeSafeSubtitleMarginV({ position: 'bottom', frameStyle: 'blur_padding', logoPosition: 'bottom_center', logoSize: 130 });
  assert.ok(mBottomLogo > mNormal, 'bottom_center logo must push bottom subtitles higher');

  const pillAss = buildStockAssContent({
    text: 'Bu yeni özellikle videolar çok şık.',
    spokenDurationSeconds: 3.2,
    style: 'glass_pill',
    color: 'brand',
    brandColor: '#ff5500',
    position: 'bottom',
    fontSize: 56,
    wordsPerLine: 3,
    uppercase: false,
    frameStyle: 'blur_padding',
    logoPosition: 'top_right',
  });
  assert.ok(pillAss.includes('Montserrat'), 'must use Montserrat font');
  assert.ok(pillAss.includes('\\p1'), 'glass_pill must emit vector rounded pill layer');
  assert.ok(pillAss.includes('Dialogue: 0,'), 'pill background must sit on Layer 0');
  assert.ok(pillAss.includes('Dialogue: 1,'), 'text must sit on Layer 1');

  const karaokeAss = buildStockAssContent({
    text: 'Akıcı karaoke efekti test ediliyor.',
    spokenDurationSeconds: 2.8,
    style: 'karaoke_glow',
    color: 'yellow',
    position: 'center',
    fontSize: 54,
    wordsPerLine: 3,
    uppercase: true,
    frameStyle: 'none',
    logoPosition: 'none',
  });
  assert.ok(karaokeAss.includes('\\kf'), 'karaoke_glow must emit \\kf progressive fill tags');

  const offAss = buildStockAssContent({
    text: 'Gizli',
    spokenDurationSeconds: 1.5,
    style: 'off',
    color: 'yellow',
    position: 'bottom',
  });
  assert.equal(offAss, '');
});
