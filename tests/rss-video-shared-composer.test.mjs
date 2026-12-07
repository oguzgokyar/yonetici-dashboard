import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

async function loadRssComposer() {
  const ts = (await import('typescript')).default;
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const require = createRequire(import.meta.url);
  const original = await readFile(new URL('../src/lib/server/rss-video-composer.ts', import.meta.url), 'utf8');

  globalThis.__rssComposerTest = {
    ...(await import('../src/lib/server/stock-ass-subtitles.ts')),
    ...(await import('../src/lib/server/video-composer/branding-overlays.ts')),
    ...(await import('../src/lib/server/video-composer/outro-concat.ts')),
    ...(await import('../src/lib/server/video-composer/audio-mixer.ts')),
    ...(await import('../src/lib/video-editing/normalizer.ts')),
    ...(await import('../src/lib/subtitle-timing.ts')),
    ...(await import('../src/lib/server/stock-pinned-settings.ts')),
    getDatabase: () => ({}),
    decryptSecret: () => '',
    renderCreative: async () => ({ bytes: Buffer.alloc(0) }),
    synthesizeGeminiTtsSegment: async () => ({ durationSeconds: 1.2, modelUsed: 'test' }),
    probeAudioDurationSeconds: async () => 1.2,
    getOrCreateStockVoiceover: async () => ({ voiceoverId: 'v1', audioPath: '', audioUrl: '', durationSeconds: 1.2, modelUsed: 'test', cleanedText: '', cached: true }),
    resolveEmbeddableMusic: async () => ({}),
    withTransientMusic: async (_url, fn) => fn(''),
    mixMusicIntoVideo: async () => {},
  };

  const injected =
    'const { getDatabase, decryptSecret, renderCreative, synthesizeGeminiTtsSegment, probeAudioDurationSeconds, writeStockAssFile, renderHeadlineCardPng, renderBrandLogoBadgePng, resolveLogoOverlayExpr, appendOutroToVideo, resolveLocalMusicTrackPath, buildVoiceAndLocalMusicFilters, normalizeLegacyRssEditingConfig, resolveVideoDimensions, resolveEffectiveGeminiVoice, getOrCreateStockVoiceover, resolveVideoEditingWithPinnedSettings, resolveEmbeddableMusic, withTransientMusic, mixMusicIntoVideo } = globalThis.__rssComposerTest;\n';

  const code = ts.transpileModule(
    injected +
      original
        .replace(/^import\s+"server-only";\s*$/gm, '')
        .replace(/^import[\s\S]*?from\s+["'][^"']+["'];\s*$/gm, (line) =>
          line.includes('"node:') || line.includes("'node:") ? line : ''
        )
        .replace(/^import\s+sharp\s+from\s+["']sharp["'];\s*$/gm, `import sharp from ${JSON.stringify(pathToFileURL(require.resolve('sharp')).href)};`),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }
  ).outputText;

  return import(`data:text/javascript;base64,${Buffer.from(code + '\n//' + Math.random()).toString('base64')}`);
}

test('composeRssVideo renders shared headline card, logo badge, multi-segment ASS, ducked audio, and outro', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'rss-shared-'));
  try {
    const { composeRssVideo } = await loadRssComposer();
    const { writeStockAssFile } = await import('../src/lib/server/stock-ass-subtitles.ts');
    const { renderHeadlineCardPng, renderBrandLogoBadgePng } = await import('../src/lib/server/video-composer/branding-overlays.ts');
    const { appendOutroToVideo } = await import('../src/lib/server/video-composer/outro-concat.ts');

    const img1 = path.join(dir, 's1.png');
    const img2 = path.join(dir, 's2.png');
    await sharp({ create: { width: 360, height: 640, channels: 3, background: { r: 30, g: 60, b: 110 } } }).png().toFile(img1);
    await sharp({ create: { width: 360, height: 640, channels: 3, background: { r: 70, g: 40, b: 90 } } }).png().toFile(img2);

    const voice = path.join(dir, 'voice.mp3');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=500:sample_rate=48000:duration=2.4', '-c:a', 'libmp3lame', voice]);

    const bgm = path.join(dir, 'bgm.mp3');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=3.0', '-c:a', 'libmp3lame', bgm]);

    const cardPng = path.join(dir, 'card.png');
    await renderHeadlineCardPng({
      outputPath: cardPng,
      width: 360,
      height: 640,
      headline: 'Test Kanca',
      subtitle: 'Alt başlık',
      headlineColor: '#ffffff',
      subtitleColor: '#cbd5e1',
      headlineFontSize: 22,
      subtitleFontSize: 14,
      headlineBgColor: 'rgba(10,12,20,0.82)',
      accentColor: '#6d5dfc',
      hasTopBrand: true,
    });

    const tinyLogo = await sharp({ create: { width: 40, height: 40, channels: 4, background: { r: 255, g: 100, b: 0, alpha: 1 } } }).png().toBuffer();
    const logoPng = path.join(dir, 'logo.png');
    await renderBrandLogoBadgePng({
      outputPath: logoPng,
      logoUrl: `data:image/png;base64,${tinyLogo.toString('base64')}`,
      logoPosition: 'top_right',
      logoSize: 80,
      showBrandName: true,
      brandNameText: 'Marka',
      brandNameLayout: 'row',
      brandNameColor: '#ffffff',
    });

    const assPath = path.join(dir, 'subs.ass');
    writeStockAssFile(assPath, {
      text: '',
      spokenDurationSeconds: 2.4,
      segments: [
        { text: 'İlk sahne metni.', startSeconds: 0, durationSeconds: 1.2 },
        { text: 'İkinci sahne metni.', startSeconds: 1.2, durationSeconds: 1.2 },
      ],
      style: 'reels_pop',
      color: 'yellow',
      position: 'bottom',
      width: 360,
      height: 640,
    });

    const mainOut = path.join(dir, 'main.mp4');
    await composeRssVideo({
      scenes: [
        { imagePath: img1, durationSeconds: 1.2, cameraEffect: 'ken_burns_zoom_in', transition: 'dissolve' },
        { imagePath: img2, durationSeconds: 1.2, cameraEffect: 'pan_right', transition: 'dissolve' },
      ],
      voiceAudioPath: voice,
      totalAudioDuration: 2.4,
      headlineOverlayPath: cardPng,
      logoOverlayPath: logoPng,
      logoPosition: 'top_right',
      assSubtitlePath: assPath,
      bgmPath: bgm,
      voiceVolume: 1.0,
      voiceDelaySeconds: 0,
      musicVolume: 0.4,
      autoDucking: true,
      width: 360,
      height: 640,
      fps: 30,
      outputPath: mainOut,
    });

    const outro = path.join(dir, 'outro.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=360x640:r=30:d=0.6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', outro]);

    const finalOut = path.join(dir, 'final.mp4');
    await appendOutroToVideo({
      mainVideoPath: mainOut,
      mainDurationSeconds: 2.4,
      outroPath: outro,
      outroDurationSeconds: 0.6,
      outroHasAudio: false,
      outputPath: finalOut,
      width: 360,
      height: 640,
      fps: 30,
    });

    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_format', '-of', 'json', finalOut], { encoding: 'utf8' }));
    assert.ok(Number(probe.format.duration) >= 2.9);
  } finally {
    delete globalThis.__rssComposerTest;
    await rm(dir, { recursive: true, force: true });
  }
});
