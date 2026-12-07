import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

test('renders transparent headline card and brand badge PNGs across 9:16, 16:9, and 1:1 dimensions', async () => {
  const { renderHeadlineCardPng, renderBrandLogoBadgePng, resolveLogoOverlayExpr } = await import('../src/lib/server/video-composer/branding-overlays.ts');
  const dir = await mkdtemp(path.join(tmpdir(), 'brand-ov-'));
  try {
    for (const [w, h] of [[1080, 1920], [1920, 1080], [1080, 1080]]) {
      const cardPath = path.join(dir, `card_${w}x${h}.png`);
      const ok = await renderHeadlineCardPng({
        outputPath: cardPath,
        width: w,
        height: h,
        headline: 'Çarpıcı Başlık Metni Burada Test Ediliyor',
        subtitle: 'Alt başlık açıklaması',
        headlineColor: '#ffffff',
        subtitleColor: '#cbd5e1',
        headlineFontSize: 34,
        subtitleFontSize: 20,
        headlineBgColor: 'rgba(10, 12, 20, 0.82)',
        accentColor: '#6d5dfc',
        hasTopBrand: true,
      });
      assert.equal(ok, true);
      const meta = await sharp(cardPath).metadata();
      assert.equal(meta.width, w);
      assert.equal(meta.height, h);
    }

    const tinyPng = await sharp({ create: { width: 100, height: 60, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    const dataUrl = `data:image/png;base64,${tinyPng.toString('base64')}`;
    const badgePath = path.join(dir, 'badge.png');
    const badgeOk = await renderBrandLogoBadgePng({
      outputPath: badgePath,
      logoUrl: dataUrl,
      logoPosition: 'top_right',
      logoSize: 130,
      showBrandName: true,
      brandNameText: 'Atölye Hanem',
      brandNameLayout: 'row',
      brandNameColor: '#ffffff',
    });
    assert.equal(badgeOk, true);
    const badgeMeta = await sharp(badgePath).metadata();
    assert.ok((badgeMeta.width ?? 0) > 100);
    assert.deepEqual(resolveLogoOverlayExpr('bottom_center'), { x: '(W-w)/2', y: 'H-h-50' });
    assert.deepEqual(resolveLogoOverlayExpr('top_left'), { x: '40', y: '40' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
