import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const nativeRequire = createRequire(import.meta.url);
const root = path.resolve(new URL('..', import.meta.url).pathname);

// Run the actual helper, config, and coordinator; only SQLite/provider I/O and time are faked.
function fixture({ pkg = { canva_design_id: 'design', item_count: 1 }, dbError, dispatch, status } = {}) {
  const claims = new Set();
  const calls = [];
  let now = 0;
  const database = { prepare(sql) {
    if (dbError) throw dbError;
    return { get: () => pkg, run: () => ({ changes: 1 }) };
  } };
  const fetch = async (url, options) => {
    calls.push(url);
    if (url.endsWith('/v1/acquire')) {
      claims.add(JSON.parse(options.body).claim_id);
      return Response.json({ acquired: true });
    }
    if (url.endsWith('/v1/release')) {
      claims.delete(JSON.parse(options.body).claim_id);
      return Response.json({ released: true });
    }
    if (url.endsWith('/v1/runs')) return dispatch ? dispatch() : Response.json({ run_id: 'run' }, { status: 202 });
    if (url.endsWith('/v1/runs/run')) return Response.json(status || { status: 'running' });
    throw new Error('Download failed');
  };
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file);
    const exports = {};
    cache.set(file, exports);
    const code = ts.transpile(fs.readFileSync(file, 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true });
    new Function('require', 'exports', 'fetch', 'setTimeout', 'Date', code)(
      name => name.startsWith('@/') ? load(path.join(root, 'src', name.slice(2) + '.ts')) : nativeRequire(name),
      exports, fetch, resolve => { now += 4000; resolve(); }, class extends Date { static now() { return now; } },
    );
    return exports;
  }
  return { claims, calls, run: () => load(path.join(root, 'src/lib/server/canva-video-service.ts')).exportPackageVideoHelper({ database, packageId: 'package', projectId: 'project' }) };
}

test('uncertain dispatched states retain the reservation', async t => {
  for (const [name, options] of [
    ['dispatch transport failure', { dispatch: () => { throw new Error('network timeout'); } }],
    ['accepted without run ID', { dispatch: () => Response.json({}, { status: 202 }) }],
    ['ambiguous server failure', { dispatch: () => Response.json({}, { status: 500 }) }],
    ['poll timeout', {}],
  ]) {
    await t.test(name, async () => {
      const f = fixture(options);
      await assert.rejects(f.run());
      assert.equal(f.claims.size, 1, 'unknown remote state must stay reserved');
    });
  }
});

test('terminal remote outcomes release even when export processing fails', async t => {
  for (const status of [
    { status: 'failed', error: 'export failed' },
    { status: 'cancelled' },
    { status: 'completed', output: 'no video' },
    { status: 'completed', output: 'https://provider/result.mp4' },
  ]) {
    await t.test(status.status + ':' + (status.output || ''), async () => {
      const f = fixture({ status });
      await assert.rejects(f.run());
      assert.equal(f.claims.size, 0, 'known stopped remote work must release');
    });
  }
});

test('invalid provider config is a proven local failure', async () => {
  const previous = process.env.HERMES_AGENT_BASE_URL;
  process.env.HERMES_AGENT_BASE_URL = 'not-a-url';
  try {
    const f = fixture();
    await assert.rejects(f.run());
    assert.equal(f.claims.size, 0);
    assert.equal(f.calls.filter(url => url.endsWith('/v1/runs')).length, 0);
  } finally { process.env.HERMES_AGENT_BASE_URL = previous; }
});

process.env.HEAVY_JOB_COORDINATOR_URL = 'http://coordinator';
process.env.HEAVY_JOB_COORDINATOR_TOKEN = 'test-token';
process.env.HERMES_AGENT_BASE_URL = 'http://provider';

test('proven local pre-dispatch errors release the actual durable reservation', async t => {
  for (const [name, options, message] of [
    ['missing package', { pkg: null }, /Paket bulunamadı/],
    ['missing design ID', { pkg: {} }, /tasarım kimliği/],
    ['SQLite failure', { dbError: new Error('sqlite failed') }, /sqlite failed/],
  ]) {
    await t.test(name, async () => {
      const f = fixture(options);
      await assert.rejects(f.run(), message);
      assert.equal(f.claims.size, 0, 'proven pre-dispatch failure must not retain claim');
      assert.equal(f.calls.filter(url => url.endsWith('/v1/runs')).length, 0);
    });
  }
});
