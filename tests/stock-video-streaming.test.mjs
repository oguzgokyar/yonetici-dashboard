import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

async function loadGoogleDriveWithMocks({ cacheDir, db, fetchImpl }) {
  const ts = (await import('typescript')).default;
  const original = await readFile(new URL('../src/lib/server/google-drive.ts', import.meta.url), 'utf8');
  const stockDriveArch = await import('../src/lib/stock-drive-architecture.ts');

  globalThis.__driveTest = {
    getDatabase: () => db,
    decryptSecret: (v) => v,
    encryptSecret: (v) => v,
    buildDirectChildFolderQuery: stockDriveArch.buildDirectChildFolderQuery,
    chunkFolderIds: stockDriveArch.chunkFolderIds,
    fetchImpl,
  };

  const injected =
    'const { getDatabase, decryptSecret, encryptSecret, buildDirectChildFolderQuery, chunkFolderIds, fetchImpl } = globalThis.__driveTest;\n' +
    'const fetch = fetchImpl;\n';

  const patchedSource = original
    .replace(/^import .*;$/gm, (line) => (line.includes('"node:') || line.includes("'node:") ? line : ''))
    .replace(/const CACHE_DIR = .*;/, `const CACHE_DIR = ${JSON.stringify(cacheDir)};`);

  const code = ts.transpileModule(injected + patchedSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;

  return import(`data:text/javascript;base64,${Buffer.from(code + '\n//' + Math.random()).toString('base64')}`);
}

test('google-drive ensureCachedVideo deduplicates concurrent downloads and proxyDriveVideoRange forwards Range without about ping', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = await mkdtemp(path.join(tmpdir(), 'drive-stream-'));
  const cacheDir = path.join(dir, 'cache');
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE stock_drive_configs (project_id TEXT PRIMARY KEY, account_id TEXT);
    CREATE TABLE drive_accounts (id TEXT PRIMARY KEY, encrypted_token_json TEXT, status TEXT, last_validated_at TEXT, last_error TEXT, updated_at TEXT);
  `);
  db.prepare('INSERT INTO stock_drive_configs VALUES (?, ?)').run('proj1', 'acc1');
  db.prepare('INSERT INTO drive_accounts VALUES (?, ?, ?, ?, ?, ?)').run(
    'acc1',
    JSON.stringify({ access_token: 'tok-fresh', expiry_date: Date.now() + 3_600_000 }),
    'active',
    null,
    null,
    new Date().toISOString()
  );

  const calls = [];
  const payload = Buffer.alloc(4096, 65);
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), range: init.headers?.Range || init.headers?.range || null });
    if (String(url).includes('/about')) {
      throw new Error('about ping should be skipped when expiry_date is fresh');
    }
    if (init.headers?.Range) {
      return new Response(payload.subarray(0, 1024), {
        status: 206,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Range': 'bytes 0-1023/4096',
          'Content-Length': '1024',
        },
      });
    }
    await new Promise((r) => setTimeout(r, 40));
    return new Response(payload, {
      status: 200,
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(payload.length) },
    });
  };

  try {
    const drive = await loadGoogleDriveWithMocks({ cacheDir, db, fetchImpl });
    assert.equal(typeof drive.proxyDriveVideoRange, 'function', 'must export proxyDriveVideoRange');
    assert.equal(typeof drive.triggerBackgroundVideoCache, 'function', 'must export triggerBackgroundVideoCache');
    assert.equal(typeof drive.getCachedVideoPath, 'function', 'must export getCachedVideoPath');

    // Range proxy succeeds with 0 /about calls and forwards Range
    const proxied = await drive.proxyDriveVideoRange({
      fileId: 'file123',
      projectId: 'proj1',
      rangeHeader: 'bytes=0-1023',
    });
    assert.equal(proxied.status, 206);
    assert.equal(proxied.headers.get('content-range'), 'bytes 0-1023/4096');
    const chunk = Buffer.from(await proxied.arrayBuffer());
    assert.equal(chunk.length, 1024);

    // 3 concurrent ensureCachedVideo calls must trigger only 1 download fetch
    const callsBefore = calls.length;
    const [r1, r2, r3] = await Promise.all([
      drive.ensureCachedVideo('file123', 'proj1'),
      drive.ensureCachedVideo('file123', 'proj1'),
      drive.ensureCachedVideo('file123', 'proj1'),
    ]);
    assert.equal(calls.length - callsBefore, 1, 'concurrent ensureCachedVideo calls must share single upstream download');
    assert.equal(r1.localPath, r2.localPath);
    assert.equal(r2.localPath, r3.localPath);
    assert.equal(existsSync(r1.localPath), true);
  } finally {
    delete globalThis.__driveTest;
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('stock video stream handler streams Range immediately on cache miss and serves cached bytes with ETag/304/416', async () => {
  const modUrl = new URL('../src/lib/server/stock-video-stream.ts', import.meta.url);
  assert.ok(existsSync(modUrl), 'stock-video-stream.ts must exist');
  const { createStockVideoStreamHandler } = await import(modUrl.href);

  const dir = await mkdtemp(path.join(tmpdir(), 'stream-handler-'));
  const cachedFile = path.join(dir, 'cached.mp4');
  const sampleBytes = Buffer.from('0123456789'.repeat(200)); // 2000 bytes (> 1000)
  await writeFile(cachedFile, sampleBytes);

  let bgTriggered = 0;
  let proxyCalls = 0;
  let updatedLocalPath = '';

  const missHandler = createStockVideoStreamHandler({
    findVideo: async () => ({
      id: 'v1',
      project_id: 'p1',
      drive_file_id: 'd1',
      name: 'demo.mp4',
      mime_type: 'video/mp4',
      local_path: '',
    }),
    getCachedVideoPath: () => null,
    markCachedPath: async (_id, localPath) => { updatedLocalPath = localPath; },
    triggerBackgroundVideoCache: (_fileId, _projectId, onCached) => {
      bgTriggered += 1;
      onCached?.(cachedFile);
    },
    proxyDriveVideoRange: async ({ rangeHeader }) => {
      proxyCalls += 1;
      return new Response(sampleBytes.subarray(0, 512), {
        status: rangeHeader ? 206 : 200,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Range': 'bytes 0-511/2000',
          'Content-Length': '512',
        },
      });
    },
  });

  try {
    const missRes = await missHandler(
      new Request('http://localhost/api/projects/p1/stock-videos/v1', {
        headers: { range: 'bytes=0-511' },
      }),
      'p1',
      'v1'
    );
    assert.equal(missRes.status, 206);
    assert.equal(proxyCalls, 1);
    assert.equal(bgTriggered, 1);
    assert.equal(updatedLocalPath, cachedFile);
    assert.equal(missRes.headers.get('accept-ranges'), 'bytes');
    assert.ok((missRes.headers.get('cache-control') || '').includes('max-age='));
    assert.equal((await missRes.arrayBuffer()).byteLength, 512);

    // Cache HIT handler
    const hitHandler = createStockVideoStreamHandler({
      findVideo: async () => ({
        id: 'v2',
        project_id: 'p1',
        drive_file_id: 'd2',
        name: 'cached.mp4',
        mime_type: 'video/mp4',
        local_path: cachedFile,
      }),
      getCachedVideoPath: () => cachedFile,
      markCachedPath: async () => {},
      triggerBackgroundVideoCache: () => assert.fail('must not trigger background download on cache hit'),
      proxyDriveVideoRange: async () => assert.fail('must not proxy Drive on cache hit'),
    });

    const hitRes = await hitHandler(
      new Request('http://localhost/api/projects/p1/stock-videos/v2', {
        headers: { range: 'bytes=10-109' },
      }),
      'p1',
      'v2'
    );
    assert.equal(hitRes.status, 206);
    const etag = hitRes.headers.get('etag');
    assert.ok(etag, 'cache hit must return ETag');
    assert.equal(hitRes.headers.get('content-range'), 'bytes 10-109/2000');
    assert.ok((hitRes.headers.get('cache-control') || '').includes('max-age=86400'));
    assert.equal((await hitRes.arrayBuffer()).byteLength, 100);

    // 304 Not Modified on matching ETag
    const notMod = await hitHandler(
      new Request('http://localhost/api/projects/p1/stock-videos/v2', {
        headers: { 'if-none-match': etag },
      }),
      'p1',
      'v2'
    );
    assert.equal(notMod.status, 304);

    // 416 on out-of-bounds range
    const oob = await hitHandler(
      new Request('http://localhost/api/projects/p1/stock-videos/v2', {
        headers: { range: 'bytes=5000-6000' },
      }),
      'p1',
      'v2'
    );
    assert.equal(oob.status, 416);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('stock-video-poster persists thumbnails to diskCacheDir and serves across restarts without Drive fetch', async () => {
  const { createStockVideoPoster } = await import('../src/lib/server/stock-video-poster.ts');
  const sharp = (await import('sharp')).default;
  const dir = await mkdtemp(path.join(tmpdir(), 'poster-disk-'));
  const diskCacheDir = path.join(dir, 'posters');
  await mkdir(diskCacheDir, { recursive: true });

  const pngBytes = await sharp({
    create: { width: 40, height: 40, channels: 3, background: { r: 109, g: 93, b: 252 } },
  }).png().toBuffer();

  let fetchCalls = 0;
  const mockFetch = async (url) => {
    fetchCalls += 1;
    if (String(url).includes('fields=thumbnailLink')) {
      return new Response(JSON.stringify({ thumbnailLink: 'https://lh3.googleusercontent.com/poster123' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(pngBytes, {
      status: 200,
      headers: { 'content-type': 'image/png', 'content-length': String(pngBytes.length) },
    });
  };

  try {
    const poster1 = createStockVideoPoster({
      findVideo: async () => ({ id: 'v1', project_id: 'p1', drive_file_id: 'drive_p1', updated_at: '2026-11-29' }),
      getAccessToken: async () => 'tok',
      fetch: mockFetch,
      diskCacheDir,
    });
    const res1 = await poster1(new Request('http://localhost/poster'), 'p1', 'v1');
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('content-type'), 'image/webp');
    assert.equal(fetchCalls, 2);
    assert.equal(existsSync(path.join(diskCacheDir, 'drive_p1.webp')), true, 'poster must be persisted to diskCacheDir');

    // Simulate process restart with fresh handler (empty RAM cache)
    const poster2 = createStockVideoPoster({
      findVideo: async () => ({ id: 'v1', project_id: 'p1', drive_file_id: 'drive_p1', updated_at: '2026-11-29' }),
      getAccessToken: async () => assert.fail('must not request Drive token when disk poster exists'),
      fetch: async () => assert.fail('must not fetch from Drive when disk poster exists'),
      diskCacheDir,
    });
    const res2 = await poster2(new Request('http://localhost/poster'), 'p1', 'v1');
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('content-type'), 'image/webp');
    assert.ok((await res2.arrayBuffer()).byteLength > 20);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
