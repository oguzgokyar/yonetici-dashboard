import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

const brief = {
  offering: 'Düşük maliyetli Maker etkinlikleri',
  audience: 'Çocuklar ve ebeveynler',
  transformation: 'Tüketimden üretime geçiş',
  differentiation: 'Mekanizmayı yaparken öğrenme',
  valuesAndBoundaries: 'Yetişkin gözetimi',
  vision: 'Gelecekte robotik',
};

const document = {
  valueProposition: 'Kime: çocuklar. Ne: Maker. Fayda: özgüven.',
  nicheAndPositioning: 'Maker ve STEM.',
  brandDna: 'Yaparak öğrenme.',
  contentPillars: 'Maker; dijital; girişim; değer.',
  slogans: 'Ana: Dünyayı inşa et.',
};

test('migration is repeatable and stale revisions cannot overwrite a saved draft', () => {
  const db = fixture();
  try {
    const s = loader()('src/lib/server/strategy-brand-store.ts');
    const m = loader()('src/lib/strategy-brand-brief.ts');
    s.migrateBrandBriefs(db);
    s.migrateBrandBriefs(db);
    assert.equal(s.readBrief(db, 'p'), null);

    const state = m.normalizeState({ brief: { offering: 'Yeni' } });
    assert.equal(s.writeBrief(db, 'p', state, 0).revision, 1);
    assert.throws(() => s.writeBrief(db, 'p', m.normalizeState(), 0), /409/);
    assert.equal(s.readBrief(db, 'p').state.brief.offering, 'Yeni');
    assert.equal(s.readBrief(db, 'other'), null);
    assert.equal(db.prepare("SELECT title FROM project_strategy_ideas WHERE id='keep'").get().title, 'Korunacak fikir');
    assert.equal(db.prepare("SELECT brand_description FROM project_brand_strategies WHERE project_id='p'").get().brand_description, 'Eski açıklama');
  } finally {
    db.close();
  }
});

test('missing project write throws 404 and invalid revision throws 400', () => {
  const db = fixture();
  try {
    const s = loader()('src/lib/server/strategy-brand-store.ts');
    const m = loader()('src/lib/strategy-brand-brief.ts');
    s.migrateBrandBriefs(db);
    assert.throws(() => s.writeBrief(db, 'missing', m.normalizeState(), 0), /404/);
    assert.throws(() => s.writeBrief(db, 'p', m.normalizeState(), -1), /400/);
    assert.throws(() => s.writeBrief(db, 'p', m.normalizeState(), 1.5), /400/);
  } finally {
    db.close();
  }
});

test('draft write after approval preserves approved snapshot and enters needs_review', () => {
  const db = fixture();
  try {
    const s = loader()('src/lib/server/strategy-brand-store.ts');
    const m = loader()('src/lib/strategy-brand-brief.ts');
    s.migrateBrandBriefs(db);

    const approved = m.approveState('Atölye Hanem', m.normalizeState({ brief, document }));
    const saved1 = s.writeBrief(db, 'p', approved, 0);
    assert.equal(saved1.revision, 1);
    assert.equal(m.documentStatus('Atölye Hanem', saved1.state), 'approved');

    const edited = m.normalizeState({
      brief,
      document: { ...document, slogans: 'Güncel taslak slogan' },
      approvedDocument: saved1.state.approvedDocument,
      approvedSourceKey: saved1.state.approvedSourceKey,
    });
    const saved2 = s.writeBrief(db, 'p', edited, 1);
    assert.equal(saved2.revision, 2);
    assert.equal(m.documentStatus('Atölye Hanem', saved2.state), 'needs_review');
    assert.deepEqual(saved2.state.approvedDocument, document);
  } finally {
    db.close();
  }
});

test('strategyContextHash reacts to brand, brief, document, channels and competitors only', () => {
  const s = loader()('src/lib/server/strategy-brand-store.ts');
  const m = loader()('src/lib/strategy-brand-brief.ts');

  const state = m.approveState('Atölye Hanem', m.normalizeState({ brief, document }));
  const baseHash = s.strategyContextHash('Atölye Hanem', state, ['Instagram', 'TikTok'], ['@rakip1']);
  const trimState = m.approveState('Atölye Hanem', m.normalizeState({
    brief: { ...brief, offering: `  ${brief.offering}  ` },
    document,
  }));
  assert.equal(baseHash, s.strategyContextHash(' Atölye Hanem ', trimState, ['Instagram', 'TikTok'], ['@rakip1']));
  assert.notEqual(baseHash, s.strategyContextHash('Başka', state, ['Instagram', 'TikTok'], ['@rakip1']));
  assert.notEqual(baseHash, s.strategyContextHash('Atölye Hanem', state, ['Instagram'], ['@rakip1']));
  assert.notEqual(baseHash, s.strategyContextHash('Atölye Hanem', state, ['Instagram', 'TikTok'], ['@rakip2']));
});

test('server receipts attach provenance, track edits, and block cross-project forging', () => {
  const db = fixture();
  try {
    const s = loader()('src/lib/server/strategy-brand-store.ts');
    s.migrateBrandBriefs(db);

    const provenance = {
      engineMode: 'specialist_prompt',
      model: 'gemini-test',
      generatedAt: '2026-12-06T22:15:00.000Z',
      specialists: [
        { slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'fp1' },
      ],
    };

    const receipt = s.saveDocumentReceipt(db, 'p', document, provenance);
    assert.ok(receipt.receiptId);

    const resolvedUnedited = s.resolveServerStateWithProvenance(db, 'p', {
      brief,
      document,
      previous: null,
      provenanceReceipt: receipt.receiptId,
    });
    assert.equal(resolvedUnedited.documentSource, 'ai_generated');
    assert.deepEqual(resolvedUnedited.provenance, provenance);

    const saved = s.writeBrief(db, 'p', resolvedUnedited, 0);

    // Editing brief only keeps documentSource as ai_generated
    const briefEdited = s.resolveServerStateWithProvenance(db, 'p', {
      brief: { ...brief, vision: 'Güncellenen vizyon' },
      document,
      previous: saved,
    });
    assert.equal(briefEdited.documentSource, 'ai_generated');
    assert.deepEqual(briefEdited.provenance, provenance);

    // Editing document marks ai_edited while keeping provenance
    const docEdited = s.resolveServerStateWithProvenance(db, 'p', {
      brief,
      document: { ...document, slogans: 'Elle düzenlenmiş slogan' },
      previous: saved,
    });
    assert.equal(docEdited.documentSource, 'ai_edited');
    assert.deepEqual(docEdited.provenance, provenance);

    // Cross-project receipt fails with 400
    assert.throws(() => s.resolveServerStateWithProvenance(db, 'other', {
      brief,
      document,
      previous: null,
      provenanceReceipt: receipt.receiptId,
    }), /400/);

    // Manual write without receipt has null provenance
    const manual = s.resolveServerStateWithProvenance(db, 'other', {
      brief,
      document,
      previous: null,
    });
    assert.equal(manual.documentSource, 'manual');
    assert.equal(manual.provenance, null);
  } finally {
    db.close();
  }
});

test('readBrief returns null gracefully when project_brand_briefs table is absent', () => {
  const db = fixture();
  try {
    const s = loader()('src/lib/server/strategy-brand-store.ts');
    assert.equal(s.readBrief(db, 'p'), null);
  } finally {
    db.close();
  }
});
