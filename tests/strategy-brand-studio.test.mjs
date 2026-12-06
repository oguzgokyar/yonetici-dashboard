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

        window.__renderStudio = (projectId) => {
          const el = document.getElementById('root');
          if (!window.__root) {
            window.__root = createRoot(el);
          }
          window.__root.render(React.createElement(StrategyStudio, { projectId }));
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

const SAMPLE_BRIEF = {
  offering: '7-14 yaş için düşük maliyetli uygulamalı Maker ve STEM atölyeleri',
  audience: '7-14 yaş çocuklar; karar verici ebeveynler ve öğretmenler',
  transformation: 'Pasif ekran tüketiminden üretken problem çözmeye geçiş',
  differentiation: 'Mekanizmayı yaparken nedenini öğreten pratik deneyim',
  valuesAndBoundaries: 'Yetişkin gözetimi, güvenlik ve mahremiyet',
  vision: 'Gelecekte robotik ve çocuk girişimciliği kulüpleri',
};

const SAMPLE_DOCUMENT = {
  valueProposition: 'Kime: 7-14 yaş çocuklar ve ebeveynler. Ne: Uygulamalı Maker atölyeleri. Fayda: Üretim özgüveni.',
  nicheAndPositioning: 'Erişilebilir Maker & STEM eğitimi; yalnızca dekoratif el işi değil.',
  brandDna: 'Yaparak öğrenme; erişilebilir üretim; toplumsal fayda.',
  contentPillars: '1. Evde Maker 2. Dijital Üretim 3. Çocuk Girişimciliği 4. Değer Odaklı İcatlar',
  slogans: 'Ana: Dünyayı inşa et. Ebeveyn: Birlikte üretin. Vizyon: Fikrin prototipe dönüşsün.',
};

const SAMPLE_PROVENANCE = {
  engineMode: 'specialist_prompt',
  model: 'configured-test-model',
  generatedAt: '2026-12-06T22:30:00.000Z',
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

function legacyGetResponse(overrides = {}) {
  return {
    success: true,
    hasStrategy: true,
    strategy: {
      brandName: 'Atölye Hanem',
      brandDescription: 'Eski kısa açıklama',
      socialChannels: ['Instagram', 'TikTok'],
      competitors: ['@elle_girilen'],
      brandIdentity: {
        tone: 'Samimi',
        valueProposition: 'Eski vaat',
        positioning: 'Eski konum',
        keyMessaging: 'Eski mesaj',
      },
      competitorAnalysis: {
        contentGaps: [],
        viralPatternsToAdapt: [],
        differentiationAngle: 'Eski fark',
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
      updatedAt: '2026-12-06T20:00:00.000Z',
    },
    columns: EMPTY_COLUMNS,
    brandWorkspace: {
      mode: 'legacy',
      state: {
        schemaVersion: 1,
        brief: {
          offering: 'Eski kısa açıklama',
          audience: 'Ebeveynler',
          transformation: '',
          differentiation: '',
          valuesAndBoundaries: '',
          vision: '',
        },
        document: {
          valueProposition: '',
          nicheAndPositioning: '',
          brandDna: '',
          contentPillars: '',
          slogans: '',
        },
        approvedDocument: null,
        approvedSourceKey: '',
        provenance: null,
        documentSource: 'none',
        generatedDocumentHash: '',
      },
      revision: 0,
      documentStatus: 'draft',
      strategyStale: false,
    },
    ...overrides,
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
    window.__confirmBehavior = { returnValue: true, calls: [] };
    window.confirm = (msg) => {
      window.__confirmBehavior.calls.push(msg);
      return window.__confirmBehavior.returnValue;
    };
  });
  await page.addScriptTag({ content: bundleCode });
  return { browser, page };
}

test('full specialist-backed brand document workflow: generate -> edit -> save -> approve -> generate strategy + manual competitors', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode, { width: 1440, height: 900 });
  try {
    await page.evaluate(
      ({ initialGet, docResponse, sampleProvenance }) => {
        const makeSourceKey = (brand, state) =>
          JSON.stringify([
            brand.trim(),
            [
              state.brief.offering,
              state.brief.audience,
              state.brief.transformation,
              state.brief.differentiation,
              state.brief.valuesAndBoundaries,
              state.brief.vision,
            ],
            [
              state.document.valueProposition,
              state.document.nicheAndPositioning,
              state.document.brandDna,
              state.document.contentPillars,
              state.document.slogans,
            ],
          ]);

        window.__serverGet = initialGet;
        window.__fetch = window.fetch;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          const body = options.body ? JSON.parse(options.body) : null;
          window.__requests.push({ url, method, body });

          if (url === '/api/projects/p1/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => window.__serverGet };
          }
          if (url === '/api/projects/p1/strategy/brand-document' && method === 'POST') {
            return { ok: true, status: 200, json: async () => docResponse };
          }
          if (url === '/api/projects/p1/strategy' && method === 'PUT') {
            const bw = body.brandWorkspace;
            const nextState = {
              schemaVersion: 1,
              brief: bw.brief,
              document: bw.document,
              approvedDocument: bw.action === 'approve' ? { ...bw.document } : null,
              approvedSourceKey:
                bw.action === 'approve' ? makeSourceKey(body.brandName, { brief: bw.brief, document: bw.document }) : '',
              provenance: bw.provenanceReceipt ? sampleProvenance : window.__serverGet.brandWorkspace.state.provenance,
              documentSource:
                bw.provenanceReceipt || window.__serverGet.brandWorkspace.state.provenance
                  ? bw.document.slogans === docResponse.document.slogans
                    ? 'ai_generated'
                    : 'ai_edited'
                  : 'manual',
              generatedDocumentHash: 'server-hash-1',
            };
            const nextRevision = bw.revision + 1;
            const nextStatus = bw.action === 'approve' ? 'approved' : 'draft';
            const nextWorkspace = {
              mode: 'structured',
              state: nextState,
              revision: nextRevision,
              documentStatus: nextStatus,
              strategyStale: false,
            };
            window.__serverGet = {
              ...window.__serverGet,
              strategy: {
                ...window.__serverGet.strategy,
                brandName: body.brandName,
                socialChannels: body.socialChannels,
                competitors: body.competitors,
              },
              brandWorkspace: nextWorkspace,
            };
            return {
              ok: true,
              status: 200,
              json: async () => ({ success: true, brandWorkspace: nextWorkspace }),
            };
          }
          if (url === '/api/projects/p1/strategy' && method === 'POST') {
            window.__serverGet = {
              ...window.__serverGet,
              strategy: {
                ...window.__serverGet.strategy,
                generationStatus: 'completed',
              },
            };
            return { ok: true, status: 200, json: async () => ({ success: true }) };
          }
          return { ok: false, status: 404, json: async () => ({ success: false, error: 'Not mocked' }) };
        };
        window.__renderStudio('p1');
      },
      {
        initialGet: legacyGetResponse(),
        docResponse: {
          success: true,
          document: SAMPLE_DOCUMENT,
          provenance: SAMPLE_PROVENANCE,
          provenanceReceipt: 'receipt-123',
        },
        sampleProvenance: SAMPLE_PROVENANCE,
      },
    );

    await page.getByLabel('Marka / Proje Adı *').waitFor();
    await page.getByText('Henüz onaylı marka belgesi yok; mevcut stratejiniz korunuyor.').waitFor();
    await page.getByText('Hesapları elle girin; strateji bu hesapları referans alır. Sistem hesap eklemez.').waitFor();

    // Channel chips are accessible buttons with aria-pressed
    const ytBtn = page.getByRole('button', { name: 'YouTube' });
    assert.equal(await ytBtn.getAttribute('aria-pressed'), 'false');
    await ytBtn.click();
    assert.equal(await ytBtn.getAttribute('aria-pressed'), 'true');

    // Manual competitors exact comma input
    await page.getByLabel('Rakipler / Örnek Hesaplar').fill('@hesap1, @hesap2');

    // Fill 6 brief inputs
    await page.getByLabel('Ürün / Hizmet').fill(SAMPLE_BRIEF.offering);
    await page.getByLabel('Hedef Kitle ve Karar Verici').fill(SAMPLE_BRIEF.audience);
    await page.getByLabel('Problem ve Hedeflenen Dönüşüm').fill(SAMPLE_BRIEF.transformation);
    await page.getByLabel('Farklılaşma').fill(SAMPLE_BRIEF.differentiation);
    await page.getByLabel('Değerler ve Sınırlar').fill(SAMPLE_BRIEF.valuesAndBoundaries);
    await page.getByLabel('Gelecek Vizyonu').fill(SAMPLE_BRIEF.vision);

    // 1. Generate specialist-backed brand document draft
    await page.getByRole('button', { name: 'Marka Belgesi Hazırla' }).click();
    await page.getByText('Tek çağrıda uzman yönergeleriyle sentez').waitFor();
    await page.getByText(/configured-test-model/).waitFor();
    const provCardText = await page.locator('.strategy-provenance-card').textContent();
    assert.match(provCardText, /Business Strategist/);
    assert.match(provCardText, /Brand Guardian/);
    assert.match(provCardText, /Social Media Research/);
    await page.getByText('Kaydedilmemiş değişiklikler').waitFor();

    // Open accessible details to verify specialist source & fingerprint
    await page.locator('.strategy-provenance-details > summary').click();
    await page.getByText('fp-business-1234').waitFor();
    await page.getByText('specialized/business-strategist.md').waitFor();

    // Canceling confirm on Taslağı Yeniden Hazırla must not fire another POST
    await page.evaluate(() => {
      window.__confirmBehavior.returnValue = false;
    });
    await page.getByRole('button', { name: 'Taslağı Yeniden Hazırla' }).click();
    await page.evaluate(() => {
      window.__confirmBehavior.returnValue = true;
    });

    // Verify POST /brand-document was the ONLY mutation so far
    let reqs = await page.evaluate(() => window.__requests);
    const postDocReqs = reqs.filter((r) => r.url.endsWith('/brand-document'));
    assert.equal(postDocReqs.length, 1);
    assert.equal(postDocReqs[0].body.brandName, 'Atölye Hanem');
    assert.equal(postDocReqs[0].body.brief.offering, SAMPLE_BRIEF.offering);
    assert.equal(reqs.filter((r) => r.method === 'PUT').length, 0);

    // 2. Edit document section -> local provenance shows edited
    await page.getByLabel('5. Slogan ve Motto').fill('Elle güncellenen slogan: Birlikte üretin.');
    await page.getByText(/AI taslağı, kullanıcı tarafından düzenlendi/).waitFor();

    // 3. Save draft -> PUT only with provenanceReceipt and manual competitors
    await page.getByRole('button', { name: 'Bilgileri Kaydet' }).click();
    await page.getByRole('status').waitFor();
    assert.match(await page.getByRole('status').textContent(), /Bilgiler kaydedildi/);

    reqs = await page.evaluate(() => window.__requests);
    const putSave = reqs.filter((r) => r.method === 'PUT')[0];
    assert.deepEqual(putSave.body.competitors, ['@hesap1', '@hesap2']);
    assert.equal(putSave.body.brandWorkspace.action, 'save');
    assert.equal(putSave.body.brandWorkspace.revision, 0);
    assert.equal(putSave.body.brandWorkspace.provenanceReceipt, 'receipt-123');
    assert.equal(await page.getByText('Kaydedilmemiş değişiklikler').count(), 0);

    // 4. Attempting to start strategy while draft (unapproved) is blocked with role="alert"
    await page.getByRole('button', { name: 'Stratejiyi Yeniden Üret' }).click();
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').textContent(), /onayla/i);
    reqs = await page.evaluate(() => window.__requests);
    assert.equal(reqs.filter((r) => r.url === '/api/projects/p1/strategy' && r.method === 'POST').length, 0);

    // 5. Approve document -> PUT action='approve'
    await page.getByRole('button', { name: 'Belgeyi Onayla' }).click();
    await page.waitForFunction(() => document.querySelector('[role="status"]')?.textContent?.includes('Belge onaylandı'));
    assert.equal(await page.getByRole('button', { name: 'Belgeyi Onayla' }).isDisabled(), true);

    // Capture desktop screenshot (1440px)
    await page.screenshot({ path: '/opt/data/cache/scratch/strategy-brand-desktop.png', fullPage: true });

    // Capture mobile screenshot (390px) & assert no horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(mobileOverflow.scrollWidth <= mobileOverflow.innerWidth, `Mobile overflow: ${mobileOverflow.scrollWidth} > ${mobileOverflow.innerWidth}`);
    await page.screenshot({ path: '/opt/data/cache/scratch/strategy-brand-mobile.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 6. Start strategy -> structured POST { brandRevision: 2 }
    await page.getByRole('button', { name: 'Stratejiyi Yeniden Üret' }).click();
    await page.waitForFunction(() =>
      window.__requests.some((r) => r.url === '/api/projects/p1/strategy' && r.method === 'POST'),
    );
    reqs = await page.evaluate(() => window.__requests);
    const stratPosts = reqs.filter((r) => r.url === '/api/projects/p1/strategy' && r.method === 'POST');
    assert.equal(stratPosts.length, 1);
    assert.deepEqual(stratPosts[0].body, { brandRevision: 2 });
    assert.equal(reqs.some((r) => /discover|competitor/i.test(r.url)), false);
  } finally {
    await browser.close();
  }
});

test('legacy mode allows old generation only when clean, and blocks unsaved edited brief', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate((initialGet) => {
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        const body = options.body ? JSON.parse(options.body) : null;
        window.__requests.push({ url, method, body });
        if (url === '/api/projects/p_leg/strategy' && method === 'GET') {
          return { ok: true, status: 200, json: async () => initialGet };
        }
        if (url === '/api/projects/p_leg/strategy' && method === 'POST') {
          return { ok: true, status: 200, json: async () => ({ success: true }) };
        }
        return { ok: false, status: 500, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p_leg');
    }, legacyGetResponse());

    await page.getByLabel('Ürün / Hizmet').waitFor();

    // Edit brief without saving -> must NOT silently run legacy POST
    await page.getByLabel('Ürün / Hizmet').fill('Düzenlenen ama kaydedilmeyen yeni ürün');
    await page.getByRole('button', { name: 'Stratejiyi Yeniden Üret' }).click();
    await page.getByRole('alert').waitFor();
    let reqs = await page.evaluate(() => window.__requests);
    assert.equal(reqs.filter((r) => r.method === 'POST').length, 0);

    // Restore original value so clean legacy project can run legacy POST
    await page.getByLabel('Ürün / Hizmet').fill('Eski kısa açıklama');
    await page.getByRole('button', { name: 'Stratejiyi Yeniden Üret' }).click();
    await page.waitForFunction(() => window.__requests.some((r) => r.method === 'POST'));
    reqs = await page.evaluate(() => window.__requests);
    const legacyPost = reqs.find((r) => r.method === 'POST');
    assert.equal(legacyPost.body.brandDescription, 'Eski kısa açıklama');
    assert.equal(legacyPost.body.brandRevision, undefined);
  } finally {
    await browser.close();
  }
});

test('HTTP 500/502 and JSON success:false show role=alert, never show success, and preserve dirty inputs', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate((initialGet) => {
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        window.__requests.push({ url, method });
        if (method === 'GET') {
          return { ok: true, status: 200, json: async () => initialGet };
        }
        if (url.endsWith('/brand-document')) {
          return { ok: false, status: 502, json: async () => ({ success: false, error: 'Model sağlayıcı yanıt vermedi' }) };
        }
        if (method === 'PUT') {
          return { ok: true, status: 200, json: async () => ({ success: false, error: 'Sunucu yazma reddedildi' }) };
        }
        return { ok: false, status: 500, json: async () => ({ success: false }) };
      };
      window.__renderStudio('p_err');
    }, legacyGetResponse());

    await page.getByLabel('Ürün / Hizmet').fill('Korunacak ürün metni');
    await page.getByLabel('Hedef Kitle ve Karar Verici').fill('Ebeveynler');
    await page.getByLabel('Problem ve Hedeflenen Dönüşüm').fill('Üretime geçiş');

    // 502 on brand-document -> alert shown, no status, text preserved
    await page.getByRole('button', { name: 'Marka Belgesi Hazırla' }).click();
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').textContent(), /Model sağlayıcı yanıt vermedi/);
    assert.equal(await page.getByRole('status').count(), 0);
    assert.equal(await page.getByLabel('Ürün / Hizmet').inputValue(), 'Korunacak ürün metni');

    // HTTP 200 with success:false on PUT -> alert shown, no status, text preserved
    await page.getByRole('button', { name: 'Bilgileri Kaydet' }).click();
    await page.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent?.includes('Sunucu yazma reddedildi'));
    assert.equal(await page.getByRole('status').count(), 0);
    assert.equal(await page.getByLabel('Ürün / Hizmet').inputValue(), 'Korunacak ürün metni');
  } finally {
    await browser.close();
  }
});

test('double-click sends single request, reload during active generation disables actions, and polling never overwrites dirty form', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    const generatingGet = legacyGetResponse();
    generatingGet.strategy.generationStatus = 'generating';

    await page.evaluate((initialGet) => {
      window.__timers = new Map();
      let tid = 0;
      window.setInterval = (fn) => {
        const id = ++tid;
        window.__timers.set(id, fn);
        return id;
      };
      window.clearInterval = (id) => window.__timers.delete(id);

      window.__currentGet = initialGet;
      window.__resolveDoc = null;
      window.fetch = async (url, options = {}) => {
        const method = (options.method || 'GET').toUpperCase();
        window.__requests.push({ url, method });
        if (method === 'GET') {
          return { ok: true, status: 200, json: async () => window.__currentGet };
        }
        if (url.endsWith('/brand-document')) {
          return new Promise((resolve) => {
            window.__resolveDoc = () =>
              resolve({ ok: false, status: 502, json: async () => ({ success: false, error: 'İptal' }) });
          });
        }
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      };
      window.__renderStudio('p_busy');
    }, generatingGet);

    await page.getByText(/Hermes Agent Strateji/).waitFor();
    // All 4 action buttons and textareas must be disabled on reload while generationStatus='generating'
    assert.equal(await page.getByRole('button', { name: 'Bilgileri Kaydet' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Marka Belgesi Hazırla' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Belgeyi Onayla' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: /Strateji Üretiliyor/ }).isDisabled(), true);
    assert.equal(await page.getByLabel('Ürün / Hizmet').isDisabled(), true);

    // First poll returns still generating with changed server brief -> must NOT overwrite initial hydrated input
    await page.evaluate(() => {
      window.__currentGet = {
        ...window.__currentGet,
        brandWorkspace: {
          ...window.__currentGet.brandWorkspace,
          state: {
            ...window.__currentGet.brandWorkspace.state,
            brief: {
              ...window.__currentGet.brandWorkspace.state.brief,
              offering: 'SUNUCUDAN GELEN FARKLI METİN',
            },
          },
        },
      };
      for (const fn of window.__timers.values()) fn();
    });
    await page.waitForFunction(() => window.__requests.filter((r) => r.method === 'GET').length >= 2);
    assert.equal(await page.getByLabel('Ürün / Hizmet').inputValue(), 'Eski kısa açıklama');

    // Complete polling -> finishes generation, switches to brand_identity, then return to Marka & Girdi
    await page.evaluate(() => {
      window.__currentGet = {
        ...window.__currentGet,
        strategy: { ...window.__currentGet.strategy, generationStatus: 'completed' },
      };
      for (const fn of window.__timers.values()) fn();
    });
    await page.getByRole('button', { name: /Marka & Girdi/ }).click();
    await page.waitForFunction(() => !document.querySelector('#brand-brief-offering')?.disabled);
    assert.equal(await page.getByLabel('Ürün / Hizmet').inputValue(), 'Eski kısa açıklama');

    // Edit form to make it dirty, then verify keyboard focus works and double-click sends only 1 request
    await page.getByLabel('Ürün / Hizmet').fill('Kullanıcının kirli taslağı');
    await page.getByLabel('Hedef Kitle ve Karar Verici').fill('Ebeveynler');
    await page.getByLabel('Problem ve Hedeflenen Dönüşüm').fill('Dönüşüm');
    await page.getByLabel('Ürün / Hizmet').focus();
    await page.keyboard.press('Tab');
    const activeId = await page.evaluate(() => document.activeElement?.id);
    assert.equal(activeId, 'brand-brief-audience');

    // Verify double-click on Marka Belgesi Hazırla sends only 1 request
    await page.evaluate(() => {
      window.__requests = [];
      const btns = Array.from(document.querySelectorAll('button'));
      const genBtn = btns.find((b) => b.textContent?.includes('Marka Belgesi Hazırla'));
      genBtn.click();
      genBtn.click();
    });
    await page.waitForFunction(() => window.__requests.length === 1);
    assert.equal(await page.evaluate(() => window.__requests.filter((r) => r.url.endsWith('/brand-document')).length), 1);
    await page.evaluate(() => window.__resolveDoc());
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByLabel('Ürün / Hizmet').inputValue(), 'Kullanıcının kirli taslağı');
  } finally {
    await browser.close();
  }
});

test('project switch fences late brand-document and GET responses from old project', async () => {
  const bundleCode = await compileStudioBundle();
  const { browser, page } = await openStudioPage(bundleCode);
  try {
    await page.evaluate(
      ({ p1Get, p2Get, p1DocResp }) => {
        window.__pendingP1Doc = null;
        window.fetch = async (url, options = {}) => {
          const method = (options.method || 'GET').toUpperCase();
          if (url === '/api/projects/p1/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => p1Get };
          }
          if (url === '/api/projects/p2/strategy' && method === 'GET') {
            return { ok: true, status: 200, json: async () => p2Get };
          }
          if (url === '/api/projects/p1/strategy/brand-document' && method === 'POST') {
            return new Promise((resolve) => {
              window.__pendingP1Doc = () =>
                resolve({ ok: true, status: 200, json: async () => p1DocResp });
            });
          }
          return { ok: false, status: 404, json: async () => ({ success: false }) };
        };
        window.__renderStudio('p1');
      },
      {
        p1Get: legacyGetResponse({
          strategy: { ...legacyGetResponse().strategy, brandName: 'Proje Bir' },
          brandWorkspace: {
            ...legacyGetResponse().brandWorkspace,
            state: {
              ...legacyGetResponse().brandWorkspace.state,
              brief: { ...SAMPLE_BRIEF, offering: 'Proje Bir Ürün' },
            },
          },
        }),
        p2Get: legacyGetResponse({
          strategy: { ...legacyGetResponse().strategy, brandName: 'Proje İki' },
          brandWorkspace: {
            ...legacyGetResponse().brandWorkspace,
            state: {
              ...legacyGetResponse().brandWorkspace.state,
              brief: { ...SAMPLE_BRIEF, offering: 'Proje İki Ürün' },
            },
          },
        }),
        p1DocResp: {
          success: true,
          document: { ...SAMPLE_DOCUMENT, slogans: 'P1 SIZINTI SLOGAN' },
          provenance: SAMPLE_PROVENANCE,
          provenanceReceipt: 'p1-receipt',
        },
      },
    );

    await page.waitForFunction(() => document.querySelector('#strategy-brand-name')?.value === 'Proje Bir');
    await page.getByRole('button', { name: 'Marka Belgesi Hazırla' }).click();
    await page.waitForFunction(() => typeof window.__pendingP1Doc === 'function');

    // Switch to project p2 BEFORE p1's brand-document resolves
    await page.evaluate(() => window.__renderStudio('p2'));
    await page.waitForFunction(() => document.querySelector('#strategy-brand-name')?.value === 'Proje İki');

    // Now resolve p1's late response
    await page.evaluate(() => window.__pendingP1Doc());
    await page.waitForTimeout(50);

    // p2 must NOT receive p1's document or provenance
    assert.equal(await page.getByLabel('5. Slogan ve Motto').inputValue(), '');
    assert.equal(await page.getByLabel('Marka / Proje Adı *').inputValue(), 'Proje İki');
    assert.equal(await page.getByText('P1 SIZINTI SLOGAN').count(), 0);
  } finally {
    await browser.close();
  }
});
