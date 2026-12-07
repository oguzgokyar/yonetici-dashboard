import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

function setupStrategy(db, stubs = {}) {
  const descStore = loader()('src/lib/server/brand-description-store.ts');
  descStore.migrateBrandDescriptions(db);
  const briefStore = loader()('src/lib/server/strategy-brand-store.ts');
  briefStore.migrateBrandBriefs(db);

  const api = loader({
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/strategy-generator': {
      COLUMN_AGENCY_SPECS: {
        vertical_video: { agentSlug: 'marketing-tiktok-strategist' },
        carousel: { agentSlug: 'marketing-carousel-growth-engine' },
        single_post: { agentSlug: 'marketing-content-creator' },
        engagement: { agentSlug: 'marketing-twitter-engager' },
      },
      checkAndFinalizeHermesRun: async () => ({ status: 'running' }),
      generateFullStrategyAndIdeas: async () => {
        throw new Error('unexpected generator call');
      },
      ...stubs.generator,
    },
  })('src/app/api/projects/[projectId]/strategy/route.ts');

  const ideasApi = loader({
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/strategy-generator': {
      COLUMN_AGENCY_SPECS: {
        vertical_video: { agentSlug: 'marketing-tiktok-strategist' },
        carousel: { agentSlug: 'marketing-carousel-growth-engine' },
        single_post: { agentSlug: 'marketing-content-creator' },
        engagement: { agentSlug: 'marketing-twitter-engager' },
      },
      generateNewIdeasForColumn: async () => [],
      generateIdeasAcrossAllColumns: async () => ({
        vertical_video: [],
        carousel: [],
        single_post: [],
        engagement: [],
      }),
      ...stubs.ideasGenerator,
    },
  })('src/app/api/projects/[projectId]/strategy/ideas/route.ts');

  return {
    api,
    ideasApi,
    descStore,
    briefStore,
    briefModel: loader()('src/lib/strategy-brand-brief.ts'),
  };
}

const ctx = (projectId) => ({ params: Promise.resolve({ projectId }) });
const req = (method, body, path = 'strategy') =>
  new Request(`http://localhost/api/projects/p/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

const makeFullResult = (runId, title = 'Yeni Strateji Fikri') => ({
  overview: {
    brandIdentity: { tone: 'Samimi', valueProposition: 'VP', positioning: 'NP', keyMessaging: 'KM' },
    competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: 'Fark' },
    audienceVoc: { targetPersona: 'Ebeveyn', painPoints: [], frequentQuestions: [], winningHooks: [] },
    growthStrategy: { primaryPillars: ['Maker'], weeklyPostingPlan: 'Haftada 3', channelPriorities: [], conversionFunnel: '' },
  },
  ideas: {
    vertical_video: [
      {
        columnType: 'vertical_video',
        title,
        hook: 'H',
        description: 'D',
        structure: ['1'],
        targetChannel: 'Instagram',
      },
    ],
    carousel: [],
    single_post: [],
    engagement: [],
  },
  engineType: 'Hermes Agent (v1/runs)',
  runId,
  skillsUsed: [{ skill: 'outlier-post-finder', role: 'Kanca' }],
});

test('GET derives brandDescriptionWorkspace from legacy 11 fields read-only and isolates projects', async () => {
  const db = fixture();
  try {
    const { api, briefStore, briefModel } = setupStrategy(db);

    const legacyProv = {
      engineMode: 'specialist_prompt',
      model: 'legacy-model',
      generatedAt: '2026-12-06T22:00:00.000Z',
      specialists: [
        { slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'fp-old' },
      ],
    };
    const oldState = briefModel.normalizeState({
      brief: {
        offering: 'Kartondan mekanizmalar',
        audience: '7-14 yaş ve ebeveynler',
        transformation: 'Pasif tüketimden üretime',
        differentiation: 'Ölçümlü düzenek',
        valuesAndBoundaries: 'Güvenli malzeme',
        vision: 'Gelecekte robotik',
      },
      document: {
        valueProposition: 'Değer vaadi özeti',
        nicheAndPositioning: 'Maker nişi',
        brandDna: 'Yaparak öğrenme',
        contentPillars: '4 temel sütun',
        slogans: 'Ellerinle kur',
      },
      provenance: legacyProv,
      documentSource: 'ai_generated',
      generatedDocumentHash: 'old-hash',
    });
    briefStore.writeBrief(db, 'p', oldState, 0);

    const resP = await api.GET(req('GET'), ctx('p'));
    assert.equal(resP.status, 200);
    const dataP = await resP.json();
    assert.ok(dataP.brandDescriptionWorkspace);
    assert.equal(dataP.brandDescriptionWorkspace.revision, 0);
    assert.equal(dataP.brandDescriptionWorkspace.source, 'legacy');
    assert.deepEqual(dataP.brandDescriptionWorkspace.provenance, legacyProv);
    for (const phrase of [
      'Kartondan mekanizmalar',
      'Gelecekte robotik',
      'Değer vaadi özeti',
      'Ellerinle kur',
    ]) {
      assert.ok(dataP.brandDescriptionWorkspace.description.includes(phrase));
    }
    // Read-only: did not create a row in project_brand_descriptions
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM project_brand_descriptions').get().c, 0);

    // Other project remains empty ('none') and isolated
    const resOther = await api.GET(req('GET'), ctx('other'));
    const dataOther = await resOther.json();
    assert.equal(dataOther.brandDescriptionWorkspace.description, '');
    assert.equal(dataOther.brandDescriptionWorkspace.source, 'none');
    assert.equal(dataOther.brandDescriptionWorkspace.revision, 0);
  } finally {
    db.close();
  }
});

test('PUT brandDescriptionWorkspace saves freeform without approval, enforces CAS/bounds/anti-forgery, and blocks legacy PUT', async () => {
  const db = fixture();
  try {
    const { api, descStore } = setupStrategy(db);
    const beforeBrandJson = db.prepare("SELECT brand_json FROM projects WHERE id = 'p'").get().brand_json;

    // 1. Metadata-only PUT without description field -> 400
    const missingDesc = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 0 },
      }),
      ctx('p'),
    );
    assert.equal(missingDesc.status, 400);

    // 2. Bounds validation -> 400
    assert.equal(
      (
        await api.PUT(
          req('PUT', {
            brandName: 'A'.repeat(201),
            socialChannels: ['Instagram'],
            competitors: [],
            brandDescriptionWorkspace: { revision: 0, description: 'Metin' },
          }),
          ctx('p'),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await api.PUT(
          req('PUT', {
            brandName: 'Atölye',
            socialChannels: ['Instagram'],
            competitors: Array.from({ length: 51 }, (_, i) => `@r${i}`),
            brandDescriptionWorkspace: { revision: 0, description: 'Metin' },
          }),
          ctx('p'),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await api.PUT(
          req('PUT', {
            brandName: 'Atölye',
            socialChannels: ['Instagram'],
            competitors: ['x'.repeat(301)],
            brandDescriptionWorkspace: { revision: 0, description: 'Metin' },
          }),
          ctx('p'),
        )
      ).status,
      400,
    );

    // 3. Freeform save without headings/approval + forged provenance ignored
    const saveRes = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'YouTube'],
        competitors: ['@elle_girilen', '@ikinci'],
        brandDescriptionWorkspace: {
          revision: 0,
          description: 'Başlıksız tamamen serbest marka metni.',
          source: 'ai_generated',
          provenance: { engineMode: 'specialist_prompt', model: 'forged', generatedAt: 'now', specialists: [{ slug: 'fake', name: 'Fake', source: 'x', fingerprint: 'y' }] },
        },
      }),
      ctx('p'),
    );
    assert.equal(saveRes.status, 200);
    const saveData = await saveRes.json();
    assert.equal(saveData.brandDescriptionWorkspace.revision, 1);
    assert.equal(saveData.brandDescriptionWorkspace.source, 'manual');
    assert.equal(saveData.brandDescriptionWorkspace.provenance, null);
    assert.equal(saveData.brandDescriptionWorkspace.description, 'Başlıksız tamamen serbest marka metni.');

    // Compat mirror updated, global brand_json and ideas preserved
    const stratRow = db.prepare("SELECT * FROM project_brand_strategies WHERE project_id = 'p'").get();
    assert.equal(stratRow.brand_description, 'Başlıksız tamamen serbest marka metni.');
    assert.deepEqual(JSON.parse(stratRow.competitors_json), ['@elle_girilen', '@ikinci']);
    assert.equal(db.prepare("SELECT brand_json FROM projects WHERE id = 'p'").get().brand_json, beforeBrandJson);
    assert.equal(db.prepare("SELECT title FROM project_strategy_ideas WHERE id = 'keep'").get().title, 'Korunacak fikir');

    // 4. Stale revision -> 409
    assert.equal(
      (
        await api.PUT(
          req('PUT', {
            brandName: 'Atölye Hanem',
            socialChannels: ['Instagram'],
            competitors: ['@elle_girilen'],
            brandDescriptionWorkspace: { revision: 0, description: 'Eski sekme' },
          }),
          ctx('p'),
        )
      ).status,
      409,
    );

    // 5. Legacy PUT and old structured PUT blocked with 409 once description row exists
    assert.equal(
      (
        await api.PUT(
          req('PUT', {
            brandName: 'Atölye Hanem',
            brandDescription: 'Eski PUT denemesi',
            socialChannels: ['Instagram'],
            competitors: [],
          }),
          ctx('p'),
        )
      ).status,
      409,
    );

    // 6. Binding completed refresh run attaches server provenance and sets ai_edited when modified
    const enq = descStore.enqueueDescription(
      db,
      'p',
      { mode: 'refresh', expectedRevision: 1 },
      {
        brandName: 'Atölye Hanem',
        profile: { source: 'project_profile', website: '', industry: '', description: '', audience: '', tone: '', defaultCta: '' },
        concept: { source: 'brand_concept', summary: '', personality: '' },
        userDirection: 'Başlıksız tamamen serbest marka metni.',
        userDirectionSource: 'brand_description',
        socialChannels: ['Instagram', 'YouTube'],
        competitors: ['@elle_girilen', '@ikinci'],
      },
    );
    const t0 = Date.now();
    descStore.claimDescription(db, 'w1', t0);
    const prov = {
      engineMode: 'specialist_prompt',
      model: 'configured-model',
      generatedAt: '2026-12-07T11:00:00.000Z',
      specialists: [{ slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'fp' }],
    };
    descStore.finishDescription(
      db,
      enq.run.id,
      'w1',
      {
        description: 'AI tarafından önerilen metin',
        provenance: prov,
        sources: [{ url: 'https://atolye.example/', title: 'Ana', fetchedAt: '2026-12-07T11:00:00.000Z' }],
        warnings: [],
      },
      t0 + 200,
    );

    const bindRes = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'YouTube'],
        competitors: ['@elle_girilen', '@ikinci'],
        brandDescriptionWorkspace: {
          revision: 1,
          description: 'AI tarafından önerilen metin + kullanıcı eki',
          generationRunId: enq.run.id,
        },
      }),
      ctx('p'),
    );
    assert.equal(bindRes.status, 200);
    const bindData = await bindRes.json();
    assert.equal(bindData.brandDescriptionWorkspace.revision, 2);
    assert.equal(bindData.brandDescriptionWorkspace.source, 'ai_edited');
    assert.deepEqual(bindData.brandDescriptionWorkspace.provenance, prov);
  } finally {
    db.close();
  }
});

test('POST full strategy uses descriptionRevision without approval, migrates legacy atomically, and enforces reciprocal 409', async () => {
  const db = fixture();
  const capturedInputs = [];
  let resolveRun;

  try {
    const { api, descStore, briefStore, briefModel } = setupStrategy(db, {
      generator: {
        generateFullStrategyAndIdeas: async (input) => {
          capturedInputs.push(input);
          await new Promise((r) => {
            resolveRun = r;
          });
          return makeFullResult('local_new_1', 'Yeni Dönem Fikri');
        },
      },
    });

    // Empty project without description -> 409 and creates NO description run
    const emptyPost = await api.POST(req('POST', { descriptionRevision: 0 }), ctx('other'));
    assert.equal(emptyPost.status, 409);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM project_brand_description_runs WHERE project_id = 'other'").get().c,
      0,
    );

    // Legacy project 'p' with unapproved structured brief -> POST { descriptionRevision: 0 } resolves & migrates without approval!
    const unapprovedBrief = briefModel.normalizeState({
      brief: { offering: 'Kartondan düzenekler', audience: '7-14 yaş' },
      document: { valueProposition: 'Eski belge metni' },
    });
    briefStore.writeBrief(db, 'p', unapprovedBrief, 0);

    const postPromise = api.POST(
      req('POST', {
        descriptionRevision: 0,
        brandDescription: 'SAHTE İSTEMCİ METNİ',
        competitors: ['@sahte'],
      }),
      ctx('p'),
    );
    await new Promise((r) => setTimeout(r, 20));

    // Migrated row exists at revision 1 while generating
    const midDesc = descStore.readDescription(db, 'p');
    assert.equal(midDesc.revision, 1);
    assert.match(midDesc.description, /Kartondan düzenekler/);
    assert.match(midDesc.description, /Eski belge metni/);
    assert.ok(midDesc.pendingRunId);
    assert.ok(midDesc.pendingContextHash);

    // Concurrent POST -> 409
    assert.equal((await api.POST(req('POST', { descriptionRevision: 1 }), ctx('p'))).status, 409);

    resolveRun();
    const postRes = await postPromise;
    assert.equal(postRes.status, 200);
    assert.equal(capturedInputs.length, 1);
    assert.match(capturedInputs[0].brandDescription, /Kartondan düzenekler/);
    assert.doesNotMatch(capturedInputs[0].brandDescription, /SAHTE İSTEMCİ METNİ/);
    assert.deepEqual(capturedInputs[0].competitors, ['@elle_girilen']);

    const afterGet = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(afterGet.brandDescriptionWorkspace.strategyStale, false);
    assert.equal(afterGet.columns.vertical_video.hidden.length, 1);
    assert.equal(afterGet.columns.vertical_video.suggested.length, 1);

    // Changing socialChannels makes strategyStale: true
    const putChan = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: {
          revision: 1,
          description: afterGet.brandDescriptionWorkspace.description,
        },
      }),
      ctx('p'),
    );
    assert.equal(putChan.status, 200);
    assert.equal((await putChan.json()).brandDescriptionWorkspace.strategyStale, true);

    // Empty saved description blocks full strategy POST with 409
    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 2, description: '' },
      }),
      ctx('p'),
    );
    assert.equal((await api.POST(req('POST', { descriptionRevision: 3 }), ctx('p'))).status, 409);

    // Active description run blocks full strategy POST with 409 (reciprocal)
    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 3, description: 'Hazır metin' },
      }),
      ctx('p'),
    );
    descStore.enqueueDescription(
      db,
      'p',
      { mode: 'refresh', expectedRevision: 4 },
      {
        brandName: 'Atölye Hanem',
        profile: { source: 'project_profile', website: '', industry: '', description: '', audience: '', tone: '', defaultCta: '' },
        concept: { source: 'brand_concept', summary: '', personality: '' },
        userDirection: 'Hazır metin',
        userDirectionSource: 'brand_description',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
      },
    );
    assert.equal((await api.POST(req('POST', { descriptionRevision: 4 }), ctx('p'))).status, 409);
  } finally {
    db.close();
  }
});

test('GET-first Hermes rescue + idempotent POST 200, DELETE reset preserves description and blocks late result 409', async () => {
  const db = fixture();
  let callCount = 0;
  let resolveRun;

  try {
    const { api, descStore } = setupStrategy(db, {
      generator: {
        checkAndFinalizeHermesRun: async (runId) => ({
          status: 'completed',
          result: makeFullResult(runId, 'Hermes Tekil Fikir'),
        }),
        generateFullStrategyAndIdeas: async (input) => {
          callCount += 1;
          const idx = callCount;
          input.onDispatched?.(idx === 1 ? 'hermes-desc-1' : 'hermes-desc-2');
          await new Promise((r) => {
            resolveRun = r;
          });
          return makeFullResult(idx === 1 ? 'local_fallback_1' : 'hermes-desc-2', 'Geç Fikir');
        },
      },
    });

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 0, description: 'İlk serbest açıklama' },
      }),
      ctx('p'),
    );

    // 1. Start deferred POST -> GET rescues first -> POST returns 200 idempotently
    const post1 = api.POST(req('POST', { descriptionRevision: 1 }), ctx('p'));
    await new Promise((r) => setTimeout(r, 20));

    const getRes = await api.GET(req('GET'), ctx('p'));
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.strategy.generationStatus, 'completed');
    assert.equal(getData.brandDescriptionWorkspace.strategyStale, false);

    resolveRun();
    const postRes1 = await post1;
    assert.equal(postRes1.status, 200);
    assert.equal((await postRes1.json()).runId, 'hermes-desc-1');
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM project_strategy_ideas WHERE project_id='p' AND status='suggested'").get().c,
      1,
    );

    // 2. DELETE reset clears strategy/ideas/hashes while preserving description, and late POST returns 409
    const post2 = api.POST(req('POST', { descriptionRevision: 1 }), ctx('p'));
    await new Promise((r) => setTimeout(r, 20));

    const delRes = await api.DELETE(req('DELETE'), ctx('p'));
    assert.equal(delRes.status, 200);

    resolveRun();
    const postRes2 = await post2;
    assert.equal(postRes2.status, 409);

    const savedAfterDel = descStore.readDescription(db, 'p');
    assert.equal(savedAfterDel.description, 'İlk serbest açıklama');
    assert.equal(savedAfterDel.revision, 1);
    assert.equal(savedAfterDel.strategyContextHash, '');
    assert.equal(savedAfterDel.pendingRunId, '');
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM project_strategy_ideas WHERE project_id='p'").get().c,
      0,
    );
  } finally {
    db.close();
  }
});

test('ideas POST uses saved unified description without approval, blocks stale 409, and keeps hidden ideas', async () => {
  const db = fixture();
  const capturedSingle = [];
  const capturedAll = [];

  try {
    const { api, ideasApi, briefStore, briefModel } = setupStrategy(db, {
      generator: {
        generateFullStrategyAndIdeas: async () => makeFullResult('local_ok_1', 'Başlangıç Fikri'),
      },
      ideasGenerator: {
        generateNewIdeasForColumn: async (input) => {
          capturedSingle.push(input);
          return [
            {
              columnType: 'vertical_video',
              title: 'Tek Kolon Yeni',
              hook: 'H',
              description: 'D',
              structure: ['1'],
              targetChannel: 'Instagram',
            },
          ];
        },
        generateIdeasAcrossAllColumns: async (input) => {
          capturedAll.push(input);
          return {
            vertical_video: [
              { columnType: 'vertical_video', title: 'Tüm Kolon Yeni', hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' },
            ],
            carousel: [],
            single_post: [],
            engagement: [],
          };
        },
      },
    });

    // Also seed an old unapproved brief row to verify new description supersedes it without formatBrandContext or approval
    const oldBrief = briefModel.normalizeState({
      brief: { offering: 'ESKİ FORMATLANMIŞ METİN', audience: 'Eski' },
    });
    briefStore.writeBrief(db, 'p', oldBrief, 0);

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 0, description: 'Güncel serbest marka açıklamam.' },
      }),
      ctx('p'),
    );

    // Strategy not generated yet -> 409 stale
    const beforeStrat = await ideasApi.POST(
      req('POST', { scope: 'single_column', columnType: 'vertical_video' }, 'strategy/ideas'),
      ctx('p'),
    );
    assert.equal(beforeStrat.status, 409);
    assert.match((await beforeStrat.json()).error, /stratejiyi güncelleyin/i);

    // Generate full strategy -> fresh hash
    const stratRes = await api.POST(req('POST', { descriptionRevision: 1 }), ctx('p'));
    assert.equal(stratRes.status, 200);

    // Ideas single_column & all_columns succeed without approval and receive exact saved text
    const singleRes = await ideasApi.POST(
      req('POST', { scope: 'single_column', columnType: 'vertical_video' }, 'strategy/ideas'),
      ctx('p'),
    );
    assert.equal(singleRes.status, 200);
    assert.equal(capturedSingle.length, 1);
    assert.equal(capturedSingle[0].brandDescription, 'Güncel serbest marka açıklamam.');

    const allRes = await ideasApi.POST(
      req('POST', { scope: 'all_columns' }, 'strategy/ideas'),
      ctx('p'),
    );
    assert.equal(allRes.status, 200);
    assert.equal(capturedAll.length, 1);
    assert.equal(capturedAll[0].brandDescription, 'Güncel serbest marka açıklamam.');

    // Hidden 'keep' idea preserved
    assert.equal(db.prepare("SELECT status FROM project_strategy_ideas WHERE id='keep'").get().status, 'hidden');

    // Editing description makes strategy stale -> ideas POST returns 409, while insert_single_idea still works
    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 1, description: 'Düzenlenen yeni açıklama' },
      }),
      ctx('p'),
    );
    const staleIdeas = await ideasApi.POST(
      req('POST', { scope: 'single_column', columnType: 'vertical_video' }, 'strategy/ideas'),
      ctx('p'),
    );
    assert.equal(staleIdeas.status, 409);

    const insertSingle = await ideasApi.POST(
      req(
        'POST',
        {
          scope: 'insert_single_idea',
          idea: { columnType: 'carousel', title: 'Asistan Fikri', hook: 'H', description: 'D', structure: ['1'] },
        },
        'strategy/ideas',
      ),
      ctx('p'),
    );
    assert.equal(insertSingle.status, 200);
  } finally {
    db.close();
  }
});

test('manual PUT during active description run cancels run safely; old brief pending row does not block finalizeStrategyResult', async () => {
  const db = fixture();
  try {
    const { api, descStore, briefStore, briefModel } = setupStrategy(db, {
      generator: {
        generateFullStrategyAndIdeas: async (input) => {
          input.onDispatched?.('hermes-migrated-1');
          return makeFullResult('hermes-migrated-1', 'Yeni Dönem Fikri');
        },
      },
    });

    // Seed old brief with stale pending_run_id
    const oldState = briefModel.normalizeState({ brief: { offering: 'Eski' } });
    briefStore.writeBrief(db, 'p', oldState, 0);
    db.prepare(
      "UPDATE project_brand_briefs SET pending_run_id = 'old-brief-pending', pending_context_hash = 'old-h' WHERE project_id = 'p'",
    ).run();

    // Save new unified description + start a refresh run
    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 0, description: 'İlk metin' },
      }),
      ctx('p'),
    );

    const enq = descStore.enqueueDescription(
      db,
      'p',
      { mode: 'refresh', expectedRevision: 1 },
      {
        brandName: 'Atölye Hanem',
        profile: { source: 'project_profile', website: '', industry: '', description: '', audience: '', tone: '', defaultCta: '' },
        concept: { source: 'brand_concept', summary: '', personality: '' },
        userDirection: 'İlk metin',
        userDirectionSource: 'brand_description',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
      },
    );
    const t0 = Date.now();
    descStore.claimDescription(db, 'w1', t0);

    // User saves manual edit while refresh run is active -> succeeds (rev 2) & cancels active run
    const saveDuringRun = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandDescriptionWorkspace: { revision: 1, description: 'Kullanıcı güncel metni' },
      }),
      ctx('p'),
    );
    assert.equal(saveDuringRun.status, 200);
    assert.equal((await saveDuringRun.json()).brandDescriptionWorkspace.revision, 2);

    const lateFinish = descStore.finishDescription(
      db,
      enq.run.id,
      'w1',
      {
        description: 'Geç AI sonucu',
        provenance: {
          engineMode: 'specialist_prompt',
          model: 'm',
          generatedAt: '2026-12-07T12:00:00.000Z',
          specialists: [{ slug: 'business-strategist', name: 'Business Strategist', source: 'x', fingerprint: 'fp' }],
        },
        sources: [],
        warnings: [],
      },
      t0 + 100,
    );
    assert.equal(lateFinish.ok, false);
    assert.equal(lateFinish.status, 'cancelled');
    assert.equal(descStore.readDescription(db, 'p').description, 'Kullanıcı güncel metni');

    // Old client POST without descriptionRevision is rejected 409 once description row exists
    assert.equal((await api.POST(req('POST', { brandRevision: 1 }), ctx('p'))).status, 409);

    // Full strategy POST with descriptionRevision: 2 succeeds despite stale brief pending_run_id
    const postOk = await api.POST(req('POST', { descriptionRevision: 2 }), ctx('p'));
    assert.equal(postOk.status, 200);
    const afterGet = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(afterGet.brandDescriptionWorkspace.strategyStale, false);
    assert.equal(afterGet.columns.vertical_video.suggested[0].title, 'Yeni Dönem Fikri');
  } finally {
    db.close();
  }
});

test('imported project with brand_json description starts with source none (auto-ensure eligible), finish keeps 3 default channels and passes them to full strategy', async () => {
  const db = fixture();
  const capturedFullInputs = [];

  try {
    const { api, descStore } = setupStrategy(db, {
      generator: {
        generateFullStrategyAndIdeas: async (input) => {
          capturedFullInputs.push(input);
          return makeFullResult('local_imported_1', 'İthal Marka Fikri');
        },
      },
    });
    const ctxMod = loader()('src/lib/server/brand-description-context.ts');

    const importedBrandJson = JSON.stringify({
      website: 'https://ithalmarka.example',
      industry: 'Eğitim Teknolojisi',
      description: 'Kısa ithal profil açıklaması',
      audience: 'Öğretmenler ve veliler',
      tone: 'İlham verici',
      defaultCta: 'İncele',
      concept: 'Kısa profil konsepti',
    });
    db.prepare('INSERT INTO projects(id, name, brand_json, brand_concept_json) VALUES (?, ?, ?, ?)').run(
      'imported_proj',
      'İthal Marka',
      importedBrandJson,
      JSON.stringify({ summary: 'Konsept özeti', personality: 'Samimi' }),
    );

    // 1. Initial GET: short profile is seed ONLY -> workspace.description is '' and source is 'none'
    const getInit = await api.GET(req('GET'), ctx('imported_proj'));
    assert.equal(getInit.status, 200);
    const initData = await getInit.json();
    assert.equal(initData.hasStrategy, false);
    assert.equal(initData.brandDescriptionWorkspace.description, '');
    assert.equal(initData.brandDescriptionWorkspace.source, 'none');
    assert.equal(initData.brandDescriptionWorkspace.revision, 0);
    assert.equal(initData.initialData.brandDescription, '');
    assert.deepEqual(initData.initialData.socialChannels, ['Instagram', 'TikTok', 'YouTube']);
    assert.equal(
      db.prepare("SELECT brand_json FROM projects WHERE id = 'imported_proj'").get().brand_json,
      importedBrandJson,
    );

    // 2. Full strategy POST before ensure completes must reject 409 (must NOT migrate brand_json.description)
    const prematurePost = await api.POST(
      req('POST', { descriptionRevision: 0 }),
      ctx('imported_proj'),
    );
    assert.equal(prematurePost.status, 409);

    // 3. Context + ensure job -> finishDescription -> reload GET -> 3 default channels preserved
    const context = ctxMod.readBrandDescriptionContext(db, 'imported_proj');
    assert.equal(context.profile.description, 'Kısa ithal profil açıklaması');
    assert.equal(context.userDirection, '');
    assert.deepEqual(context.socialChannels, ['Instagram', 'TikTok', 'YouTube']);

    const enq = descStore.enqueueDescription(
      db,
      'imported_proj',
      { mode: 'ensure', expectedRevision: 0 },
      context,
    );
    assert.equal(enq.created, true);
    const t0 = Date.now();
    descStore.claimDescription(db, 'worker-1', t0);
    const fin = descStore.finishDescription(
      db,
      enq.run.id,
      'worker-1',
      {
        description: 'Siteden ve profilden üretilen tam marka açıklaması.',
        provenance: {
          engineMode: 'specialist_prompt',
          model: 'configured-model',
          generatedAt: '2026-12-07T12:00:00.000Z',
          specialists: [
            { slug: 'business-strategist', name: 'Business Strategist', source: 'x', fingerprint: 'fp' },
          ],
        },
        sources: [{ url: 'https://ithalmarka.example/', title: 'Ana Sayfa', fetchedAt: '2026-12-07T12:00:00.000Z' }],
        warnings: [],
      },
      t0 + 100,
    );
    assert.equal(fin.ok, true);
    assert.equal(fin.applied, true);

    const getAfterFinish = await (await api.GET(req('GET'), ctx('imported_proj'))).json();
    assert.equal(getAfterFinish.hasStrategy, true);
    assert.deepEqual(getAfterFinish.strategy.socialChannels, ['Instagram', 'TikTok', 'YouTube']);
    assert.equal(getAfterFinish.brandDescriptionWorkspace.description, 'Siteden ve profilden üretilen tam marka açıklaması.');
    assert.equal(getAfterFinish.brandDescriptionWorkspace.source, 'ai_generated');
    assert.equal(getAfterFinish.brandDescriptionWorkspace.revision, 1);

    // 4. Full strategy POST receives the 3 default channels and exact generated description
    const fullRes = await api.POST(req('POST', { descriptionRevision: 1 }), ctx('imported_proj'));
    assert.equal(fullRes.status, 200);
    assert.equal(capturedFullInputs.length, 1);
    assert.deepEqual(capturedFullInputs[0].socialChannels, ['Instagram', 'TikTok', 'YouTube']);
    assert.equal(
      capturedFullInputs[0].brandDescription,
      'Siteden ve profilden üretilen tam marka açıklaması.',
    );
  } finally {
    db.close();
  }
});
