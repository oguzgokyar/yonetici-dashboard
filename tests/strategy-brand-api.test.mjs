import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

const brief = {
  offering: 'Düşük maliyetli Maker etkinlikleri',
  audience: '7-14 yaş çocuklar ve ebeveynler',
  transformation: 'Pasif tüketimden üretime geçiş',
  differentiation: 'Mekanizmayı yaparken nedenini anlama',
  valuesAndBoundaries: 'Yetişkin gözetimi ve mahremiyet',
  vision: 'Gelecekte robotik',
};

const document = {
  valueProposition: 'Kime: çocuklar ve ebeveynler. Ne: Maker. Fayda: özgüven.',
  nicheAndPositioning: 'Maker ve STEM; yalnızca dekoratif el işi değil.',
  brandDna: 'Erişilebilir üretim; toplumsal fayda; yaparak öğrenme.',
  contentPillars: '1. Maker. 2. Dijital. 3. Girişim. 4. Değer.',
  slogans: 'Ana: Dünyayı inşa et.',
};

function setup(db, stubs = {}) {
  const store = loader()('src/lib/server/strategy-brand-store.ts');
  store.migrateBrandBriefs(db);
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
    ...(stubs.extra || {}),
  })('src/app/api/projects/[projectId]/strategy/route.ts');
  return { api, store, model: loader()('src/lib/strategy-brand-brief.ts') };
}

const ctx = (projectId) => ({ params: Promise.resolve({ projectId }) });
const req = (method, body) =>
  new Request('http://localhost/api/projects/p/strategy', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

test('GET legacy prefills without writes, is project scoped, and returns 404 for missing project', async () => {
  const db = fixture();
  try {
    const { api } = setup(db);
    const res = await api.GET(req('GET'), ctx('p'));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.hasStrategy, true);
    assert.deepEqual(data.strategy.competitors, ['@elle_girilen']);
    assert.equal(data.brandWorkspace.mode, 'legacy');
    assert.equal(data.brandWorkspace.revision, 0);
    assert.equal(data.brandWorkspace.documentStatus, 'draft');
    assert.equal(data.brandWorkspace.strategyStale, false);
    assert.equal(data.brandWorkspace.state.brief.offering, 'Eski açıklama');
    assert.equal(data.brandWorkspace.state.brief.audience, 'Ebeveynler');
    assert.equal(data.brandWorkspace.state.provenance, null);
    assert.equal(data.brandWorkspace.state.documentSource, 'none');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM project_brand_briefs').get().c, 0);

    const otherRes = await api.GET(req('GET'), ctx('other'));
    assert.equal(otherRes.status, 200);
    const otherData = await otherRes.json();
    assert.equal(otherData.brandWorkspace.state.brief.offering, '');

    const missingRes = await api.GET(req('GET'), ctx('missing'));
    assert.equal(missingRes.status, 404);
    assert.equal((await missingRes.json()).success, false);
  } finally {
    db.close();
  }
});

test('GET fails explicitly on corrupt state_json and ignores pending:/local_ runIds in rescue', async () => {
  const db = fixture();
  const polledRunIds = [];
  try {
    const { api } = setup(db, {
      generator: {
        checkAndFinalizeHermesRun: async (runId) => {
          polledRunIds.push(runId);
          return { status: 'running' };
        },
      },
    });

    const freshTime = new Date().toISOString();
    db.prepare("UPDATE project_brand_strategies SET generation_status='generating', current_run_id='pending:abc', updated_at=? WHERE project_id='p'").run(freshTime);
    await api.GET(req('GET'), ctx('p'));
    db.prepare("UPDATE project_brand_strategies SET current_run_id='local_123', updated_at=? WHERE project_id='p'").run(freshTime);
    await api.GET(req('GET'), ctx('p'));
    assert.deepEqual(polledRunIds, []);

    db.prepare("UPDATE project_brand_strategies SET current_run_id='hermes-real-1', updated_at=? WHERE project_id='p'").run(freshTime);
    await api.GET(req('GET'), ctx('p'));
    assert.deepEqual(polledRunIds, ['hermes-real-1']);

    db.prepare("INSERT INTO project_brand_briefs(project_id,revision,state_json,created_at,updated_at) VALUES ('other',1,'{corrupt','2026','2026')").run();
    await assert.rejects(() => api.GET(req('GET'), ctx('other')), /JSON/i);
  } finally {
    db.close();
  }
});

test('PUT save, approve, stale revision, anti-forgery, provenance receipts, and needs_review lifecycle', async () => {
  const db = fixture();
  try {
    const { api, store } = setup(db);

    const provenance = {
      engineMode: 'specialist_prompt',
      model: 'configured-model',
      generatedAt: '2026-12-06T22:25:00.000Z',
      specialists: [
        { slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'fp1' },
      ],
    };
    const receipt = store.saveDocumentReceipt(db, 'p', document, provenance);

    // 1. Forged client approval/provenance without receipt is ignored
    const save1 = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'TikTok'],
        competitors: ['  @elle_girilen  ', '@yeni_rakip'],
        brandWorkspace: {
          revision: 0,
          action: 'save',
          brief,
          document,
          approvedSourceKey: 'forged',
          provenance: { engineMode: 'specialist_prompt', model: 'fake', generatedAt: 'now', specialists: [{ slug: 'fake' }] },
          documentSource: 'ai_generated',
        },
      }),
      ctx('p'),
    );
    assert.equal(save1.status, 200);
    const body1 = await save1.json();
    assert.equal(body1.brandWorkspace.mode, 'structured');
    assert.equal(body1.brandWorkspace.revision, 1);
    assert.equal(body1.brandWorkspace.documentStatus, 'draft');
    assert.equal(body1.brandWorkspace.state.provenance, null);
    assert.equal(body1.brandWorkspace.state.documentSource, 'manual');
    assert.equal(
      db.prepare("SELECT brand_description FROM project_brand_strategies WHERE project_id='p'").get().brand_description,
      'Eski açıklama',
    );
    assert.equal(
      JSON.parse(db.prepare("SELECT brand_json FROM projects WHERE id='p'").get().brand_json).description,
      'Eski açıklama',
    );

    // 2. Stale revision 0 -> 409
    const staleRes = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: [],
        brandWorkspace: { revision: 0, action: 'save', brief, document },
      }),
      ctx('p'),
    );
    assert.equal(staleRes.status, 409);

    // 3. Invalid/cross-project provenanceReceipt -> 400
    const badReceipt = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: [],
        brandWorkspace: { revision: 1, action: 'save', brief, document, provenanceReceipt: 'nonexistent-receipt' },
      }),
      ctx('p'),
    );
    assert.equal(badReceipt.status, 400);

    // 4. Approve with valid server receipt -> revision 2, approved, provenance attached, brand_description updated, projects.brand_json untouched
    const approveRes = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'TikTok'],
        competitors: ['@elle_girilen'],
        brandWorkspace: {
          revision: 1,
          action: 'approve',
          brief,
          document,
          provenanceReceipt: receipt.receiptId,
        },
      }),
      ctx('p'),
    );
    assert.equal(approveRes.status, 200);
    const approveBody = await approveRes.json();
    assert.equal(approveBody.brandWorkspace.revision, 2);
    assert.equal(approveBody.brandWorkspace.documentStatus, 'approved');
    assert.equal(approveBody.brandWorkspace.state.documentSource, 'ai_generated');
    assert.deepEqual(approveBody.brandWorkspace.state.provenance, provenance);

    const stratDesc = db.prepare("SELECT brand_description FROM project_brand_strategies WHERE project_id='p'").get().brand_description;
    assert.match(stratDesc, /1\. Marka Değer Vaadi/);
    assert.match(stratDesc, /5\. Slogan ve Motto/);
    assert.equal(
      JSON.parse(db.prepare("SELECT brand_json FROM projects WHERE id='p'").get().brand_json).description,
      'Eski açıklama',
    );

    // 5. Editing document and saving -> needs_review, ai_edited, preserves approvedDocument & provenance
    const editRes = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'TikTok'],
        competitors: ['@elle_girilen'],
        brandWorkspace: {
          revision: 2,
          action: 'save',
          brief,
          document: { ...document, slogans: 'Elle güncellenen slogan' },
        },
      }),
      ctx('p'),
    );
    assert.equal(editRes.status, 200);
    const editBody = await editRes.json();
    assert.equal(editBody.brandWorkspace.revision, 3);
    assert.equal(editBody.brandWorkspace.documentStatus, 'needs_review');
    assert.equal(editBody.brandWorkspace.state.documentSource, 'ai_edited');
    assert.deepEqual(editBody.brandWorkspace.state.approvedDocument, document);
    assert.deepEqual(editBody.brandWorkspace.state.provenance, provenance);
  } finally {
    db.close();
  }
});

test('PUT validates inputs (400/404), blocks during generation (409), and preserves legacy PUT until structured', async () => {
  const db = fixture();
  try {
    const { api } = setup(db);

    // Validation 400/404
    assert.equal((await api.PUT(req('PUT', { brandName: 'X', socialChannels: ['Instagram'], competitors: [] }), ctx('missing'))).status, 404);
    assert.equal((await api.PUT(req('PUT', { brandName: '', socialChannels: ['Instagram'], competitors: [] }), ctx('p'))).status, 400);
    assert.equal((await api.PUT(req('PUT', { brandName: 'X', socialChannels: [], competitors: [] }), ctx('p'))).status, 400);
    assert.equal((await api.PUT(req('PUT', { brandName: 'X', socialChannels: ['LinkedIn'], competitors: [] }), ctx('p'))).status, 400);
    assert.equal((await api.PUT(req('PUT', { brandName: 'X', socialChannels: ['Instagram'], competitors: 'bad' }), ctx('p'))).status, 400);
    assert.equal((await api.PUT(req('PUT', { brandName: 'X', socialChannels: ['Instagram'], competitors: [], brandWorkspace: { revision: 0, action: 'unknown', brief, document } }), ctx('p'))).status, 400);

    // Legacy PUT works before structured row exists
    const legacyPut = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        brandDescription: 'Güncel legacy açıklama',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
      }),
      ctx('p'),
    );
    assert.equal(legacyPut.status, 200);
    assert.equal(JSON.parse(db.prepare("SELECT brand_json FROM projects WHERE id='p'").get().brand_json).description, 'Güncel legacy açıklama');

    // Generating blocks PUT with 409
    db.prepare("UPDATE project_brand_strategies SET generation_status='generating' WHERE project_id='p'").run();
    const busyPut = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandWorkspace: { revision: 0, action: 'save', brief, document },
      }),
      ctx('p'),
    );
    assert.equal(busyPut.status, 409);

    // Structured save succeeds once idle, then legacy PUT without brandWorkspace gets 409
    db.prepare("UPDATE project_brand_strategies SET generation_status='idle' WHERE project_id='p'").run();
    const structuredPut = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandWorkspace: { revision: 0, action: 'save', brief, document },
      }),
      ctx('p'),
    );
    assert.equal(structuredPut.status, 200);

    const blockedLegacy = await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        brandDescription: 'Ezme girişimi',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
      }),
      ctx('p'),
    );
    assert.equal(blockedLegacy.status, 409);

    // keep idea and other project untouched
    assert.equal(db.prepare("SELECT title FROM project_strategy_ideas WHERE id='keep'").get().title, 'Korunacak fikir');
    assert.equal(db.prepare("SELECT brand_json FROM projects WHERE id='other'").get().brand_json, '{}');
  } finally {
    db.close();
  }
});

test('POST enforces approved revision, binds full approved context, prevents concurrent runs, and survives reset', async () => {
  const db = fixture();
  let capturedInputs = [];
  let resolveRun;

  try {
    const { api } = setup(db, {
      generator: {
        generateFullStrategyAndIdeas: async (input) => {
          capturedInputs.push(input);
          await new Promise((resolve) => {
            resolveRun = resolve;
          });
          return {
            overview: {
              brandIdentity: { tone: 'Samimi', valueProposition: 'VP', positioning: 'NP', keyMessaging: 'KM' },
              competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: 'Fark' },
              audienceVoc: { targetPersona: 'Ebeveyn', painPoints: [], frequentQuestions: [], winningHooks: [] },
              growthStrategy: { primaryPillars: ['Maker'], weeklyPostingPlan: 'Haftada 3', channelPriorities: [], conversionFunnel: '' },
            },
            ideas: {
              vertical_video: [{ columnType: 'vertical_video', title: 'Yeni', hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' }],
              carousel: [],
              single_post: [],
              engagement: [],
            },
            engineType: 'The Agency Swarm (CliProxyAPI)',
            runId: 'local_999',
            skillsUsed: [],
          };
        },
      },
    });

    // Draft save then approve
    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'TikTok'],
        competitors: ['@elle_girilen', '@ikinci'],
        brandWorkspace: { revision: 0, action: 'save', brief, document },
      }),
      ctx('p'),
    );

    // Cannot POST while draft (409)
    const draftPost = await api.POST(req('POST', { brandRevision: 1 }), ctx('p'));
    assert.equal(draftPost.status, 409);

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram', 'TikTok'],
        competitors: ['@elle_girilen', '@ikinci'],
        brandWorkspace: { revision: 1, action: 'approve', brief, document },
      }),
      ctx('p'),
    );

    // Wrong revision -> 409
    assert.equal((await api.POST(req('POST', { brandRevision: 1 }), ctx('p'))).status, 409);
    assert.equal(capturedInputs.length, 0);

    // Concurrent POSTs: forged brandDescription/competitors ignored; second gets 409
    const p1 = api.POST(
      req('POST', {
        brandRevision: 2,
        brandName: 'SAHTE',
        brandDescription: 'SAHTE METİN',
        competitors: ['@sahte_rakip'],
      }),
      ctx('p'),
    );
    await new Promise((r) => setTimeout(r, 20));
    const p2 = await api.POST(req('POST', { brandRevision: 2 }), ctx('p'));
    assert.equal(p2.status, 409);
    assert.equal(capturedInputs.length, 1);

    resolveRun();
    const res1 = await p1;
    assert.equal(res1.status, 200);
    assert.equal(capturedInputs[0].brandName, 'Atölye Hanem');
    assert.match(capturedInputs[0].brandDescription, /1\. Marka Değer Vaadi/);
    assert.doesNotMatch(capturedInputs[0].brandDescription, /SAHTE METİN/);
    assert.deepEqual(capturedInputs[0].competitors, ['@elle_girilen', '@ikinci']);

    // GET now reports strategyStale: false and keep idea preserved
    const get1 = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(get1.brandWorkspace.strategyStale, false);
    assert.equal(get1.columns.vertical_video.hidden.length, 1);
    assert.equal(get1.columns.vertical_video.suggested.length, 1);

    // Channel change makes strategyStale: true while keeping documentStatus approved
    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen', '@ikinci'],
        brandWorkspace: { revision: 2, action: 'save', brief, document },
      }),
      ctx('p'),
    );
    const get2 = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(get2.brandWorkspace.documentStatus, 'approved');
    assert.equal(get2.brandWorkspace.strategyStale, true);

    // DELETE reset clears hashes/ideas but preserves brief/document/approval
    const delRes = await api.DELETE(req('DELETE'), ctx('p'));
    assert.equal(delRes.status, 200);
    const get3 = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(get3.brandWorkspace.mode, 'structured');
    assert.equal(get3.brandWorkspace.documentStatus, 'approved');
    assert.equal(get3.brandWorkspace.strategyStale, false);
    assert.equal(get3.columns.vertical_video.suggested.length, 0);
  } finally {
    db.close();
  }
});

test('late completion after DELETE reset returns 409 and does not revive strategy or ideas', async () => {
  const db = fixture();
  let resolveRun;

  try {
    const { api } = setup(db, {
      generator: {
        generateFullStrategyAndIdeas: async () => {
          await new Promise((resolve) => {
            resolveRun = resolve;
          });
          return {
            overview: {
              brandIdentity: { tone: 'T', valueProposition: 'V', positioning: 'P', keyMessaging: 'K' },
              competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: '' },
              audienceVoc: { targetPersona: '', painPoints: [], frequentQuestions: [], winningHooks: [] },
              growthStrategy: { primaryPillars: [], weeklyPostingPlan: '', channelPriorities: [], conversionFunnel: '' },
            },
            ideas: {
              vertical_video: [{ columnType: 'vertical_video', title: 'Hayalet', hook: '', description: '', structure: [], targetChannel: 'Instagram' }],
              carousel: [],
              single_post: [],
              engagement: [],
            },
            engineType: 'The Agency Swarm (CliProxyAPI)',
            runId: 'local_late',
            skillsUsed: [],
          };
        },
      },
    });

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandWorkspace: { revision: 0, action: 'approve', brief, document },
      }),
      ctx('p'),
    );

    const postPromise = api.POST(req('POST', { brandRevision: 1 }), ctx('p'));
    await new Promise((r) => setTimeout(r, 20));
    await api.DELETE(req('DELETE'), ctx('p'));

    resolveRun();
    const postRes = await postPromise;
    assert.equal(postRes.status, 409);

    const getAfter = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(getAfter.strategy.generationStatus, 'idle');
    assert.equal(getAfter.columns.vertical_video.suggested.length, 0);
  } finally {
    db.close();
  }
});

test('GET rescue finalizes completed Hermes run atomically, promotes pending hash, and preserves keep idea', async () => {
  const db = fixture();
  try {
    const { api } = setup(db, {
      generator: {
        checkAndFinalizeHermesRun: async (runId) => {
          assert.equal(runId, 'hermes-run-77');
          return {
            status: 'completed',
            result: {
              overview: {
                brandIdentity: { tone: 'Samimi', valueProposition: 'VP', positioning: 'NP', keyMessaging: 'KM' },
                competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: 'Fark' },
                audienceVoc: { targetPersona: 'Ebeveyn', painPoints: [], frequentQuestions: [], winningHooks: [] },
                growthStrategy: { primaryPillars: ['Maker'], weeklyPostingPlan: 'Haftada 3', channelPriorities: [], conversionFunnel: '' },
              },
              ideas: {
                vertical_video: [{ columnType: 'vertical_video', title: 'Hermes Fikri', hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' }],
                carousel: [],
                single_post: [],
                engagement: [],
              },
              engineType: 'Hermes Agent (v1/runs)',
              runId: 'hermes-run-77',
              skillsUsed: [],
            },
          };
        },
      },
    });

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandWorkspace: { revision: 0, action: 'approve', brief, document },
      }),
      ctx('p'),
    );

    const store = loader()('src/lib/server/strategy-brand-store.ts');
    const savedBrief = store.readBrief(db, 'p');
    const expectedHash = store.strategyContextHash('Atölye Hanem', savedBrief.state, ['Instagram'], ['@elle_girilen']);
    const freshTime = new Date().toISOString();

    db.prepare("UPDATE project_brand_strategies SET generation_status='generating', current_run_id='hermes-run-77', updated_at=? WHERE project_id='p'").run(freshTime);
    db.prepare("UPDATE project_brand_briefs SET pending_run_id='hermes-run-77', pending_context_hash=?, updated_at=? WHERE project_id='p'").run(expectedHash, freshTime);

    const res = await api.GET(req('GET'), ctx('p'));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.strategy.generationStatus, 'completed');
    assert.equal(data.brandWorkspace.strategyStale, false);
    assert.equal(data.columns.vertical_video.hidden.length, 1);
    assert.equal(data.columns.vertical_video.suggested.length, 1);
    assert.equal(data.columns.vertical_video.suggested[0].title, 'Hermes Fikri');
  } finally {
    db.close();
  }
});

test('GET completed first then POST returns 200 idempotent success with single ideas insert; reset or other run remains 409', async () => {
  const db = fixture();
  let resolveRun;
  let callCount = 0;

  const makeHermesResult = (runId, title) => ({
    overview: {
      brandIdentity: { tone: 'Samimi', valueProposition: 'VP', positioning: 'NP', keyMessaging: 'KM' },
      competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: 'Fark' },
      audienceVoc: { targetPersona: 'Ebeveyn', painPoints: [], frequentQuestions: [], winningHooks: [] },
      growthStrategy: { primaryPillars: ['Maker'], weeklyPostingPlan: 'Haftada 3', channelPriorities: [], conversionFunnel: '' },
    },
    ideas: {
      vertical_video: [{ columnType: 'vertical_video', title, hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' }],
      carousel: [],
      single_post: [],
      engagement: [],
    },
    engineType: 'Hermes Agent (v1/runs)',
    runId,
    skillsUsed: [{ skill: 'outlier-post-finder', role: 'Kanca' }],
  });

  try {
    const { api } = setup(db, {
      generator: {
        checkAndFinalizeHermesRun: async (runId) => ({
          status: 'completed',
          result: makeHermesResult(runId, 'Hermes Tekil Fikir'),
        }),
        generateFullStrategyAndIdeas: async (input) => {
          callCount += 1;
          const currentCall = callCount;
          input.onDispatched?.(currentCall === 1 ? 'hermes-run-88' : 'hermes-run-99');
          await new Promise((resolve) => {
            resolveRun = resolve;
          });
          if (currentCall === 1) {
            return {
              ...makeHermesResult('local_fallback_88', 'Yerel Yedek Fikir'),
              engineType: 'The Agency Swarm (CliProxyAPI)',
            };
          }
          return makeHermesResult('hermes-run-99', 'Başka Koşu Fikri');
        },
      },
    });

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandWorkspace: { revision: 0, action: 'approve', brief, document },
      }),
      ctx('p'),
    );

    // 1. Start deferred POST (dispatches hermes-run-88)
    const postPromise1 = api.POST(req('POST', { brandRevision: 1 }), ctx('p'));
    await new Promise((r) => setTimeout(r, 20));

    // 2. GET rescues and completes hermes-run-88 first
    const getRes = await api.GET(req('GET'), ctx('p'));
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.strategy.generationStatus, 'completed');
    assert.equal(getData.strategy.currentRunId, 'hermes-run-88');
    assert.equal(getData.columns.vertical_video.suggested.length, 1);

    // 3. Deferred POST finishes later -> 200 idempotent success, single ideas insert, persisted metadata returned
    resolveRun();
    const postRes1 = await postPromise1;
    assert.equal(postRes1.status, 200);
    const postData1 = await postRes1.json();
    assert.equal(postData1.success, true);
    assert.equal(postData1.runId, 'hermes-run-88');
    assert.equal(postData1.engineType, 'Hermes Agent (v1/runs)');

    const suggestedIdeas = db
      .prepare("SELECT title FROM project_strategy_ideas WHERE project_id='p' AND status='suggested'")
      .all();
    assert.equal(suggestedIdeas.length, 1);
    assert.equal(suggestedIdeas[0].title, 'Hermes Tekil Fikir');

    // 4. Another deferred POST is reset via DELETE and replaced by a different completed run -> old POST gets 409
    const postPromise2 = api.POST(req('POST', { brandRevision: 1 }), ctx('p'));
    await new Promise((r) => setTimeout(r, 20));
    await api.DELETE(req('DELETE'), ctx('p'));

    db.prepare(
      "UPDATE project_brand_strategies SET generation_status='completed', current_run_id='hermes-other-run' WHERE project_id='p'",
    ).run();

    resolveRun();
    const postRes2 = await postPromise2;
    assert.equal(postRes2.status, 409);
  } finally {
    db.close();
  }
});

test('deferred POST + GET Hermes failed keeps run pending so subsequent direct fallback succeeds, while >10min stale failed run still times out', async () => {
  const db = fixture();
  let resolveRun;

  try {
    const { api } = setup(db, {
      generator: {
        checkAndFinalizeHermesRun: async (runId) => {
          assert.match(runId, /^hermes-/);
          return { status: 'failed' };
        },
        generateFullStrategyAndIdeas: async (input) => {
          input.onDispatched?.('hermes-failed-fallback-1');
          await new Promise((resolve) => {
            resolveRun = resolve;
          });
          return {
            overview: {
              brandIdentity: { tone: 'Samimi', valueProposition: 'VP', positioning: 'NP', keyMessaging: 'KM' },
              competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: 'Fark' },
              audienceVoc: { targetPersona: 'Ebeveyn', painPoints: [], frequentQuestions: [], winningHooks: [] },
              growthStrategy: { primaryPillars: ['Maker'], weeklyPostingPlan: 'Haftada 3', channelPriorities: [], conversionFunnel: '' },
            },
            ideas: {
              vertical_video: [{ columnType: 'vertical_video', title: 'Direct Fallback Fikri', hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' }],
              carousel: [],
              single_post: [],
              engagement: [],
            },
            engineType: 'The Agency Swarm (CliProxyAPI)',
            runId: 'local_direct_fallback_1',
            skillsUsed: [],
          };
        },
      },
    });

    await api.PUT(
      req('PUT', {
        brandName: 'Atölye Hanem',
        socialChannels: ['Instagram'],
        competitors: ['@elle_girilen'],
        brandWorkspace: { revision: 0, action: 'approve', brief, document },
      }),
      ctx('p'),
    );

    // 1. Deferred POST dispatches Hermes and waits for direct synthesis fallback
    const postPromise = api.POST(req('POST', { brandRevision: 1 }), ctx('p'));
    await new Promise((r) => setTimeout(r, 20));

    // 2. GET sees Hermes status='failed' while POST is still fresh -> must NOT mark failed or clear pending
    const getDuringFallback = await api.GET(req('GET'), ctx('p'));
    assert.equal(getDuringFallback.status, 200);
    const duringData = await getDuringFallback.json();
    assert.equal(duringData.strategy.generationStatus, 'generating');
    assert.equal(
      db.prepare("SELECT pending_run_id FROM project_brand_briefs WHERE project_id='p'").get().pending_run_id,
      'hermes-failed-fallback-1',
    );

    // 3. Subsequent direct result from POST succeeds -> 200 and finalizes cleanly
    resolveRun();
    const postRes = await postPromise;
    assert.equal(postRes.status, 200);
    const postData = await postRes.json();
    assert.equal(postData.success, true);
    assert.equal(postData.runId, 'local_direct_fallback_1');

    const getAfter = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(getAfter.strategy.generationStatus, 'completed');
    assert.equal(getAfter.brandWorkspace.strategyStale, false);
    assert.equal(getAfter.columns.vertical_video.suggested[0].title, 'Direct Fallback Fikri');

    // 4. Orphaned Hermes run (>10min old, e.g. after process restart) with status='failed' still times out on GET
    const staleTime = new Date(Date.now() - 11 * 60 * 1000).toISOString();
    db.prepare(
      "UPDATE project_brand_strategies SET generation_status='generating', current_run_id='hermes-orphaned-2', updated_at=? WHERE project_id='p'",
    ).run(staleTime);
    db.prepare(
      "UPDATE project_brand_briefs SET pending_run_id='hermes-orphaned-2', pending_context_hash='stale-hash', updated_at=? WHERE project_id='p'",
    ).run(staleTime);

    const getAfterTimeout = await (await api.GET(req('GET'), ctx('p'))).json();
    assert.equal(getAfterTimeout.strategy.generationStatus, 'failed');
    assert.equal(
      db.prepare("SELECT pending_run_id FROM project_brand_briefs WHERE project_id='p'").get().pending_run_id,
      '',
    );
  } finally {
    db.close();
  }
});
