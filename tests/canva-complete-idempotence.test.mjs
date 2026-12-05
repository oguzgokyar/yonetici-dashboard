import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';
const require = createRequire(import.meta.url);

test('overlapping completion cannot reset video_exporting or dispatch a second export', async () => {
  let status = 'running';
  let records = 0;
  let exportsStarted = 0;
  let releaseExport;
  const pendingExport = new Promise(resolve => { releaseExport = resolve; });
  const manifest = { contentType: 'reels_video', designId: 'design', pageCount: 1, width: 1, height: 1, exports: [{ position: 1 }] };
  const db = { prepare(sql) { return {
    get: () => ({ id: 'job', project_id: 'project', status, request_json: JSON.stringify({ contentType: 'reels_video', slideCount: 1, width: 1, height: 1 }) }),
    run: () => {
      if (sql.includes("status='video_exporting'")) status = 'video_exporting';
      if (sql.includes("status='complete'")) status = 'complete';
      return { changes: 1 };
    },
  }; } };
  const stubs = {
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/canva-config': { getCanvaConfig: () => ({ callbackToken: 'token' }), createJobCallbackToken: () => 'token', verifyCallbackToken: () => true },
    '@/lib/server/hermes-canva-task': { validateManifestAgainstJob() {} },
    '@/lib/server/canva-package-service': {
      validateCompletionManifest: () => manifest,
      saveSinglePackageAsset: async () => ({ width: 1, height: 1 }),
      recordPackageCompletionTransaction: () => { records++; status = 'complete'; return { packageId: 'package' }; },
    },
    '@/lib/server/canva-video-service': { exportPackageVideoHelper: async () => { exportsStarted++; await pendingExport; return { ok: true }; } },
    '@/lib/server/production-worker': { finishCanvaCoordination: async () => {} },
  };
  const output = ts.transpile(fs.readFileSync(new URL('../src/app/api/internal/hermes-canva/jobs/[jobId]/complete/route.ts', import.meta.url), 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true });
  const route = {};
  new Function('require', 'exports', output)(name => stubs[name] || require(name), route);
  let resumeSecond;
  const secondForm = new Promise(resolve => { resumeSecond = resolve; });
  const form = { get: key => key === 'manifest' ? '{}' : new Blob(['x']) };
  const request = formData => ({ headers: new Headers(), formData });
  const context = { params: Promise.resolve({ jobId: 'job' }) };
  const second = route.POST(request(() => secondForm), context);
  await new Promise(resolve => setImmediate(resolve));
  const first = route.POST(request(async () => form), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status, 'video_exporting');
  resumeSecond(form);
  await new Promise(resolve => setImmediate(resolve));
  const observed = { records, exportsStarted, status };
  releaseExport();
  const [firstResponse, secondResponse] = await Promise.all([first, second]);
  assert.deepEqual(observed, { records: 1, exportsStarted: 1, status: 'video_exporting' });
  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 409);
});
