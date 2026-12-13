import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import React from 'react';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { buildStockCardAiProducePayload } from '../src/lib/stock-card-produce.ts';

// Evaluate real TS/TSX modules while replacing only external boundaries.
export async function loadModule(relative, bindings, extra = '') {
  const source = await readFile(new URL(relative, import.meta.url), 'utf8');
  const file = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true, relative.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let clean = source;
  for (const statement of [...file.statements].reverse()) if (ts.isImportDeclaration(statement)) clean = clean.slice(0, statement.pos) + clean.slice(statement.end);
  if (relative.endsWith('stock-video-renderer.ts')) clean = clean.replace('import("sharp")', `import(${JSON.stringify(pathToFileURL(createRequire(import.meta.url).resolve('sharp')).href)})`);
  const key = '__effects' + Math.random().toString(36).slice(2);
  globalThis[key] = bindings;
  const code = ts.transpileModule(`const { ${Object.keys(bindings).join(', ')} } = globalThis[${JSON.stringify(key)}];\n${clean}\n${extra}`, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } }).outputText;
  try { return await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`); }
  finally { delete globalThis[key]; }
}

test('AI cards prefer pinned flip including false and isolate unpinned edits', () => {
  const state = { selectedVideoId: 'a', flipHorizontal: true, headline: '', subtitle: '', subtitleConfig: { style: 'off' } };
  assert.equal(buildStockCardAiProducePayload('a', state).flipHorizontal, true);
  assert.equal(buildStockCardAiProducePayload('b', state).flipHorizontal, false);
  for (const flipHorizontal of [false, true]) for (const id of ['a', 'b']) {
    assert.equal(buildStockCardAiProducePayload(id, state, { flipHorizontal }).flipHorizontal, flipHorizontal);
  }
});

function expand(element, out = []) {
  if (!element || typeof element !== 'object') return out;
  if (typeof element.type === 'function') return expand(element.type(element.props), out);
  out.push(element);
  for (const child of React.Children.toArray(element.props?.children)) expand(child, out);
  return out;
}

test('all preview styles mirror only source video/poster layers and retain zoom', async () => {
  const { getStockTimeline } = await import('../src/lib/stock-timeline.ts');
  const subtitles = await import('../src/lib/subtitle-timing.ts');
  const video = props => React.createElement('video', props);
  const remotion = {
    React, getStockTimeline, ...subtitles,
    AbsoluteFill: props => React.createElement('div', props),
    Sequence: props => React.createElement('section', props),
    Video: video, Audio: props => React.createElement('audio', props), Img: props => React.createElement('img', props),
    spring: () => 1, useCurrentFrame: () => 15, useVideoConfig: () => ({ fps: 30 }),
  };
  const { StockFramedVideo } = await loadModule('../src/remotion/StockFramedVideo.tsx', remotion);
  for (const frameStyle of ['none', 'blur_padding', 'modern_card', 'split_screen', 'minimal_glow']) {
    const nodes = expand(StockFramedVideo({ videoSrc: 'source', posterSrc: 'poster', sourceDurationSeconds: 2, outroSrc: 'outro', outroDurationSeconds: 1, logoSrc: 'logo', headline: 'Readable', customOverlaySrc: 'overlay', frameStyle, flipHorizontal: true, patternInterruptZoom: true }));
    const fg = nodes.find(n => n.type === 'video' && n.props.src === 'source' && n.props.volume !== undefined);
    assert.match(fg.props.style.transform, /scaleX\(-1\)/);
    assert.match(fg.props.style.transform, /scale\(1\.0/);
    const poster = nodes.find(n => n.type === 'img' && n.props.src === 'poster');
    assert.match(poster.props.style.transform, /scaleX\(-1\)/);
    if (frameStyle !== 'none') {
      const bg = nodes.find(n => n.type === 'video' && n.props.muted);
      assert.match(bg.props.style.transform, /scaleX\(-1\)/);
    }
    for (const src of ['logo', 'overlay', 'outro']) {
      const layer = nodes.find(n => n.props.src === src);
      assert.ok(layer, src);
      assert.ok(!layer.props.style?.transform?.includes('scaleX'), src + ' must not be mirrored');
    }
    const off = expand(StockFramedVideo({ videoSrc: 'source', posterSrc: 'poster', sourceDurationSeconds: 2, frameStyle }));
    assert.ok(off.every(n => !n.props.style?.transform?.includes('scaleX(-1)')));
  }
});

test('stock effects section preserves trim inputs and wires flip to save, render, preview and hydration', async () => {
  const ui = await readFile(new URL('../src/features/stock/stock-videos-studio.tsx', import.meta.url), 'utf8');
  assert.ok(ui.includes('title="Video efekt"'));
  assert.ok(ui.includes('Yatay çevir (sağ-sol aynala)'));
  assert.ok(ui.includes('Baştan Kes') && ui.includes('Sondan Kes'));
  for (const name of ['handleSaveSettings', 'handleRender', 'handleAiProduceCard']) {
    const start = ui.indexOf('async function ' + name);
    const end = ui.indexOf('\n  async function ', start + 1);
    assert.ok(ui.slice(start, end === -1 ? undefined : end).includes('flipHorizontal'), name);
  }
  assert.match(ui, /inputProps=\{\{[\s\S]*?flipHorizontal/);
  assert.match(ui, /s\.flipHorizontal/);
});

test('render API snapshots flip and worker forwards it without re-reading firm defaults', async () => {
  const saved = [];
  const db = { prepare: sql => ({ get: () => ({ id: 'a', name: 'Source' }), run: (...args) => { saved.push({ sql, args }); return { changes: 1 }; } }) };
  const calls = [];
  const { POST } = await loadModule('../src/app/api/projects/[projectId]/stock-videos/render/route.ts', {
    crypto, fs, path, DatabaseSync, getDatabase: () => db,
    resolveStockRenderWithPinnedSettings: (_db, _id, body) => body,
    triggerProductionWorker: () => {}, runInFifoQueue: (_id, fn) => fn(),
    renderFramedStockVideo: async options => { calls.push(options); return { id: options.jobId }; },
    validateMusicSelection: () => {}, MusicDiscoveryError: class extends Error {},
  });
  const ctx = { params: Promise.resolve({ projectId: 'p' }) };
  for (const flipHorizontal of ['false', null, 1]) {
    assert.equal((await POST(new Request('http://test', { method: 'POST', body: JSON.stringify({ stockVideoId: 'a', flipHorizontal }) }), ctx)).status, 400);
  }
  assert.equal(saved.length, 0);
  for (const async of [false, true]) {
    await POST(new Request('http://test', { method: 'POST', body: JSON.stringify({ stockVideoId: 'a', flipHorizontal: true, async }) }), ctx);
    const insert = saved.findLast(x => x.sql.includes('INSERT INTO generation_jobs'));
    assert.equal(JSON.parse(insert.args[3]).flipHorizontal, true);
  }
  assert.equal(calls[0].flipHorizontal, true);
  const worker = await loadModule('../src/lib/server/production-worker.ts', { getDatabase: () => db, renderFramedStockVideo: async options => calls.push(options) }, 'export { processStockVideoJob };');
  for (const flipHorizontal of [true, false, undefined]) {
    await worker.processStockVideoJob({ id: 'j', project_id: 'p', request_json: JSON.stringify({ sourceStockVideoId: 'a', flipHorizontal }) });
    assert.equal(calls.at(-1).flipHorizontal, flipHorizontal === true);
  }
});

test('real renderer mirrors source and blur but not added branding or outro, retaining trim and audio', { timeout: 180000 }, async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const dir = await mkdtemp(path.join(tmpdir(), 'flip-render-'));
  const cwd = process.cwd();
  const db = new DatabaseSync(':memory:');
  const ffmpeg = args => execFileSync('ffmpeg', ['-v', 'error', '-threads', '1', ...args], { maxBuffer: 16 * 1024 * 1024 });
  const probe = file => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]));
  const pixel = (file, x, y, t = 0.1) => [...ffmpeg(['-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},scale=1:1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'])];
  const rms = (file, t) => {
    const audio = ffmpeg(['-ss', String(t), '-i', file, '-t', '0.1', '-map', '0:a:0', '-ac', '1', '-ar', '44100', '-f', 'f32le', 'pipe:1']);
    let sum = 0;
    for (let i = 0; i < audio.length; i += 4) sum += audio.readFloatLE(i) ** 2;
    return Math.sqrt(sum / (audio.length / 4));
  };
  const red = p => p[0] > p[2] * 2;
  const blue = p => p[2] > p[0] * 2;
  try {
    db.exec(`CREATE TABLE stock_videos (id TEXT, project_id TEXT, name TEXT, drive_file_id TEXT, duration_seconds REAL, metadata_json TEXT);
      CREATE TABLE projects (id TEXT, brand_json TEXT);
      CREATE TABLE project_outro_videos (id TEXT, project_id TEXT, local_path TEXT);
      CREATE TABLE generation_jobs (id TEXT, project_id TEXT, type TEXT, provider TEXT, model TEXT, status TEXT, prompt TEXT, request_json TEXT, progress_json TEXT, created_at TEXT, response_json TEXT, completed_at TEXT, error TEXT);
      INSERT INTO stock_videos VALUES ('a','p','Source','drive',1,'{}'); INSERT INTO projects VALUES ('p','{}');`);
    const source = path.join(dir, 'source.mp4');
    ffmpeg(['-y', '-f', 'lavfi', '-i', 'color=red:s=90x160:r=30:d=0.6,drawbox=x=45:y=0:w=45:h=160:color=blue:t=fill', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.6', '-c:v', 'libx264', '-c:a', 'aac', '-pix_fmt', 'yuv420p', '-shortest', source]);
    db.prepare('INSERT INTO project_outro_videos VALUES (?,?,?)').run('out', 'p', source);
    const bindings = { execFile, promisify, crypto, fs, path, DatabaseSync, getDatabase: () => db, ensureCachedVideo: async () => ({ localPath: source }), shouldRunAutoScriptOnRender: () => false,
      ...(await import('../src/lib/stock-timeline.ts')), ...(await import('../src/lib/stock-render-timing.ts')),
      ...(await import('../src/lib/server/video-composer/branding-overlays.ts')),
      ...(await import('../src/lib/server/video-composer/outro-concat.ts')),
      ...(await import('../src/lib/subtitle-timing.ts')),
      ...(await import('../src/lib/server/stock-ass-subtitles.ts')),
    };
    const { renderFramedStockVideo } = await loadModule('../src/lib/server/stock-video-renderer.ts', bindings);
    process.chdir(dir);
    const logo = await sharp({ create: { width: 40, height: 40, channels: 4, background: '#00ff00' } }).png().toBuffer();
    for (const frameStyle of ['none', 'modern_card']) for (const flipHorizontal of [false, true]) {
      const result = await renderFramedStockVideo({ projectId: 'p', stockVideoId: 'a', frameStyle, flipHorizontal, trimStartSeconds: 1/30, trimEndSeconds: 1/30, patternInterruptZoom: true,
        logoUrl: 'data:image/png;base64,' + logo.toString('base64'), logoPosition: 'top_left', logoSize: 130, headline: 'READABLE', subtitleConfig: { style: 'off' }, outroId: 'out', originalVolume: 0.5 });
      const output = path.join(dir, '.data/video-renders', result.id + '.mp4');
      assert.ok((flipHorizontal ? blue : red)(pixel(output, 270, 1000)), `${frameStyle}: left`);
      assert.ok((flipHorizontal ? red : blue)(pixel(output, 810, 1000)), `${frameStyle}: right`);
      if (frameStyle !== 'none') assert.ok((flipHorizontal ? blue : red)(pixel(output, 10, 1000)), 'blur background');
      const badge = pixel(output, 70, 70);
      assert.ok(badge[1] > badge[0] * 2 && badge[1] > badge[2] * 2, 'logo stays top-left');
      assert.ok(red(pixel(output, 270, 1000, 0.7)), 'outro is not mirrored');
      const streams = probe(output).streams;
      assert.equal(streams.find(s => s.codec_type === 'video').width, 1080);
      assert.equal(streams.find(s => s.codec_type === 'video').height, 1920);
      assert.equal(streams.filter(s => s.codec_type === 'audio').length, 1);
      assert.ok(Math.abs(rms(output, 0.1) / (rms(source, 0.15) * 0.5) - 1) < 0.15, 'source gain unchanged');
      assert.ok(Math.abs(rms(output, 0.7) / rms(source, 0.15) - 1) < 0.15, 'outro gain unchanged');
      assert.ok(Math.abs(result.durationSeconds - (0.6 - 2/30 + 0.6)) <= 1/30);
      const job = db.prepare('SELECT request_json FROM generation_jobs WHERE id=?').get(result.id);
      assert.equal(JSON.parse(job.request_json).flipHorizontal, flipHorizontal);
    }
  } finally { process.chdir(cwd); db.close(); await rm(dir, { recursive: true, force: true }); }
});
