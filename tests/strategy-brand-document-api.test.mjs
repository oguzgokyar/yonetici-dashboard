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

const generatedDoc = {
  valueProposition: 'Kime: çocuklar ve ebeveynler. Ne: Maker. Fayda: özgüven.',
  nicheAndPositioning: 'Maker ve STEM odağı.',
  brandDna: 'Erişilebilir üretim; toplumsal fayda; yaparak öğrenme.',
  contentPillars: '1. Maker. 2. Dijital. 3. Girişim. 4. Değer.',
  slogans: 'Ana: Dünyayı inşa et.',
};

const generatedProvenance = {
  engineMode: 'specialist_prompt',
  model: 'configured-model',
  generatedAt: '2026-12-06T22:20:00.000Z',
  specialists: [
    { slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'fp-1' },
    { slug: 'brand-guardian', name: 'Brand Guardian', source: 'design/design-brand-guardian.md', fingerprint: 'fp-2' },
    { slug: 'social-media-research', name: 'Social Media Research', source: 'social-media/social-media-research/SKILL.md#stage-1-4', fingerprint: 'fp-3' },
  ],
};

function setup(db, generatorImpl) {
  const store = loader()('src/lib/server/strategy-brand-store.ts');
  store.migrateBrandBriefs(db);
  return loader({
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/strategy-brand-generator': {
      generateBrandDocument: generatorImpl,
    },
  })('src/app/api/projects/[projectId]/strategy/brand-document/route.ts');
}

const postReq = (projectId, body) => [
  new Request(`http://localhost/api/projects/${projectId}/strategy/brand-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }),
  { params: Promise.resolve({ projectId }) },
];

test('POST generates brand document draft with server receipt and leaves core tables untouched', async () => {
  const db = fixture();
  let calls = 0;
  try {
    const api = setup(db, async (brandName, inputBrief) => {
      calls++;
      assert.equal(brandName, 'Atölye Hanem');
      assert.equal(inputBrief.offering, brief.offering);
      return { document: generatedDoc, provenance: generatedProvenance };
    });

    const snapshotBefore = {
      projects: db.prepare('SELECT * FROM projects ORDER BY id').all(),
      strategies: db.prepare('SELECT * FROM project_brand_strategies ORDER BY project_id').all(),
      ideas: db.prepare('SELECT * FROM project_strategy_ideas ORDER BY id').all(),
      briefs: db.prepare('SELECT * FROM project_brand_briefs ORDER BY project_id').all(),
    };

    const res = await api.POST(...postReq('p', { brandName: 'Atölye Hanem', brief }));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.deepEqual(data.document, generatedDoc);
    assert.deepEqual(data.provenance, generatedProvenance);
    assert.equal(typeof data.provenanceReceipt, 'string');
    assert.ok(data.provenanceReceipt.length > 0);
    assert.equal(calls, 1);

    const snapshotAfter = {
      projects: db.prepare('SELECT * FROM projects ORDER BY id').all(),
      strategies: db.prepare('SELECT * FROM project_brand_strategies ORDER BY project_id').all(),
      ideas: db.prepare('SELECT * FROM project_strategy_ideas ORDER BY id').all(),
      briefs: db.prepare('SELECT * FROM project_brand_briefs ORDER BY project_id').all(),
    };
    assert.deepEqual(snapshotAfter, snapshotBefore);

    const receiptRow = db
      .prepare('SELECT project_id, provenance_json FROM project_brand_document_receipts WHERE id = ?')
      .get(data.provenanceReceipt);
    assert.equal(receiptRow.project_id, 'p');
    assert.deepEqual(JSON.parse(receiptRow.provenance_json), generatedProvenance);
  } finally {
    db.close();
  }
});

test('POST returns 404 for missing project and 400 for invalid input without calling generator', async () => {
  const db = fixture();
  let calls = 0;
  try {
    const api = setup(db, async () => {
      calls++;
      return { document: generatedDoc, provenance: generatedProvenance };
    });

    const missing = await api.POST(...postReq('nonexistent', { brandName: 'Marka', brief }));
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).success, false);

    const emptyBrand = await api.POST(...postReq('p', { brandName: '  ', brief }));
    assert.equal(emptyBrand.status, 400);

    const badType = await api.POST(...postReq('p', { brandName: 'Marka', brief: { ...brief, audience: 42 } }));
    assert.equal(badType.status, 400);

    const oversized = await api.POST(...postReq('p', { brandName: 'Marka', brief: { ...brief, offering: 'a'.repeat(2001) } }));
    assert.equal(oversized.status, 400);

    const incomplete = await api.POST(...postReq('p', { brandName: 'Marka', brief: { ...brief, transformation: '' } }));
    assert.equal(incomplete.status, 400);

    const invalidJson = await api.POST(...postReq('p', '{invalid'));
    assert.equal(invalidJson.status, 400);

    assert.equal(calls, 0);
  } finally {
    db.close();
  }
});

test('POST returns 409 while strategy generation is active and 502 on model error', async () => {
  const db = fixture();
  let calls = 0;
  try {
    const api = setup(db, async () => {
      calls++;
      throw new Error('Model sağlayıcı hatası');
    });

    db.prepare("UPDATE project_brand_strategies SET generation_status = 'generating' WHERE project_id = 'p'").run();
    const busyRes = await api.POST(...postReq('p', { brandName: 'Atölye Hanem', brief }));
    assert.equal(busyRes.status, 409);
    assert.equal((await busyRes.json()).success, false);
    assert.equal(calls, 0);

    db.prepare("UPDATE project_brand_strategies SET generation_status = 'idle' WHERE project_id = 'p'").run();
    const errRes = await api.POST(...postReq('p', { brandName: 'Atölye Hanem', brief }));
    assert.equal(errRes.status, 502);
    const errJson = await errRes.json();
    assert.equal(errJson.success, false);
    assert.match(errJson.error, /Model sağlayıcı hatası/);
    assert.equal(calls, 1);
  } finally {
    db.close();
  }
});

test('POST returns 404 when project is deleted while AI document generation is in flight', async () => {
  const db = fixture();
  try {
    const api = setup(db, async () => {
      db.prepare("DELETE FROM projects WHERE id = 'other'").run();
      return { document: generatedDoc, provenance: generatedProvenance };
    });

    const res = await api.POST(...postReq('other', { brandName: 'Diğer Marka', brief }));
    assert.equal(res.status, 404);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.error, /Proje bulunamadı/);
  } finally {
    db.close();
  }
});
