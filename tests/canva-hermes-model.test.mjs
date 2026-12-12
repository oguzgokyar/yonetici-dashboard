import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const require = createRequire(import.meta.url);
function load(file, stubs = {}, expose = '') {
  const code = ts.transpile(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8') + expose, {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  });
  const exports = {};
  new Function('require', 'exports', code)(id => {
    if (Object.hasOwn(stubs, id)) return stubs[id];
    if (id === 'server-only') return {};
    return require(id);
  }, exports);
  return exports;
}

test('all direct Canva Hermes run payloads use the shared selected-model builder', () => {
  const files = [
    'src/app/api/projects/[projectId]/canva/packages/[packageId]/refine/route.ts',
    'src/app/api/projects/[projectId]/canva/packages/[packageId]/sync/route.ts',
    'src/lib/server/canva-video-service.ts',
  ];
  for (const file of files) {
    const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.ok(source.includes('buildCanvaHermesPayload'), file + ' must use the shared model builder');
    assert.ok(!source.includes('model: "hermes-agent"'), file + ' must not select the gateway default');
  }
});

test('Canva dispatch uses the saved prompt model instead of the Hermes default', async () => {
  let received;
  const client = load('src/lib/server/hermes-agent-client.ts', {
    './canva-config': { getCanvaConfig: () => ({ baseUrl: 'http://hermes', apiKey: 'gateway-key' }), redactSensitiveText: s => s },
    './hermes-agent-client-runtime': { requestWithAcknowledgementTimeout: async (url, init) => {
      received = { url, body: JSON.parse(init.body), headers: init.headers };
      return Response.json({ run_id: 'run-test' }, { status: 202 });
    } },
  });
  const result = await client.dispatchHermesCanvaTask({ taskPrompt: 'Canva task', model: 'selected-model-exact' });
  assert.equal(result.runId, 'run-test');
  assert.equal(received.body.model, 'selected-model-exact');
  assert.equal(received.body.input, 'Canva task');
  assert.equal(received.headers.Authorization, 'Bearer gateway-key');
});

function modelModule(readRow) {
  return load('src/lib/server/canva-hermes-model.ts', {
    '@/lib/server/database': { getDatabase: () => ({ prepare: sql => {
      assert.match(sql, /provider\s*=\s*'cliproxy'/);
      assert.match(sql, /enabled\s*=\s*1/);
      return { get: readRow };
    } }) },
  });
}

test('Canva payload reads the current saved prompt model on every new dispatch', () => {
  let row = { text_model: 'first-model' };
  const models = modelModule(() => row);
  assert.deepEqual(models.buildCanvaHermesPayload('task one'), { model: 'first-model', input: 'task one' });
  row = { text_model: 'second-model-exact' };
  assert.deepEqual(models.buildCanvaHermesPayload('task two'), { model: 'second-model-exact', input: 'task two' });
});

test('Canva refuses missing, disabled or virtual prompt model without falling back', () => {
  for (const row of [undefined, { text_model: '' }, { text_model: '  ' }, { text_model: 'hermes-agent' }]) {
    assert.throws(() => modelModule(() => row).getCanvaHermesModel(), /Varsayılan prompt modelini/);
  }
});

test('Canva production worker passes selected model to Hermes and records it', async () => {
  const writes = [];
  let dispatched;
  const worker = load('src/lib/server/production-worker.ts', {
    '@/lib/server/database': { getDatabase: () => ({ prepare: sql => ({ run: (...args) => { writes.push({ sql, args }); return { changes: 1 }; } }) }) },
    '@/lib/server/heavy-job-coordinator': {},
    '@/lib/server/stock-video-renderer': {},
    '@/lib/server/canva-config': { getCanvaConfig: () => ({}), createJobCallbackToken: () => '' },
    '@/lib/server/hermes-canva-task': { buildHermesCanvaTaskPrompt: () => 'task' },
    '@/lib/server/hermes-agent-client': { dispatchHermesCanvaTask: async options => { dispatched = options; return { dispatched: true, runId: 'run' }; } },
    '@/lib/server/canva-hermes-model': modelModule(() => ({ text_model: 'selected-worker-model' })),
    '@/lib/server/google-vids-service': {},
    '@/lib/server/flow-engine/flow-engine-job': {},
    '@/lib/server/rss-video-composer': {},
  });
  const old = process.env.CANVA_CALLBACK_BASE_URL;
  process.env.CANVA_CALLBACK_BASE_URL = 'http://callback';
  try {
    await worker.runCanvaLifetime({ id: 'job', project_id: 'p', prompt: 'task', request_json: '{}' });
    assert.equal(dispatched.model, 'selected-worker-model');
    assert.ok(writes.some(write => write.sql.includes('model=') && write.args.includes('selected-worker-model')));
  } finally {
    if (old === undefined) delete process.env.CANVA_CALLBACK_BASE_URL;
    else process.env.CANVA_CALLBACK_BASE_URL = old;
  }
});

test('Canva PNG and MP4 fallback requests send the saved model without changing direct bridge exports', async () => {
  const cases = [
    ['src/app/api/projects/[projectId]/canva/packages/[packageId]/refine/route.ts', 'exportCanvaDesignPages'],
    ['src/app/api/projects/[projectId]/canva/packages/[packageId]/sync/route.ts', 'fetchCanvaExportUrls'],
    ['src/lib/server/canva-video-service.ts', 'fetchCanvaVideoExportUrl'],
  ];
  const originalFetch = globalThis.fetch;
  try {
    for (const [file, name] of cases) {
      let body;
      globalThis.fetch = async (url, init) => {
        body = JSON.parse(init.body);
        return Response.json({ error: 'stop after payload capture' }, { status: 400 });
      };
      const stubs = {
        'node:http': { request() { throw new Error('bridge unavailable'); } },
        '@/lib/server/canva-hermes-model': modelModule(() => ({ text_model: 'saved-fallback-model' })),
        '@/lib/server/canva-account-pool': { getNextAvailableCanvaAccount: () => null },
      };
      const code = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
      for (const match of code.matchAll(/from "(@\/[^\"]+)"/g)) stubs[match[1]] ??= {};
      const loaded = load(file, stubs, `\nexport { ${name} as testExport };`);
      await loaded.testExport('design', 'http://hermes', 'gateway-key').catch(() => undefined);
      assert.equal(body.model, 'saved-fallback-model', file);
      assert.ok(body.input.includes('design'));
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
