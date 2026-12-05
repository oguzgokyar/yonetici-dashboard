import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const require = createRequire(import.meta.url);

function loadRoute(stubs) {
  const code = fs.readFileSync(
    new URL('../src/app/api/projects/[projectId]/canva/refine-prompt/route.ts', import.meta.url),
    'utf8'
  );
  const transpiled = ts.transpile(code, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  });

  const moduleObj = { exports: {} };
  const mockRequire = (id) => {
    if (id === 'next/server') {
      return {
        NextResponse: {
          json: (data, init) => ({
            status: init?.status || 200,
            json: async () => data,
          }),
        },
      };
    }
    if (stubs[id]) return stubs[id];
    return require(id);
  };

  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(mockRequire, moduleObj, moduleObj.exports);
  return moduleObj.exports;
}

test('refine-prompt route returns 404 when project not found', async () => {
  const route = loadRoute({
    '@/lib/server/canva-config': { isCanvaStudioEnabled: () => true },
    '@/lib/server/database': {
      getDatabase: () => ({
        prepare: () => ({ get: () => undefined }),
      }),
    },
    '@/lib/server/canva-prompt-refiner': { refineCanvaPrompt: async () => {} },
  });

  const req = { json: async () => ({ prompt: 'Test' }) };
  const ctx = { params: Promise.resolve({ projectId: 'nonexistent' }) };

  const res = await route.POST(req, ctx);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.message, 'Proje bulunamadı.');
});

test('refine-prompt route returns 400 when prompt is empty', async () => {
  const route = loadRoute({
    '@/lib/server/canva-config': { isCanvaStudioEnabled: () => true },
    '@/lib/server/database': {
      getDatabase: () => ({
        prepare: () => ({ get: () => ({ id: 'p1' }) }),
      }),
    },
    '@/lib/server/canva-prompt-refiner': { refineCanvaPrompt: async () => {} },
  });

  const req = { json: async () => ({ prompt: '   ' }) };
  const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

  const res = await route.POST(req, ctx);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.ok, false);
});

test('refine-prompt route returns 200 with refined prompt', async () => {
  const route = loadRoute({
    '@/lib/server/canva-config': { isCanvaStudioEnabled: () => true },
    '@/lib/server/database': {
      getDatabase: () => ({
        prepare: () => ({ get: () => ({ id: 'p1', brand_concept_json: '{}' }) }),
      }),
    },
    '@/lib/server/canva-prompt-refiner': {
      refineCanvaPrompt: async (input) => ({
        refinedPrompt: 'Refined prompt for ' + input.prompt,
        originalPrompt: input.prompt,
        slideCount: input.slideCount,
        characterCount: 40,
      }),
    },
  });

  const req = {
    json: async () => ({
      prompt: 'Girişimci çocuk',
      contentType: 'instagram_carousel',
      slideCount: 6,
    }),
  };
  const ctx = { params: Promise.resolve({ projectId: 'p1' }) };

  const res = await route.POST(req, ctx);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(body.refinedPrompt.includes('Girişimci çocuk'));
  assert.equal(body.slideCount, 6);
});
