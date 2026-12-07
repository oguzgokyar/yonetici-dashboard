import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from '/opt/data/backlink-pilot/node_modules/playwright/index.mjs';

const cssRaw = fs
  .readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8')
  .replace(/@import\s+url\([^)]+\);?/g, '');

const studioStubPlugin = {
  name: 'strategy-studio-test-stubs',
  setup(b) {
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({
      path: 'next-navigation-stub',
      namespace: 'test-stub',
    }));
    b.onLoad({ filter: /^next-navigation-stub$/, namespace: 'test-stub' }, () => ({
      contents: `export function useRouter() { return { push: (url) => { window.__pushedRoutes = window.__pushedRoutes || []; window.__pushedRoutes.push(url); } }; }`,
      loader: 'js',
    }));
    b.onResolve({ filter: /^\.\/(platform-growth-panel|series-planner)$/ }, (args) => ({
      path: args.path,
      namespace: 'test-stub',
    }));
    b.onLoad({ filter: /^\.\/(platform-growth-panel|series-planner)$/, namespace: 'test-stub' }, () => ({
      contents: `export function PlatformGrowthPanel() { return null; } export function SeriesPlanner() { return null; }`,
      loader: 'js',
    }));
  },
};

async function compileStudioBundle() {
  const result = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { StrategyStudio } from './src/features/strategy/strategy-studio';

        window.__renderSeq = 0;
        window.__renderStudio = (projectId, { remount = false } = {}) => {
          const el = document.getElementById('root');
          if (remount && window.__root) {
            window.__root.unmount();
            window.__root = null;
          }
          if (!window.__root) {
            window.__root = createRoot(el);
          }
          const key = remount ? projectId + ':' + (++window.__renderSeq) : projectId;
          window.__root.render(React.createElement(StrategyStudio, { key, projectId }));
        };
      `,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    bundle: true,
    platform: 'browser',
    write: false,
    tsconfig: 'tsconfig.json',
    plugins: [studioStubPlugin],
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });
  return result.outputFiles[0].text;
}

const EMPTY_COLUMNS = {
  vertical_video: { suggested: [], hidden: [] },
  carousel: { suggested: [], hidden: [] },
  single_post: { suggested: [], hidden: [] },
  engagement: { suggested: [], hidden: [] },
};

const SAMPLE_PROVENANCE = {
  engineMode: 'specialist_prompt',
  model: 'configured-test-model',
  generatedAt: '2026-12-07T09:30:00.000Z',
  specialists: [
    {
      slug: 'business-strategist',
      name: 'Business Strategist',
      source: 'specialized/business-strategist.md',
      fingerprint: 'fp-business-1234',
    },
    {
      slug: 'brand-guardian',
      name: 'Brand Guardian',
      source: 'design/design-brand-guardian.md',
      fingerprint: 'fp-guardian-5678',
    },
    {
      slug: 'social-media-research',
      name: 'Social Media Research',
      source: 'social-media/social-media-research/SKILL.md#stage-1-4',
      fingerprint: 'fp-research-90ab',
    },
  ],
};

const SAMPLE_SOURCES = [
  {
    url: 'https://atolye.example/',
    title: 'Atölye Hanem',
    fetchedAt: '2026-12-07T09:29:00.000Z',
  },
  {
    url: 'https://atolye.example/hakkimizda',
    title: 'Hakkımızda',
    fetchedAt: '2026-12-07T09:29:02.000Z',
  },
];

const SAMPLE_GENERATED_TEXT = `Atölye Hanem, 7–14 yaş arası çocuklar için erişilebilir malzemelerle uygulamalı Maker deneyimi sunar.

1. Marka Değer Vaadi
Ana vaat: Karton ve basit mekanizmalarla üreten çocuklar.

2. Stratejik Niş ve Konumlandırma
Uygulamalı Maker & STEM eğitimi.

3. Marka DNA'sı
Yaparak öğrenme ve güvenli üretim.

4. Dört Temel İçerik Sütunu
Evde Maker, Dijital Üretim, Çocuk Girişimciliği, Değerler.

5. Slogan ve Motto
Dünyayı ellerinle inşa et.`;

function makeGetResponse(overrides = {}) {
  const { workspaceOverrides, strategyOverrides, ...rest } = overrides;
  return {
    success: true,
    hasStrategy: false,
    initialData: {
      brandName: 'Atölye Hanem',
      brandDescription: '',
      socialChannels: ['Instagram', 'TikTok'],
      competitors: ['@elle_girilen'],
    },
    columns: EMPTY_COLUMNS,
    brandDescriptionWorkspace: {
      description: '',
      revision: 0,
      source: 'none',
      provenance: null,
      sources: [],
      warnings: [],
      strategyStale: false,
      activeRun: null,
      latestRun: null,
      ...workspaceOverrides,
    },
    ...(strategyOverrides
      ? {
          hasStrategy: true,
          strategy: {
            brandName: 'Atölye Hanem',
            brandDescription: '',
            socialChannels: ['Instagram', 'TikTok'],
            competitors: ['@elle_girilen'],
            brandIdentity: {
              tone: 'Samimi',
              valueProposition: 'Değer vaadi',
              positioning: 'Konum',
              keyMessaging: 'Mesaj',
            },
            competitorAnalysis: {
              contentGaps: [],
              viralPatternsToAdapt: [],
              differentiationAngle: 'Fark',
            },
            audienceVoc: {
              targetPersona: 'Ebeveyn',
              painPoints: [],
              frequentQuestions: [],
              winningHooks: [],
            },
            growthStrategy: {
              primaryPillars: ['Maker'],
              weeklyPostingPlan: 'Haftada 3',
              channelPriorities: ['Instagram'],
              conversionFunnel: 'Reels -> DM',
            },
            generationStatus: 'completed',
            updatedAt: '2026-12-07T08:00:00.000Z',
            ...strategyOverrides,
          },
        }
      : {}),
    ...rest,
  };
}

async function openStudioPage(bundleCode, viewport = { width: 1440, height: 900 }) {
  const browser = await chromium.launch({
    executablePath: '/opt/data/bin/chromium',
    headless: true,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === 'https://strategy-test.local/') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="tr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>${cssRaw}</style></head><body><div class="content-area"><div id="root"></div></div></body></html>`,
      });
    }
    return route.abort();
  });
  await page.goto('https://strategy-test.local/');
  await page.evaluate(() => {
    window.__requests = [];
    window.__timers = new Map();
    window.__timerDelays = [];
    let tid = 0;
    window.setInterval = (fn, delay) => {
      const id = ++tid;
      window.__timers.set(id, fn);
      window.__timerDelays.push(delay);
      return id;
    };
    window.clearInterval = (id) => {
      window.__timers.delete(id);
    };
    window.__confirmBehavior = { returnValue: true, calls: [] };
    window.confirm = (msg) => {
      window.__confirmBehavior.calls.push(msg);
      return window.__confirmBehavior.returnValue;
    };
  });
  await page.addScriptTag({ content: bundleCode });
  return { browser, page };
}

test('empty project auto-ensures once, polls 3s, renders single preview + collapsed provenance without 11 fields or approval', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate(
      ({ initialGet }) => {
        const state = {
          get: initialGet,
          runs: new Map(),
          modelCalls: 0,
        };
        window.__serverState = state;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          const body = options.body ? JSON.parse(options.body) : null;
          window.__requests.push({ url, method, body });

          if (url === '/api/projects/p1/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => state.get };
          }
          if (url === '/api/projects/p1/strategy/brand-document' && method === 'POST') {
            if (body.mode === 'ensure') {
              const existing = state.runs.get('run-ensure-1');
              if (existing && (existing.status === 'queued' || existing.status === 'running')) {
                return {
                  ok: true,
                  status: 202,
                  json: async () => ({
                    success: true,
                    created: false,
                    reason: 'active',
                    runId: existing.id,
                    run: existing,
                    workspace: state.get.brandDescriptionWorkspace,
                  }),
                };
              }
              state.modelCalls += 1;
              const run = {
                id: 'run-ensure-1',
                projectId: 'p1',
                mode: 'ensure',
                status: 'queued',
                baseRevision: 0,
                error: null,
                createdAt: '2026-12-07T09:30:00.000Z',
                updatedAt: '2026-12-07T09:30:00.000Z',
                artifact: null,
              };
              state.runs.set(run.id, run);
              state.get = {
                ...state.get,
                brandDescriptionWorkspace: {
                  ...state.get.brandDescriptionWorkspace,
                  activeRun: { id: run.id, mode: 'ensure', status: 'queued' },
                },
              };
              return {
                ok: true,
                status: 202,
                json: async () => ({
                  success: true,
                  created: true,
                  reason: 'enqueued',
                  runId: run.id,
                  run,
                  workspace: state.get.brandDescriptionWorkspace,
                }),
              };
            }
          }
          if (url.startsWith('/api/projects/p1/strategy/brand-document?runId=') && method === 'GET') {
            const runId = new URL('http://localhost' + url).searchParams.get('runId');
            const run = state.runs.get(runId);
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                run,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          return { ok: false, status: 404, json: async () => ({ success: false, error: 'Not mocked' }) };
        };
        window.__renderStudio('p1');
      },
      {
        initialGet: makeGetResponse(),
        genText: SAMPLE_GENERATED_TEXT,
        provenance: SAMPLE_PROVENANCE,
        sources: SAMPLE_SOURCES,
      },
    );

    // Wait for automatic POST ensure
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );

    const postReq = await page.evaluate(() =>
      window.__requests.find((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    assert.deepEqual(postReq.body, { mode: 'ensure', expectedRevision: 0 });
    assert.equal(await page.evaluate(() => window.__timerDelays.includes(3000)), true);

    // Verify no 11 questionnaire fields and no approval button
    assert.equal(await page.getByText('Ürün / Hizmet').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Belgeyi Onayla' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Düzenle' }).count(), 1);
    assert.equal(await page.locator('textarea').count(), 0);

    // First poll: running
    await page.evaluate(() => {
      const run = window.__serverState.runs.get('run-ensure-1');
      run.status = 'running';
      window.__serverState.get.brandDescriptionWorkspace.activeRun = {
        id: run.id,
        mode: 'ensure',
        status: 'running',
      };
      for (const fn of window.__timers.values()) fn();
    });
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.includes('/brand-document?runId=run-ensure-1')),
    );

    // Second poll: completed and auto-saved on server
    await page.evaluate(
      ({ genText, provenance, sources }) => {
        const run = window.__serverState.runs.get('run-ensure-1');
        run.status = 'completed';
        run.artifact = {
          description: genText,
          provenance,
          sources,
          warnings: ['Hakkımızda sayfası okundu; blog atlandı.'],
          generatedTextHash: 'hash-1',
        };
        window.__serverState.get = {
          ...window.__serverState.get,
          brandDescriptionWorkspace: {
            description: genText,
            revision: 1,
            source: 'ai_generated',
            provenance,
            sources,
            warnings: ['Hakkımızda sayfası okundu; blog atlandı.'],
            strategyStale: false,
            activeRun: null,
            latestRun: { id: run.id, status: 'completed', error: null },
          },
        };
        for (const fn of window.__timers.values()) fn();
      },
      { genText: SAMPLE_GENERATED_TEXT, provenance: SAMPLE_PROVENANCE, sources: SAMPLE_SOURCES },
    );

    await page.getByText(/Atölye Hanem, 7–14 yaş/).waitFor();
    await page.getByText('AI tarafından hazırlandı').waitFor();
    // Polling stopped after terminal status
    assert.equal(await page.evaluate(() => window.__timers.size), 0);

    // Provenance & site sources collapsed inside Üretim ayrıntıları
    const details = page.locator('details.strategy-description-details');
    assert.equal(await details.evaluate((el) => el.open), false);
    await details.locator('summary').click();
    const detailsText = await details.textContent();
    assert.match(detailsText, /Business Strategist/);
    assert.match(detailsText, /Brand Guardian/);
    assert.match(detailsText, /Social Media Research/);
    assert.match(detailsText, /configured-test-model/);
    assert.match(detailsText, /Hakkımızda/);

    // Verify only 1 model job was created
    assert.equal(await page.evaluate(() => window.__serverState.modelCalls), 1);
  } finally {
    await browser.close();
  }
});

test('F5 reload during active ensure resumes poll without duplicate POST; concurrent ensure deduplicates to same run', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate((initialGet) => {
      const state = {
        get: initialGet,
        runs: new Map(),
        modelCalls: 0,
      };
      window.__serverState = state;
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        const body = options.body ? JSON.parse(options.body) : null;
        window.__requests.push({ url, method, body });

        if (url === '/api/projects/p1/strategy' && method === 'GET') {
          return { ok: true, status: 200, json: async () => state.get };
        }
        if (url === '/api/projects/p1/strategy/brand-document' && method === 'POST') {
          const existing = state.runs.get('run-dedupe-1');
          if (existing && (existing.status === 'queued' || existing.status === 'running')) {
            return {
              ok: true,
              status: 202,
              json: async () => ({
                success: true,
                created: false,
                reason: 'active',
                runId: existing.id,
                run: existing,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          state.modelCalls += 1;
          const run = {
            id: 'run-dedupe-1',
            projectId: 'p1',
            mode: 'ensure',
            status: 'running',
            baseRevision: 0,
            error: null,
            createdAt: '2026-12-07T09:30:00.000Z',
            updatedAt: '2026-12-07T09:30:00.000Z',
            artifact: null,
          };
          state.runs.set(run.id, run);
          state.get = {
            ...state.get,
            brandDescriptionWorkspace: {
              ...state.get.brandDescriptionWorkspace,
              activeRun: { id: run.id, mode: 'ensure', status: 'running' },
            },
          };
          return {
            ok: true,
            status: 202,
            json: async () => ({
              success: true,
              created: true,
              reason: 'enqueued',
              runId: run.id,
              run,
              workspace: state.get.brandDescriptionWorkspace,
            }),
          };
        }
        if (url.startsWith('/api/projects/p1/strategy/brand-document?runId=') && method === 'GET') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              run: state.runs.get('run-dedupe-1'),
              workspace: state.get.brandDescriptionWorkspace,
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p1');
    }, makeGetResponse());

    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    assert.equal(await page.evaluate(() => window.__serverState.modelCalls), 1);

    // Simulate F5 remount while activeRun is running on server
    await page.evaluate(() => {
      window.__requests = [];
      window.__renderStudio('p1', { remount: true });
    });

    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url === '/api/projects/p1/strategy' && r.method === 'GET'),
    );
    // Must resume polling without posting another ensure
    await page.evaluate(() => {
      for (const fn of window.__timers.values()) fn();
    });
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.includes('/brand-document?runId=run-dedupe-1')),
    );
    const ensurePostsAfterReload = await page.evaluate(() =>
      window.__requests.filter((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    assert.equal(ensurePostsAfterReload.length, 0);
    assert.equal(await page.evaluate(() => window.__serverState.modelCalls), 1);
  } finally {
    await browser.close();
  }
});

test('Düzenle -> freeform save -> reload preserves text and manual competitors -> clean Stratejiyi Üret uses descriptionRevision without approval; captures desktop & mobile screenshots', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode, { width: 1440, height: 900 });
  try {
    await page.evaluate(
      ({ initialGet }) => {
        window.__serverGet = initialGet;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          const body = options.body ? JSON.parse(options.body) : null;
          window.__requests.push({ url, method, body });

          if (url === '/api/projects/p1/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => window.__serverGet };
          }
          if (url === '/api/projects/p1/strategy' && method === 'PUT') {
            const bdw = body.brandDescriptionWorkspace;
            const nextWorkspace = {
              ...window.__serverGet.brandDescriptionWorkspace,
              description: bdw.description.trim(),
              revision: bdw.revision + 1,
              source: window.__serverGet.brandDescriptionWorkspace.provenance ? 'ai_edited' : 'manual',
              strategyStale: true,
            };
            window.__serverGet = {
              ...window.__serverGet,
              hasStrategy: true,
              strategy: {
                ...window.__serverGet.strategy,
                brandName: body.brandName,
                brandDescription: bdw.description.trim(),
                socialChannels: body.socialChannels,
                competitors: body.competitors,
              },
              brandDescriptionWorkspace: nextWorkspace,
            };
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                message: 'Marka ve niş bilgileri başarıyla kaydedildi.',
                brandDescriptionWorkspace: nextWorkspace,
              }),
            };
          }
          if (url === '/api/projects/p1/strategy' && method === 'POST') {
            window.__serverGet = {
              ...window.__serverGet,
              strategy: {
                ...window.__serverGet.strategy,
                generationStatus: 'completed',
              },
              brandDescriptionWorkspace: {
                ...window.__serverGet.brandDescriptionWorkspace,
                strategyStale: false,
              },
            };
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        };
        window.__renderStudio('p1');
      },
      {
        initialGet: makeGetResponse({
          workspaceOverrides: {
            description: SAMPLE_GENERATED_TEXT,
            revision: 1,
            source: 'ai_generated',
            provenance: SAMPLE_PROVENANCE,
            sources: SAMPLE_SOURCES,
          },
          strategyOverrides: {
            brandDescription: SAMPLE_GENERATED_TEXT,
          },
        }),
      },
    );

    await page.getByLabel('Marka / Proje Adı *').waitFor();
    await page.getByText('AI tarafından hazırlandı').waitFor();
    await page.getByText('Hesapları elle girin; strateji bu hesapları referans alır. Sistem hesap eklemez.').waitFor();

    // Channel chips & exact manual competitors
    const ytBtn = page.getByRole('button', { name: 'YouTube' });
    await ytBtn.click();
    assert.equal(await ytBtn.getAttribute('aria-pressed'), 'true');
    await page.getByLabel('Rakipler / Örnek Hesaplar').fill('@hesap1, @hesap2');

    // Click Düzenle -> replace with freeform text (no headings!)
    await page.getByRole('button', { name: 'Düzenle' }).click();
    const textarea = page.locator('#brand-description-text');
    await textarea.fill('Başlıksız tamamen serbest kullanıcı marka açıklaması.');
    await page.getByText('Kaydedilmemiş değişiklikler').waitFor();

    // Save -> PUT brandDescriptionWorkspace
    await page.getByRole('button', { name: 'Bilgileri Kaydet' }).click();
    await page.getByText('AI tarafından hazırlandı, kullanıcı düzenledi').waitFor();

    const putReq = await page.evaluate(() => window.__requests.find((r) => r.method === 'PUT'));
    assert.deepEqual(putReq.body.competitors, ['@hesap1', '@hesap2']);
    assert.deepEqual(putReq.body.brandDescriptionWorkspace, {
      revision: 1,
      description: 'Başlıksız tamamen serbest kullanıcı marka açıklaması.',
      generationRunId: null,
    });
    assert.equal(await page.getByText('Kaydedilmemiş değişiklikler').count(), 0);

    // Reload -> preserves exact freeform text & competitors
    await page.evaluate(() => window.__renderStudio('p1', { remount: true }));
    await page.getByText('Başlıksız tamamen serbest kullanıcı marka açıklaması.').waitFor();
    assert.equal(await page.getByLabel('Rakipler / Örnek Hesaplar').inputValue(), '@hesap1, @hesap2');

    // Capture desktop screenshot (1440px)
    await page.screenshot({ path: '/opt/data/cache/scratch/brand-description-desktop.png', fullPage: true });

    // Capture mobile screenshot (390px) and assert no overflow / clipping
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      actionsRects: Array.from(document.querySelectorAll('.strategy-brand-actions button')).map((b) => ({
        text: b.textContent?.trim(),
        right: b.getBoundingClientRect().right,
        height: b.getBoundingClientRect().height,
      })),
    }));
    assert.ok(
      mobileMetrics.scrollWidth <= mobileMetrics.innerWidth,
      `Mobile overflow: ${mobileMetrics.scrollWidth} > ${mobileMetrics.innerWidth}`,
    );
    for (const btn of mobileMetrics.actionsRects) {
      assert.ok(btn.right <= mobileMetrics.innerWidth, `Button ${btn.text} clipped on 390px`);
      assert.ok(btn.height >= 32, `Button ${btn.text} too small`);
    }
    await page.screenshot({ path: '/opt/data/cache/scratch/brand-description-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });

    // Start full strategy cleanly -> sends { descriptionRevision: 2 } without approval
    await page.getByRole('button', { name: 'Stratejiyi Üret' }).click();
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url === '/api/projects/p1/strategy' && r.method === 'POST'),
    );
    const stratPost = await page.evaluate(() =>
      window.__requests.find((r) => r.url === '/api/projects/p1/strategy' && r.method === 'POST'),
    );
    assert.deepEqual(stratPost.body, { descriptionRevision: 2 });
    assert.equal(
      await page.evaluate(() => window.__requests.some((r) => /discover|competitor|approve/i.test(r.url))),
      false,
    );
  } finally {
    await browser.close();
  }
});

test('legacy description is preserved without auto-ensure; refresh confirm cancel -> no POST, accept -> candidate -> reload restores candidate -> explicit save commits', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate(
      ({ initialGet, provenance, sources }) => {
        const state = {
          get: initialGet,
          runs: new Map(),
        };
        window.__serverState = state;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          const body = options.body ? JSON.parse(options.body) : null;
          window.__requests.push({ url, method, body });

          if (url === '/api/projects/p_leg/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => state.get };
          }
          if (url === '/api/projects/p_leg/strategy/brand-document' && method === 'POST') {
            const run = {
              id: 'run-refresh-1',
              projectId: 'p_leg',
              mode: 'refresh',
              status: 'running',
              baseRevision: 0,
              error: null,
              createdAt: '2026-12-07T10:00:00.000Z',
              updatedAt: '2026-12-07T10:00:00.000Z',
              artifact: null,
            };
            state.runs.set(run.id, run);
            state.get = {
              ...state.get,
              brandDescriptionWorkspace: {
                ...state.get.brandDescriptionWorkspace,
                activeRun: { id: run.id, mode: 'refresh', status: 'running' },
              },
            };
            return {
              ok: true,
              status: 202,
              json: async () => ({
                success: true,
                created: true,
                reason: 'enqueued',
                runId: run.id,
                run,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          if (url.startsWith('/api/projects/p_leg/strategy/brand-document?runId=') && method === 'GET') {
            const run = state.runs.get('run-refresh-1');
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                run,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          if (url === '/api/projects/p_leg/strategy' && method === 'PUT') {
            const bdw = body.brandDescriptionWorkspace;
            const nextWorkspace = {
              description: bdw.description.trim(),
              revision: bdw.revision + 1,
              source: bdw.generationRunId ? 'ai_generated' : 'manual',
              provenance: bdw.generationRunId ? provenance : null,
              sources: bdw.generationRunId ? sources : [],
              warnings: [],
              strategyStale: false,
              activeRun: null,
              latestRun: state.get.brandDescriptionWorkspace.latestRun,
            };
            state.get = {
              ...state.get,
              brandDescriptionWorkspace: nextWorkspace,
            };
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                message: 'Bilgiler kaydedildi.',
                brandDescriptionWorkspace: nextWorkspace,
              }),
            };
          }
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        };
        window.__renderStudio('p_leg');
      },
      {
        initialGet: makeGetResponse({
          workspaceOverrides: {
            description: 'Eski 5 belge ve brif birleşik metni.',
            revision: 0,
            source: 'legacy',
          },
        }),
        provenance: SAMPLE_PROVENANCE,
        sources: SAMPLE_SOURCES,
      },
    );

    await page.getByText('Eski 5 belge ve brif birleşik metni.').waitFor();
    await page.getByText('Mevcut kayıtlı açıklama').waitFor();
    // Must NOT auto-ensure when legacy text exists
    assert.equal(
      await page.evaluate(() => window.__requests.some((r) => r.url.endsWith('/brand-document'))),
      false,
    );

    // Cancel refresh confirm -> NO POST
    await page.evaluate(() => {
      window.__confirmBehavior.returnValue = false;
    });
    await page.getByRole('button', { name: 'Siteden Yeniden Hazırla' }).click();
    assert.equal(
      await page.evaluate(() => window.__requests.some((r) => r.url.endsWith('/brand-document'))),
      false,
    );

    // Accept refresh confirm -> POST refresh -> 202
    await page.evaluate(() => {
      window.__confirmBehavior.returnValue = true;
    });
    await page.getByRole('button', { name: 'Siteden Yeniden Hazırla' }).click();
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    const refreshPost = await page.evaluate(() =>
      window.__requests.find((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    assert.deepEqual(refreshPost.body, { mode: 'refresh', expectedRevision: 0 });

    // Poll completes refresh -> returns candidate artifact, while server saved description is STILL legacy!
    await page.evaluate(
      ({ provenance, sources }) => {
        const run = window.__serverState.runs.get('run-refresh-1');
        run.status = 'completed';
        run.artifact = {
          description: 'Siteden yenilenen aday açıklama metni.',
          provenance,
          sources,
          warnings: [],
          generatedTextHash: 'hash-ref-1',
        };
        window.__serverState.get.brandDescriptionWorkspace = {
          ...window.__serverState.get.brandDescriptionWorkspace,
          activeRun: null,
          latestRun: { id: run.id, status: 'completed', error: null },
        };
        for (const fn of window.__timers.values()) fn();
      },
      { provenance: SAMPLE_PROVENANCE, sources: SAMPLE_SOURCES },
    );

    await page.getByText('Siteden yenilenen aday açıklama metni.').waitFor();
    await page.getByText('Kaydedilmemiş değişiklikler').waitFor();
    assert.equal(
      await page.evaluate(() => window.__serverState.get.brandDescriptionWorkspace.description),
      'Eski 5 belge ve brif birleşik metni.',
    );

    // Simulate reload before saving -> candidate should still be recoverable (not falsely reported saved)
    await page.evaluate(() => window.__renderStudio('p_leg', { remount: true }));
    await page.getByText('Siteden yenilenen aday açıklama metni.').waitFor();
    await page.getByText('Kaydedilmemiş değişiklikler').waitFor();

    // Explicit save commits candidate with generationRunId
    await page.getByRole('button', { name: 'Bilgileri Kaydet' }).click();
    await page.waitForFunction(() => window.__requests.some((r) => r.method === 'PUT'));
    const putReq = await page.evaluate(() => window.__requests.find((r) => r.method === 'PUT'));
    assert.equal(putReq.body.brandDescriptionWorkspace.generationRunId, 'run-refresh-1');
    assert.equal(
      await page.evaluate(() => window.__serverState.get.brandDescriptionWorkspace.description),
      'Siteden yenilenen aday açıklama metni.',
    );
  } finally {
    await browser.close();
  }
});

test('dirty full strategy asks Kaydet ve Üret and blocks POST on save 500; dirty text is never overwritten by polling or late refresh arrival', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate(
      ({ initialGet }) => {
        const state = {
          get: initialGet,
          runs: new Map(),
          putShouldFail: true,
        };
        window.__serverState = state;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          const body = options.body ? JSON.parse(options.body) : null;
          window.__requests.push({ url, method, body });

          if (url === '/api/projects/p_dirty/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => state.get };
          }
          if (url === '/api/projects/p_dirty/strategy' && method === 'PUT') {
            if (state.putShouldFail) {
              return { ok: false, status: 500, json: async () => ({ success: false, error: 'Sunucu kayıt hatası' }) };
            }
            const bdw = body.brandDescriptionWorkspace;
            const nextWorkspace = {
              ...state.get.brandDescriptionWorkspace,
              description: bdw.description.trim(),
              revision: bdw.revision + 1,
              source: 'manual',
            };
            state.get = {
              ...state.get,
              brandDescriptionWorkspace: nextWorkspace,
            };
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                message: 'Kaydedildi.',
                brandDescriptionWorkspace: nextWorkspace,
              }),
            };
          }
          if (url === '/api/projects/p_dirty/strategy' && method === 'POST') {
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          if (url === '/api/projects/p_dirty/strategy/brand-document' && method === 'POST') {
            const run = {
              id: 'run-dirty-ref',
              projectId: 'p_dirty',
              mode: 'refresh',
              status: 'running',
              baseRevision: state.get.brandDescriptionWorkspace.revision,
              error: null,
              createdAt: '2026-12-07T10:00:00.000Z',
              updatedAt: '2026-12-07T10:00:00.000Z',
              artifact: null,
            };
            state.runs.set(run.id, run);
            state.get.brandDescriptionWorkspace.activeRun = { id: run.id, mode: 'refresh', status: 'running' };
            return {
              ok: true,
              status: 202,
              json: async () => ({
                success: true,
                created: true,
                reason: 'enqueued',
                runId: run.id,
                run,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          if (url.startsWith('/api/projects/p_dirty/strategy/brand-document?runId=') && method === 'GET') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                run: state.runs.get('run-dirty-ref'),
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        };
        window.__renderStudio('p_dirty');
      },
      {
        initialGet: makeGetResponse({
          workspaceOverrides: {
            description: 'Kayıtlı başlangıç metni.',
            revision: 1,
            source: 'manual',
          },
        }),
        provenance: SAMPLE_PROVENANCE,
        sources: SAMPLE_SOURCES,
      },
    );

    await page.getByText('Kayıtlı başlangıç metni.').waitFor();
    await page.getByRole('button', { name: 'Düzenle' }).click();
    await page.locator('#brand-description-text').fill('Kullanıcının kaydetmediği değerli metin.');

    // Dirty Stratejiyi Üret -> asks Kaydet ve Üret / Vazgeç
    await page.getByRole('button', { name: 'Stratejiyi Üret' }).click();
    await page.getByRole('button', { name: 'Kaydet ve Üret' }).waitFor();
    assert.equal(
      await page.evaluate(() => window.__requests.some((r) => r.method === 'POST')),
      false,
    );

    // Save fails 500 -> must NOT send strategy POST, must show alert & preserve dirty text
    await page.getByRole('button', { name: 'Kaydet ve Üret' }).click();
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').textContent(), /Sunucu kayıt hatası/);
    assert.equal(
      await page.evaluate(() => window.__requests.filter((r) => r.method === 'POST').length),
      0,
    );
    assert.equal(await page.locator('#brand-description-text').inputValue(), 'Kullanıcının kaydetmediği değerli metin.');

    // Now allow PUT to succeed -> Kaydet ve Yeniden Hazırla saves first, then starts refresh with new revision 2
    await page.evaluate(() => {
      window.__serverState.putShouldFail = false;
      window.__requests = [];
    });
    await page.getByRole('button', { name: 'Siteden Yeniden Hazırla' }).click();
    await page.getByRole('button', { name: 'Kaydet ve Yeniden Hazırla' }).click();
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    const reqOrder = await page.evaluate(() =>
      window.__requests.map((r) => ({ method: r.method, url: r.url, body: r.body })),
    );
    assert.equal(reqOrder[0].method, 'PUT');
    assert.equal(reqOrder[1].method, 'POST');
    assert.deepEqual(reqOrder[1].body, { mode: 'refresh', expectedRevision: 2 });

    // Edit text again while refresh is running -> dirty!
    await page.locator('#brand-description-text').fill('Refresh sırasında kullanıcının yazdığı metin.');

    // Refresh completes -> must NOT overwrite dirty textarea! Instead offers Yeni Taslağı Uygula
    await page.evaluate(
      ({ provenance, sources }) => {
        const run = window.__serverState.runs.get('run-dirty-ref');
        run.status = 'completed';
        run.artifact = {
          description: 'SUNUCUDAN GELEN YENİ ADAY TASLAK',
          provenance,
          sources,
          warnings: [],
          generatedTextHash: 'hash-new-cand',
        };
        window.__serverState.get.brandDescriptionWorkspace.activeRun = null;
        for (const fn of window.__timers.values()) fn();
      },
      { provenance: SAMPLE_PROVENANCE, sources: SAMPLE_SOURCES },
    );

    await page.getByRole('button', { name: 'Yeni Taslağı Uygula' }).waitFor();
    assert.equal(
      await page.locator('#brand-description-text').inputValue(),
      'Refresh sırasında kullanıcının yazdığı metin.',
    );
  } finally {
    await browser.close();
  }
});

test('initial GET 500 shows alert without fake blank ensure; failed run does not auto-retry until Yeniden Dene; project switch fences late responses', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    // 1. Initial GET error -> alert, no ensure POST
    await page.evaluate(() => {
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        window.__requests.push({ url, method });
        return { ok: false, status: 500, json: async () => ({ success: false, error: 'Veritabanı okunamadı' }) };
      };
      window.__renderStudio('p_fail_get');
    });
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').textContent(), /Veritabanı okunamadı/);
    assert.equal(
      await page.evaluate(() => window.__requests.some((r) => r.url.endsWith('/brand-document'))),
      false,
    );

    // 2. Failed ensure run -> no auto-retry, shows alert + Yeniden Dene, explicit click sends retry:true
    await page.evaluate((failedGet) => {
      window.__requests = [];
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        const body = options.body ? JSON.parse(options.body) : null;
        window.__requests.push({ url, method, body });
        if (url === '/api/projects/p_failed_run/strategy' && method === 'GET') {
          return { ok: true, status: 200, json: async () => failedGet };
        }
        if (url === '/api/projects/p_failed_run/strategy/brand-document' && method === 'POST') {
          return {
            ok: true,
            status: 202,
            json: async () => ({
              success: true,
              created: true,
              reason: 'enqueued',
              runId: 'run-retry-1',
              run: {
                id: 'run-retry-1',
                projectId: 'p_failed_run',
                mode: 'ensure',
                status: 'queued',
                baseRevision: 0,
                error: null,
                createdAt: '2026-12-07T10:00:00.000Z',
                updatedAt: '2026-12-07T10:00:00.000Z',
                artifact: null,
              },
              workspace: {
                ...failedGet.brandDescriptionWorkspace,
                activeRun: { id: 'run-retry-1', mode: 'ensure', status: 'queued' },
              },
            }),
          };
        }
        return { ok: false, status: 404, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p_failed_run');
    }, makeGetResponse({
      workspaceOverrides: {
        latestRun: { id: 'run-prev-fail', status: 'failed', error: 'Site bilgileri okunamadı; yeniden dene' },
      },
    }));

    await page.getByRole('button', { name: 'Yeniden Dene' }).waitFor();
    assert.match(await page.getByRole('alert').textContent(), /Site bilgileri okunamadı/);
    assert.equal(
      await page.evaluate(() => window.__requests.filter((r) => r.method === 'POST').length),
      0,
    );
    await page.getByRole('button', { name: 'Yeniden Dene' }).click();
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    const retryPost = await page.evaluate(() =>
      window.__requests.find((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );
    assert.deepEqual(retryPost.body, { mode: 'ensure', expectedRevision: 0, retry: true });

    // 3. Project switch fences late responses from old project
    await page.evaluate(
      ({ p1Get, p2Get }) => {
        window.__requests = [];
        window.__pendingP1Ensure = null;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          if (url === '/api/projects/p_sw_1/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => p1Get };
          }
          if (url === '/api/projects/p_sw_2/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => p2Get };
          }
          if (url === '/api/projects/p_sw_1/strategy/brand-document' && method === 'POST') {
            return new Promise((resolve) => {
              window.__pendingP1Ensure = () =>
                resolve({
                  ok: true,
                  status: 202,
                  json: async () => ({
                    success: true,
                    created: true,
                    reason: 'enqueued',
                    runId: 'p1-leak-run',
                    run: { id: 'p1-leak-run', projectId: 'p_sw_1', mode: 'ensure', status: 'running', baseRevision: 0, error: null, createdAt: '', updatedAt: '', artifact: null },
                    workspace: { ...p1Get.brandDescriptionWorkspace, description: 'P1 SIZINTI', activeRun: { id: 'p1-leak-run', mode: 'ensure', status: 'running' } },
                  }),
                });
            });
          }
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        };
        window.__renderStudio('p_sw_1');
      },
      {
        p1Get: makeGetResponse({ initialData: { brandName: 'Proje Bir', brandDescription: '', socialChannels: ['Instagram'], competitors: [] } }),
        p2Get: makeGetResponse({
          initialData: { brandName: 'Proje İki', brandDescription: '', socialChannels: ['Instagram'], competitors: [] },
          workspaceOverrides: { description: 'Proje İki temiz açıklama', revision: 1, source: 'manual' },
        }),
      },
    );

    await page.waitForFunction(() => typeof window.__pendingP1Ensure === 'function');
    await page.evaluate(() => window.__renderStudio('p_sw_2'));
    await page.getByText('Proje İki temiz açıklama').waitFor();

    await page.evaluate(() => window.__pendingP1Ensure());
    await page.waitForTimeout(50);

    assert.equal(await page.getByText('P1 SIZINTI').count(), 0);
    assert.equal(await page.getByLabel('Marka / Proje Adı *').inputValue(), 'Proje İki');
    assert.equal(await page.evaluate(() => window.__timers.size), 0);
  } finally {
    await browser.close();
  }
});

test('empty manual record prevents auto-ensure; user can edit and save during active run; generating locks inputs and finishes cleanly', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    // 1. Empty manual saved record (revision: 1, source: 'manual', description: '') must NOT trigger ensure
    await page.evaluate((emptyManualGet) => {
      window.__requests = [];
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        window.__requests.push({ url, method });
        if (url === '/api/projects/p_empty_manual/strategy' && method === 'GET') {
          return { ok: true, status: 200, json: async () => emptyManualGet };
        }
        return { ok: false, status: 404, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p_empty_manual');
    }, makeGetResponse({
      workspaceOverrides: { description: '', revision: 1, source: 'manual' },
    }));

    await page.getByText('Elle düzenlendi').waitFor();
    await page.waitForTimeout(50);
    assert.equal(
      await page.evaluate(() => window.__requests.some((r) => r.url.endsWith('/brand-document'))),
      false,
    );

    // 2. Manual edit + save while active ensure run is running is enabled & stops polling cleanly
    await page.evaluate((activeEnsureGet) => {
      window.__requests = [];
      window.__serverGet = activeEnsureGet;
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        const body = options.body ? JSON.parse(options.body) : null;
        window.__requests.push({ url, method, body });
        if (url === '/api/projects/p_active_save/strategy' && method === 'GET') {
          return { ok: true, status: 200, json: async () => window.__serverGet };
        }
        if (url === '/api/projects/p_active_save/strategy' && method === 'PUT') {
          const nextWs = {
            description: body.brandDescriptionWorkspace.description.trim(),
            revision: body.brandDescriptionWorkspace.revision + 1,
            source: 'manual',
            provenance: null,
            sources: [],
            warnings: [],
            strategyStale: false,
            activeRun: null,
            latestRun: { id: 'run-active-1', status: 'cancelled', error: null },
          };
          window.__serverGet = { ...window.__serverGet, brandDescriptionWorkspace: nextWs };
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, message: 'Bilgiler kaydedildi.', brandDescriptionWorkspace: nextWs }),
          };
        }
        return { ok: false, status: 404, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p_active_save');
    }, makeGetResponse({
      workspaceOverrides: {
        description: '',
        revision: 0,
        source: 'none',
        activeRun: { id: 'run-active-1', mode: 'ensure', status: 'running' },
      },
    }));

    await page.getByText('İlk taslak hazırlanıyor...').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Stratejiyi Üret' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Hazırlanıyor...' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Bilgileri Kaydet' }).isDisabled(), false);

    await page.getByRole('button', { name: 'Düzenle' }).click();
    await page.locator('#brand-description-text').fill('Arka plan işi sürerken elle kaydedilen metin.');
    await page.getByRole('button', { name: 'Bilgileri Kaydet' }).click();
    await page.getByText('Bilgiler kaydedildi.').waitFor();
    assert.equal(await page.evaluate(() => window.__timers.size), 0);

    // 3. Reload during active full strategy generation locks all inputs and completes cleanly
    await page.evaluate((genGet) => {
      window.__requests = [];
      window.__currentGenGet = genGet;
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        window.__requests.push({ url, method });
        if (url === '/api/projects/p_gen/strategy' && method === 'GET') {
          return { ok: true, status: 200, json: async () => window.__currentGenGet };
        }
        return { ok: false, status: 404, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p_gen');
    }, makeGetResponse({
      workspaceOverrides: { description: 'Kayıtlı strateji açıklaması', revision: 1, source: 'manual' },
      strategyOverrides: { brandDescription: 'Kayıtlı strateji açıklaması', generationStatus: 'generating' },
    }));

    await page.getByText(/Hermes Agent Strateji/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Bilgileri Kaydet' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Siteden Yeniden Hazırla' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: /Strateji Üretiliyor/ }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Düzenle' }).isDisabled(), true);

    await page.evaluate(() => {
      window.__currentGenGet = {
        ...window.__currentGenGet,
        strategy: { ...window.__currentGenGet.strategy, generationStatus: 'completed' },
      };
      for (const fn of window.__timers.values()) fn();
    });
    await page.getByText('İletişim Tonu & Üslup').waitFor();
  } finally {
    await browser.close();
  }
});

test('dismissing availableCandidate with Yoksay clears sessionStorage so F5 does not restore dismissed candidate', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate(
      ({ initialGet }) => {
        const state = {
          get: initialGet,
          runs: new Map(),
        };
        window.__serverState = state;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          const body = options.body ? JSON.parse(options.body) : null;
          window.__requests.push({ url, method, body });

          if (url === '/api/projects/p_dismiss/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => state.get };
          }
          if (url === '/api/projects/p_dismiss/strategy/brand-document' && method === 'POST') {
            const run = {
              id: 'run-dismiss-1',
              projectId: 'p_dismiss',
              mode: 'refresh',
              status: 'running',
              baseRevision: 1,
              error: null,
              createdAt: '2026-12-07T10:00:00.000Z',
              updatedAt: '2026-12-07T10:00:00.000Z',
              artifact: null,
            };
            state.runs.set(run.id, run);
            state.get.brandDescriptionWorkspace.activeRun = { id: run.id, mode: 'refresh', status: 'running' };
            return {
              ok: true,
              status: 202,
              json: async () => ({
                success: true,
                created: true,
                reason: 'enqueued',
                runId: run.id,
                run,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          if (url.startsWith('/api/projects/p_dismiss/strategy/brand-document?runId=') && method === 'GET') {
            const run = state.runs.get('run-dismiss-1');
            return {
              ok: true,
              status: 200,
              json: async () => ({
                success: true,
                run,
                workspace: state.get.brandDescriptionWorkspace,
              }),
            };
          }
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        };
        window.__renderStudio('p_dismiss');
      },
      {
        initialGet: makeGetResponse({
          workspaceOverrides: {
            description: 'Kayıtlı ilk metin.',
            revision: 1,
            source: 'manual',
          },
        }),
      },
    );

    await page.getByText('Kayıtlı ilk metin.').waitFor();
    await page.getByRole('button', { name: 'Siteden Yeniden Hazırla' }).click();
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url.endsWith('/brand-document') && r.method === 'POST'),
    );

    // Make textarea dirty while refresh is running so completion shows availableCandidate notice
    await page.getByRole('button', { name: 'Düzenle' }).click();
    await page.locator('#brand-description-text').fill('Kullanıcının yerel taslağı.');

    await page.evaluate(
      ({ provenance, sources }) => {
        const run = window.__serverState.runs.get('run-dismiss-1');
        run.status = 'completed';
        run.artifact = {
          description: 'YOKSAYILACAK ADAY TASLAK',
          provenance,
          sources,
          warnings: [],
          generatedTextHash: 'hash-dismiss-1',
        };
        window.__serverState.get.brandDescriptionWorkspace.activeRun = null;
        window.__serverState.get.brandDescriptionWorkspace.latestRun = {
          id: run.id,
          status: 'completed',
          error: null,
        };
        for (const fn of window.__timers.values()) fn();
      },
      { provenance: SAMPLE_PROVENANCE, sources: SAMPLE_SOURCES },
    );

    await page.getByRole('button', { name: 'Yoksay' }).waitFor();
    assert.ok(
      await page.evaluate(() => window.sessionStorage.getItem('brand_description_candidate_p_dismiss')),
    );

    // Click Yoksay -> must clear sessionStorage key too
    await page.getByRole('button', { name: 'Yoksay' }).click();
    assert.equal(await page.getByRole('button', { name: 'Yoksay' }).count(), 0);
    assert.equal(
      await page.evaluate(() => window.sessionStorage.getItem('brand_description_candidate_p_dismiss')),
      null,
    );

    // F5 remount must NOT restore dismissed candidate
    await page.evaluate(() => window.__renderStudio('p_dismiss', { remount: true }));
    await page.getByText('Kayıtlı ilk metin.').waitFor();
    assert.equal(await page.getByText('YOKSAYILACAK ADAY TASLAK').count(), 0);
  } finally {
    await browser.close();
  }
});
