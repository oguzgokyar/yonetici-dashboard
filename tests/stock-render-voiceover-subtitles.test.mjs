import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const resolveBin = (name) => ['/usr/local/bin/' + name, '/usr/bin/' + name].find((p) => existsSync(p)) || name;
const FFMPEG_BIN = resolveBin('ffmpeg');
const FFPROBE_BIN = resolveBin('ffprobe');

const fixture = (dir, name, duration, audio = true) => {
  const file = path.join(dir, name + '.mp4');
  execFileSync(FFMPEG_BIN, [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=blue:s=90x160:r=30:d=${duration}`,
    ...(audio ? ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=44100:duration=${duration}`] : []),
    '-t', String(duration), '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    ...(audio ? ['-c:a', 'aac'] : ['-an']),
    file,
  ]);
  return file;
};

const probe = (file) =>
  JSON.parse(execFileSync(FFPROBE_BIN, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' }));

const rms = (file, start, duration) => {
  const buffer = execFileSync(FFMPEG_BIN, [
    '-v', 'error', '-ss', String(start), '-i', file, '-t', String(duration),
    '-map', '0:a:0', '-ac', '1', '-ar', '44100', '-f', 'f32le', 'pipe:1',
  ]);
  let sum = 0;
  for (let i = 0; i < buffer.length; i += 4) sum += buffer.readFloatLE(i) ** 2;
  return Math.sqrt(sum / Math.max(1, buffer.length / 4));
};

async function loadRenderer(db, localPath) {
  const ts = (await import('typescript')).default;
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const require = createRequire(import.meta.url);
  const original = await readFile(new URL('../src/lib/server/stock-video-renderer.ts', import.meta.url), 'utf8');
  const helpers = {
    ...(await import('../src/lib/stock-timeline.ts')),
    ...(await import('../src/lib/stock-render-timing.ts')),
    ...(await import('../src/lib/subtitle-timing.ts')),
    ...(await import('../src/lib/server/stock-ass-subtitles.ts')),
    ...(await import('../src/lib/server/video-composer/branding-overlays.ts')),
    ...(await import('../src/lib/server/video-composer/outro-concat.ts')),
  };
  globalThis.__voRenderTest = {
    ...helpers,
    ...(await import('../src/lib/server/stock-script-generator.ts')),
    getDatabase: () => db,
    ensureCachedVideo: async () => ({ localPath }),
    resolveEmbeddableMusic: async () => assert.fail('no network'),
    withTransientMusic: () => assert.fail('no music'),
    mixMusicIntoVideo: () => assert.fail('no music'),
    resolveVoiceoverFilePath: (id) => path.join(process.cwd(), '.data', 'stock-voiceovers', `${id}.mp3`),
    getOrCreateStockVoiceover: async (input) => ({
      voiceoverId: '0123456789abcdef0123456789abcdef',
      audioPath: path.join(process.cwd(), '.data', 'stock-voiceovers', '0123456789abcdef0123456789abcdef.mp3'),
      audioUrl: '/api/projects/project/stock-videos/voiceover/0123456789abcdef0123456789abcdef',
      durationSeconds: 2.1,
      modelUsed: 'gemini-test',
      cleanedText: input.text,
      cached: true,
    }),
    probeAudioDurationSeconds: async (file) => Number(probe(file).format.duration),
    generateStockScriptForVideo: async (input) => {
      globalThis.__voRenderScriptCalls.push(input);
      return {
        voiceoverText: 'Oto üretilen seslendirme metni!',
        hookHeadline: 'OTO KANCA BAŞLIK',
        hookSubtitle: 'Oto alt başlık',
        socialDescription: 'Oto sosyal açıklama metni.',
        hashtags: ['#OtoEtiket', '#Reels'],
        wordBudget: 25,
      };
    },
  };
  globalThis.__voRenderScriptCalls = [];
  const injected =
    'const { getDatabase, ensureCachedVideo, resolveEmbeddableMusic, withTransientMusic, mixMusicIntoVideo, parseStockVideoProbe, getStockTimeline, writeStockAssFile, resolveVoiceoverFilePath, getOrCreateStockVoiceover, probeAudioDurationSeconds, resolveEffectiveGeminiVoice, shouldRunAutoScriptOnRender, generateStockScriptForVideo, renderHeadlineCardPng, renderBrandLogoBadgePng, resolveLogoOverlayExpr, appendOutroToVideo } = globalThis.__voRenderTest;\n';
  const code = ts.transpileModule(
    injected +
      original
        .replace(/^import .*;$/gm, (line) => (line.includes('"node:') ? line : ''))
        .replace('import("sharp")', `import(${JSON.stringify(pathToFileURL(require.resolve('sharp')).href)})`),
    { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }
  ).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(code + '\n//' + Math.random()).toString('base64')}`);
}

test('renderer extends video via tpad to fit voiceover, mixes voiceover audio, burns ASS subtitles before outro', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(path.join(tmpdir(), 'stock-vo-sub-'));
  const cwd = process.cwd();
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE stock_videos (id TEXT, project_id TEXT, name TEXT, drive_file_id TEXT, duration_seconds REAL, metadata_json TEXT);
    CREATE TABLE projects (id TEXT, brand_json TEXT);
    CREATE TABLE project_outro_videos (id TEXT, project_id TEXT, local_path TEXT);
    CREATE TABLE generation_jobs (id TEXT, project_id TEXT, type TEXT, provider TEXT, model TEXT, status TEXT, prompt TEXT, request_json TEXT, progress_json TEXT, created_at TEXT, response_json TEXT, completed_at TEXT, error TEXT);`);

  try {
    const source = fixture(dir, 'source', 1.1, false);
    const outro = fixture(dir, 'outro', 0.7, false);
    const voDir = path.join(dir, '.data', 'stock-voiceovers');
    await mkdir(voDir, { recursive: true });
    const voiceoverId = '0123456789abcdef0123456789abcdef';
    const voPath = path.join(voDir, `${voiceoverId}.mp3`);
    execFileSync(FFMPEG_BIN, [
      '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:duration=2.1',
      '-c:a', 'libmp3lame', '-b:a', '128k', voPath,
    ]);

    db.prepare('INSERT INTO stock_videos VALUES (?, ?, ?, ?, ?, ?)').run('video', 'project', 'fixture', 'drive', 1.1, '{}');
    db.prepare('INSERT INTO projects VALUES (?, ?)').run('project', '{"primaryColor":"#6d5dfc"}');
    db.prepare('INSERT INTO project_outro_videos VALUES (?, ?, ?)').run('outro1', 'project', outro);

    process.chdir(dir);
    const { renderFramedStockVideo } = await loadRenderer(db, source);
    const result = await renderFramedStockVideo({
      projectId: 'project',
      stockVideoId: 'video',
      frameStyle: 'blur_padding',
      logoPosition: 'none',
      outroId: 'outro1',
      voiceoverId,
      voiceoverText: 'Harika yeni özellikle hızlı altyazı!',
      voiceVolume: 1.0,
      voiceDelaySeconds: 0.1,
      voiceDurationPolicy: 'fit_voice',
      subtitleConfig: {
        enabled: true,
        style: 'glass_pill',
        color: 'yellow',
        position: 'bottom',
        fontSize: 54,
        wordsPerLine: 2,
        uppercase: false,
      },
      socialCaption: 'Açıklama metni',
      socialHashtags: ['#MarkaMotoru'],
    });

    const output = path.join(dir, '.data', 'video-renders', `${result.id}.mp4`);
    const info = probe(output);
    assert.equal(info.streams.filter((s) => s.codec_type === 'audio').length, 1);
    assert.ok(result.durationSeconds >= 2.8, `expected extended duration + outro >= 2.8s, got ${result.durationSeconds}`);
    assert.ok(rms(output, 0.3, 1.5) > 0.05, 'voiceover audio must be audible in output');
    assert.equal(result.metadata.socialCaption, 'Açıklama metni');
    assert.deepEqual(result.metadata.socialHashtags, ['#MarkaMotoru']);

    // Test random voice resolution + patternInterruptZoom
    const randomResult = await renderFramedStockVideo({
      projectId: 'project',
      stockVideoId: 'video',
      frameStyle: 'none',
      logoPosition: 'none',
      voiceoverText: 'Rastgele ses ve dinamik zoom testi.',
      ttsVoice: 'random',
      patternInterruptZoom: true,
    });
    const { GEMINI_VOICE_POOL } = await import('../src/lib/subtitle-timing.ts');
    assert.ok(GEMINI_VOICE_POOL.includes(randomResult.metadata.ttsVoiceUsed), 'must record resolved random voice in metadata');
    assert.ok(randomResult.durationSeconds >= 2.0);

    // Test autoAiScript: false never calls generateStockScriptForVideo
    globalThis.__voRenderScriptCalls = [];
    await renderFramedStockVideo({
      projectId: 'project',
      stockVideoId: 'video',
      frameStyle: 'none',
      logoPosition: 'none',
      autoAiScript: false,
      autoHookHeadline: true,
      autoSocialCaption: true,
    });
    assert.equal(globalThis.__voRenderScriptCalls.length, 0, 'must not generate AI script when autoAiScript is false');

    // Test autoAiScript: true auto-generates missing voiceover, hook headline, and social caption
    globalThis.__voRenderScriptCalls = [];
    const autoResult = await renderFramedStockVideo({
      projectId: 'project',
      stockVideoId: 'video',
      frameStyle: 'blur_padding',
      logoPosition: 'none',
      autoAiScript: true,
      autoHookHeadline: true,
      autoSocialCaption: true,
      subtitleConfig: {
        enabled: true,
        style: 'reels_pop',
      },
    });
    assert.equal(globalThis.__voRenderScriptCalls.length, 1, 'must generate AI script once when autoAiScript is true');
    assert.equal(autoResult.title, 'OTO KANCA BAŞLIK');
    assert.equal(autoResult.metadata.headline, 'OTO KANCA BAŞLIK');
    assert.equal(autoResult.metadata.subtitle, 'Oto alt başlık');
    assert.equal(autoResult.metadata.voiceoverText, 'Oto üretilen seslendirme metni!');
    assert.equal(autoResult.metadata.socialCaption, 'Oto sosyal açıklama metni.');
    assert.deepEqual(autoResult.metadata.socialHashtags, ['#OtoEtiket', '#Reels']);
  } finally {
    process.chdir(cwd);
    db.close();
    delete globalThis.__voRenderTest;
    await rm(dir, { recursive: true, force: true });
  }
});
