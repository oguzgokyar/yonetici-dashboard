import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const require = createRequire(import.meta.url);

function load(file, stubs = {}) {
  const code = ts.transpile(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'), {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  });
  const exports = {};
  new Function('require', 'exports', code)(id => stubs[id] || require(id), exports);
  return exports;
}

const task = load('src/lib/server/hermes-canva-task.ts');

function buildPrompt() {
  return task.buildHermesCanvaTaskPrompt({
    jobId: 'job-1',
    projectId: 'project-1',
    prompt: '[SLAYT 1] Kanca: "Test"',
    contentType: 'instagram_carousel',
    slideCount: 6,
    callbackBaseUrl: 'https://example.test',
    callbackToken: 'secret-token',
  });
}

test('Canva machine prompt forbids reusing or copying another design after generation failure', () => {
  const prompt = buildPrompt();
  assert.match(prompt, /copy_design/);
  assert.match(prompt, /YASAK/);
  assert.match(prompt, /EN FAZLA 2 yeniden deneme/);
  assert.match(prompt, /format="Instagram Post \(Portrait\)"/);
});

test('Canva machine prompt requests master-resolution exports and only real MCP tool names', () => {
  const prompt = buildPrompt();
  assert.match(prompt, /mcp__canva__export_design/);
  assert.doesNotMatch(prompt, /signed thumbnail URL'lerini al/);
  for (const ghost of ['get_design_content', 'start_editing_transaction', 'perform_editing_operations', 'commit_editing_transaction', 'get_design_thumbnail ']) {
    assert.ok(!prompt.includes(ghost), `prompt must not reference non-existent tool ${ghost}`);
  }
  assert.doesNotMatch(prompt, /terminal aracını kullanma/);
});

test('complete route failure path moves progress_json to failed with the real error', async () => {
  const updates = [];
  const db = { prepare(sql) { return {
    get: () => ({ id: 'job', project_id: 'project', status: 'uploading', request_json: JSON.stringify({ contentType: 'instagram_carousel', slideCount: 1, width: 1080, height: 1350 }) }),
    run: (...args) => { updates.push({ sql, args }); return { changes: 1 }; },
  }; } };
  const manifest = { contentType: 'instagram_carousel', designId: 'D', pageCount: 1, width: 1080, height: 1350, exports: [{ position: 1, name: 'slide-01' }] };
  const route = load('src/app/api/internal/hermes-canva/jobs/[jobId]/complete/route.ts', {
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/canva-config': { getCanvaConfig: () => ({ callbackToken: 't' }), createJobCallbackToken: () => 't', verifyCallbackToken: () => true },
    '@/lib/server/hermes-canva-task': { validateManifestAgainstJob() {} },
    '@/lib/server/canva-package-service': {
      validateCompletionManifest: () => manifest,
      saveSinglePackageAsset: async () => ({ assetId: 'a', extension: 'png', width: 400, height: 500 }),
      recordPackageCompletionTransaction: () => { throw new Error('should not record'); },
    },
    '@/lib/server/canva-video-service': { exportPackageVideoHelper: async () => ({ ok: true }) },
    '@/lib/server/production-worker': { finishCanvaCoordination: async () => {} },
  });
  const form = { get: key => key === 'manifest' ? '{}' : new Blob(['x']) };
  const res = await route.POST({ headers: new Headers(), formData: async () => form }, { params: Promise.resolve({ jobId: 'job' }) });
  assert.equal(res.status, 500);
  const failUpdate = updates.find(u => u.sql.includes("status='failed'"));
  assert.ok(failUpdate, 'job must be marked failed');
  assert.match(failUpdate.sql, /progress_json=\?/);
  const progress = JSON.parse(failUpdate.args[1]);
  assert.equal(progress.phase, 'failed');
  assert.match(progress.detail, /1080x1350 yerine 400x500/);
});
