import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

const brief = {
  offering: 'Düşük maliyetli Maker etkinlikleri',
  audience: '7-14 yaş çocuklar ve ebeveynler',
  transformation: 'Tüketimden üretime geçiş',
  differentiation: 'Mekanizmayı yaparken öğrenme',
  valuesAndBoundaries: 'Yetişkin gözetimi ve mahremiyet',
  vision: 'Gelecekte robotik',
};

const document = {
  valueProposition: 'Kime: çocuklar ve ebeveynler. Ne: Maker. Fayda: özgüven.',
  nicheAndPositioning: 'Maker ve STEM odağı.',
  brandDna: 'Erişilebilir üretim; toplumsal fayda.',
  contentPillars: '1. Maker. 2. Dijital. 3. Girişim. 4. Değer.',
  slogans: 'Ana: Dünyayı inşa et.',
};

function setupIdeas(db, stubs = {}) {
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
      generateNewIdeasForColumn: async () => [],
      generateIdeasAcrossAllColumns: async () => ({
        vertical_video: [],
        carousel: [],
        single_post: [],
        engagement: [],
      }),
      ...stubs,
    },
  })('src/app/api/projects/[projectId]/strategy/ideas/route.ts');
  return { api, store, model: loader()('src/lib/strategy-brand-brief.ts') };
}

const req = (method, body) =>
  new Request('http://localhost/api/projects/p/strategy/ideas', {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const ctx = (projectId) => ({ params: Promise.resolve({ projectId }) });

test('structured ideas generation requires current approved context and fresh strategy, while preserving hidden ideas', async () => {
  const db = fixture();
  const capturedSingle = [];
  const capturedAll = [];
  try {
    const { api, store, model } = setupIdeas(db, {
      generateNewIdeasForColumn: async (input) => {
        capturedSingle.push(input);
        return [
          {
            columnType: 'vertical_video',
            title: 'Tek Kolon Fikri',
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
            { columnType: 'vertical_video', title: 'Tüm Kolon Fikri', hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' },
          ],
          carousel: [],
          single_post: [],
          engagement: [],
        };
      },
    });

    // Save draft -> 409 for generation
    const draft = model.normalizeState({ brief, document });
    store.writeBrief(db, 'p', draft, 0);
    assert.equal((await api.POST(req('POST', { scope: 'single_column', columnType: 'vertical_video' }), ctx('p'))).status, 409);
    assert.equal((await api.POST(req('POST', { scope: 'all_columns' }), ctx('p'))).status, 409);

    // Approve, but strategy hash is still stale (missing) -> 409
    const approved = model.approveState('Atölye Hanem', draft);
    store.writeBrief(db, 'p', approved, 1);
    db.prepare("UPDATE project_brand_strategies SET brand_description = ?, generation_status = 'completed' WHERE project_id = 'p'")
      .run(model.formatBrandContext(approved));
    assert.equal((await api.POST(req('POST', { scope: 'single_column', columnType: 'vertical_video' }), ctx('p'))).status, 409);

    // Sync strategy hash -> both single_column and all_columns succeed with approved context
    const hash = store.strategyContextHash('Atölye Hanem', approved, ['Instagram', 'TikTok', 'YouTube'], ['@elle_girilen']);
    db.prepare('UPDATE project_brand_briefs SET strategy_context_hash = ? WHERE project_id = ?').run(hash, 'p');

    const singleRes = await api.POST(req('POST', { scope: 'single_column', columnType: 'vertical_video' }), ctx('p'));
    assert.equal(singleRes.status, 200);
    assert.equal(capturedSingle.length, 1);
    assert.match(capturedSingle[0].brandDescription, /1\. Marka Değer Vaadi/);
    assert.match(capturedSingle[0].brandDescription, /Gelecek Vizyonu/);

    const allRes = await api.POST(req('POST', { scope: 'all_columns' }), ctx('p'));
    assert.equal(allRes.status, 200);
    assert.equal(capturedAll.length, 1);
    assert.match(capturedAll[0].brandDescription, /4\. Temel İçerik Sütunları/);

    // Existing hidden 'keep' idea is still present
    assert.equal(db.prepare("SELECT status FROM project_strategy_ideas WHERE id='keep'").get().status, 'hidden');

    // Editing document -> needs_review -> blocks model generation (409), but insert_single_idea, PUT hide/restore, and DELETE still work!
    const edited = model.normalizeState({
      brief,
      document: { ...document, slogans: 'Değişmiş' },
      approvedDocument: approved.approvedDocument,
      approvedSourceKey: approved.approvedSourceKey,
    });
    store.writeBrief(db, 'p', edited, 2);
    assert.equal((await api.POST(req('POST', { scope: 'single_column', columnType: 'vertical_video' }), ctx('p'))).status, 409);

    const insertSingle = await api.POST(
      req('POST', {
        scope: 'insert_single_idea',
        idea: { columnType: 'carousel', title: 'Asistan Fikri', hook: 'H', description: 'D', structure: ['1'] },
      }),
      ctx('p'),
    );
    assert.equal(insertSingle.status, 200);

    const toggleRes = await api.PUT(req('PUT', { ideaId: 'keep', action: 'toggle_hide' }), ctx('p'));
    assert.equal(toggleRes.status, 200);
  } finally {
    db.close();
  }
});

test('legacy project without structured brief continues to generate ideas normally', async () => {
  const db = fixture();
  const captured = [];
  try {
    const { api } = setupIdeas(db, {
      generateNewIdeasForColumn: async (input) => {
        captured.push(input);
        return [{ columnType: 'vertical_video', title: 'Legacy Fikir', hook: 'H', description: 'D', structure: ['1'], targetChannel: 'Instagram' }];
      },
    });
    const res = await api.POST(req('POST', { scope: 'single_column', columnType: 'vertical_video' }), ctx('p'));
    assert.equal(res.status, 200);
    assert.equal(captured[0].brandDescription, 'Eski açıklama');
  } finally {
    db.close();
  }
});

test('strategy-generator Hermes and direct synthesis prompts enforce manual-account and brand-priority rules', async () => {
  const prompts = [];
  const sg = loader({
    '@/lib/server/canva-config': { getCanvaConfig: () => ({ baseUrl: 'http://hermes.local', apiKey: '' }) },
    '@/lib/server/hermes-agent-client': {
      dispatchHermesCanvaTask: async ({ taskPrompt }) => {
        prompts.push({ engine: 'hermes', text: taskPrompt });
        return { dispatched: false };
      },
    },
    '@/lib/server/competitor-live-fetcher': {
      getCompetitorOutlierInsights: () => ({
        activeOutliers: [
          { platform: 'instagram', username: 'elle_girilen', title: 'Örnek Video', views: 500, likes: 20, comments: 2, url: 'https://instagram.com/p/1' },
        ],
        summaryNote: 'Girilen hesaplara ait 1 içerik kaydı bulundu; bu kayıtlar hesap medyanına göre doğrulanmış outlier değildir.',
      }),
    },
    '@/lib/server/cliproxy-text': {
      completeText: async (system, user) => {
        prompts.push({ engine: 'direct', text: `${system}\n${user}` });
        return {
          content: JSON.stringify({
            overview: {
              brandIdentity: { tone: 'T', valueProposition: 'VP', positioning: 'P', keyMessaging: 'K' },
              competitorAnalysis: { contentGaps: [], viralPatternsToAdapt: [], differentiationAngle: '' },
              audienceVoc: { targetPersona: '', painPoints: [], frequentQuestions: [], winningHooks: [] },
              growthStrategy: { primaryPillars: [], weeklyPostingPlan: '', channelPriorities: [], conversionFunnel: '' },
            },
            ideas: { vertical_video: [], carousel: [], single_post: [], engagement: [] },
          }),
          model: 'test-model',
        };
      },
      parseJsonResponse: (t) => JSON.parse(t),
    },
  })('src/lib/server/strategy-generator.ts');

  await sg.generateFullStrategyAndIdeas({
    brandName: 'Atölye Hanem',
    brandDescription: 'Onaylı marka vaadi ve 4 sütun',
    socialChannels: ['Instagram'],
    competitors: ['@elle_girilen'],
  });

  assert.equal(prompts.length, 2);
  for (const p of prompts) {
    assert.match(p.text, /@elle_girilen/);
    assert.match(p.text, /Onaylı marka vaadi ve 4 sütun/);
    assert.doesNotMatch(p.text, /use industry best practices/i);
    assert.doesNotMatch(p.text, /Sektör liderleri baz alınsın/i);
    assert.doesNotMatch(p.text, /Live Verified Competitor Outlier/i);
    assert.doesNotMatch(p.text, /Canlı Doğrulanmış Viral/i);
    assert.match(p.text, /(new competitor|yeni.*hesap.*ekleme|do not add)/i);
    assert.match(p.text, /(secondary reference|yardımcı referans)/i);
    assert.match(p.text, /(unverified|kanıtsız|verified evidence)/i);
  }
});
