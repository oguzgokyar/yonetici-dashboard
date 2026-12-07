import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './strategy-brand-fixture.mjs';
import { loader } from './growth-test-loader.mjs';

const storeMod = () => loader()('src/lib/server/brand-description-store.ts');
const workerMod = (stubs = {}) => loader(stubs)('src/lib/server/brand-description-worker.ts');

const baseContext = {
  brandName: 'Atölye Hanem',
  profile: {
    source: 'project_profile',
    website: 'https://atolye.example',
    industry: 'Maker eğitimi',
    description: 'Düşük maliyetli düzenekler',
    audience: '7-14 yaş ve ebeveynler',
    tone: 'Merak uyandıran',
    defaultCta: '',
  },
  concept: { source: 'brand_concept', summary: 'Üreten nesil', personality: '' },
  userDirection: '',
  userDirectionSource: 'none',
  socialChannels: ['Instagram'],
  competitors: ['@elle_girilen'],
};

const provenance = {
  engineMode: 'specialist_prompt',
  model: 'gemini-worker-test',
  generatedAt: '2026-12-07T09:00:00.000Z',
  specialists: [
    {
      slug: 'business-strategist',
      name: 'Business Strategist',
      source: 'specialized/business-strategist.md',
      fingerprint: 'fp1',
    },
  ],
};

test('processDescriptionRun reads site, calls generate once, and finishes ensure run', async () => {
  const db = fixture();
  try {
    const { BrandDescriptionStore } = storeMod();
    const { processDescriptionRun } = workerMod({
      '@/lib/server/database': { getDatabase: () => { throw new Error('live forbidden'); } },
      '@/lib/server/cliproxy-text': {},
    });
    const store = new BrandDescriptionStore(db);

    const enq = store.enqueue(
      'other',
      { mode: 'ensure', expectedRevision: 0 },
      { ...baseContext, brandName: 'Diğer' },
    );
    const t0 = 1_700_000_000_000;
    const run = store.claim('worker-1', t0);

    let readCalls = 0;
    let genCalls = 0;
    await processDescriptionRun(
      store,
      run,
      'worker-1',
      {
        readSite: async (url) => {
          readCalls++;
          assert.equal(url, 'https://atolye.example');
          return {
            pages: [
              {
                url: 'https://atolye.example/',
                title: 'Atölye',
                text: 'Karton düzenekler',
                fetchedAt: '2026-12-07T09:00:00.000Z',
              },
            ],
            warnings: [],
          };
        },
        generate: async (ctx, site) => {
          genCalls++;
          assert.equal(ctx.brandName, 'Diğer');
          assert.equal(site.pages.length, 1);
          return {
            description: 'Tek sentezlenmiş açıklama.',
            provenance,
            sources: site.pages.map(({ url, title, fetchedAt }) => ({ url, title, fetchedAt })),
            warnings: site.warnings,
          };
        },
      },
      () => t0 + 100,
    );

    assert.equal(readCalls, 1);
    assert.equal(genCalls, 1);
    const saved = store.read('other');
    assert.equal(saved.description, 'Tek sentezlenmiş açıklama.');
    assert.equal(saved.revision, 1);
    assert.equal(store.getRun('other', enq.run.id).status, 'completed');
  } finally {
    db.close();
  }
});

test('site read failure adds warning and continues with registered profile', async () => {
  const db = fixture();
  try {
    const { BrandDescriptionStore } = storeMod();
    const { processDescriptionRun } = workerMod({
      '@/lib/server/database': { getDatabase: () => { throw new Error('live forbidden'); } },
      '@/lib/server/cliproxy-text': {},
    });
    const store = new BrandDescriptionStore(db);

    store.enqueue('other', { mode: 'ensure', expectedRevision: 0 }, baseContext);
    const t0 = 1_700_000_000_000;
    const run = store.claim('worker-1', t0);

    let receivedWarnings = [];
    await processDescriptionRun(
      store,
      run,
      'worker-1',
      {
        readSite: async () => {
          throw new Error('Site yanıtı başarısız oldu (HTTP 403)');
        },
        generate: async (_ctx, site) => {
          receivedWarnings = site.warnings;
          assert.equal(site.pages.length, 0);
          return {
            description: 'Profilden hazırlanan açıklama.',
            provenance,
            sources: [],
            warnings: site.warnings,
          };
        },
      },
      () => t0 + 100,
    );

    assert.equal(receivedWarnings.length, 1);
    assert.match(receivedWarnings[0], /403/);
    const saved = store.read('other');
    assert.equal(saved.description, 'Profilden hazırlanan açıklama.');
    assert.equal(saved.warnings.length, 1);
  } finally {
    db.close();
  }
});

test('model failure marks run failed and preserves existing description', async () => {
  const db = fixture();
  try {
    const { BrandDescriptionStore } = storeMod();
    const { processDescriptionRun } = workerMod({
      '@/lib/server/database': { getDatabase: () => { throw new Error('live forbidden'); } },
      '@/lib/server/cliproxy-text': {},
    });
    const store = new BrandDescriptionStore(db);

    store.save(
      'p',
      { description: 'Mevcut güvenli metin', expectedRevision: 0 },
      { brandName: 'Atölye Hanem', socialChannels: ['Instagram'], competitors: ['@elle_girilen'] },
    );
    const enq = store.enqueue(
      'p',
      { mode: 'refresh', expectedRevision: 1 },
      { ...baseContext, userDirection: 'Mevcut güvenli metin' },
    );
    const t0 = 1_700_000_000_000;
    const run = store.claim('worker-1', t0);

    let genCalls = 0;
    await processDescriptionRun(
      store,
      run,
      'worker-1',
      {
        readSite: async () => ({ pages: [], warnings: [] }),
        generate: async () => {
          genCalls++;
          throw new Error('Model 502');
        },
      },
      () => t0 + 100,
    );

    assert.equal(genCalls, 1);
    const runAfter = store.getRun('p', enq.run.id);
    assert.equal(runAfter.status, 'failed');
    assert.match(runAfter.error, /Model 502/);
    assert.equal(store.read('p').description, 'Mevcut güvenli metin');
  } finally {
    db.close();
  }
});

test('owner loss / lease expiry discards late result and cleans up heartbeat timer', async () => {
  const db = fixture();
  try {
    const { BrandDescriptionStore } = storeMod();
    const { processDescriptionRun } = workerMod({
      '@/lib/server/database': { getDatabase: () => { throw new Error('live forbidden'); } },
      '@/lib/server/cliproxy-text': {},
    });
    const store = new BrandDescriptionStore(db);

    const enq = store.enqueue('other', { mode: 'ensure', expectedRevision: 0 }, baseContext);
    const t0 = 1_700_000_000_000;
    const run = store.claim('worker-1', t0);

    let currentNow = t0 + 10;
    await processDescriptionRun(
      store,
      run,
      'worker-1',
      {
        heartbeatIntervalMs: 15,
        readSite: async () => ({ pages: [], warnings: [] }),
        generate: async () => {
          // Simulate lease expiry / theft while model call is in flight
          db.prepare("UPDATE project_brand_description_runs SET owner = 'other-owner' WHERE id = ?").run(
            run.id,
          );
          await new Promise((r) => setTimeout(r, 40));
          return {
            description: 'Geç gelen sonuç',
            provenance,
            sources: [],
            warnings: [],
          };
        },
      },
      () => currentNow,
    );

    assert.equal(store.read('other'), null);
    assert.notEqual(store.getRun('other', enq.run.id).status, 'completed');
  } finally {
    db.close();
  }
});

test('restart drain expires stale running job without a second model call and processes queued jobs only', async () => {
  const db = fixture();
  try {
    const { BrandDescriptionStore } = storeMod();
    let genCalls = 0;
    const { drainBrandDescriptionJobs } = workerMod({
      '@/lib/server/database': { getDatabase: () => db },
      '@/lib/server/cliproxy-text': {},
    });
    const store = new BrandDescriptionStore(db);

    const staleEnq = store.enqueue('other', { mode: 'ensure', expectedRevision: 0 }, baseContext);
    const t0 = 1_700_000_000_000;
    store.claim('dead-worker', t0);

    // Simulate process restart well after 240s lease expired
    const restartNow = t0 + 300_000;
    await drainBrandDescriptionJobs(store, 'restarted-worker', {
      readSite: async () => ({ pages: [], warnings: [] }),
      generate: async () => {
        genCalls++;
        return { description: 'Should not run', provenance, sources: [], warnings: [] };
      },
    }, () => restartNow);

    assert.equal(genCalls, 0);
    const expiredRun = store.getRun('other', staleEnq.run.id);
    assert.equal(expiredRun.status, 'failed');
    assert.match(expiredRun.error, /kesildi|yeniden/i);
    assert.equal(store.read('other'), null);
  } finally {
    db.close();
  }
});
