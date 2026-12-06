import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';

const model = () => loader()('src/lib/strategy-brand-brief.ts');

const brief = {
  offering: 'Düşük maliyetli Maker etkinlikleri',
  audience: 'Çocuklar; karar verici ebeveynler ve öğretmenler',
  transformation: 'Pasif tüketimden üretime geçiş',
  differentiation: 'Mekanizmayı yaparken nedenini anlama',
  valuesAndBoundaries: 'Yetişkin gözetimi ve mahremiyet',
  vision: 'Gelecekte robotik ve çocuk girişimciliği',
};

const document = {
  valueProposition: 'Kime: çocuklar. Ne: Maker deneyimleri. Fayda: üretme özgüveni.',
  nicheAndPositioning: 'Maker ve STEM; yalnızca dekoratif el işi değil.',
  brandDna: 'Erişilebilir üretim; toplumsal fayda; yaparak öğrenme.',
  contentPillars: 'Maker; dijital üretim; girişimcilik; değer odaklı icatlar.',
  slogans: 'Ana: Dünyayı inşa et. Ebeveyn: Birlikte üretin. Vizyon: Fikrin prototipe dönüşsün.',
};

test('approval is explicit and editing revokes current approval', () => {
  const m = model();
  const draft = m.normalizeState({ brief, document });
  assert.equal(m.documentStatus('Atölye Hanem', draft), 'draft');
  assert.equal(draft.documentSource, 'manual');
  assert.equal(draft.provenance, null);

  const approved = m.approveState('Atölye Hanem', draft);
  assert.equal(m.documentStatus('Atölye Hanem', approved), 'approved');

  const edited = { ...approved, document: { ...document, slogans: 'Yeni slogan' } };
  assert.equal(m.documentStatus('Atölye Hanem', edited), 'needs_review');
  assert.deepEqual(edited.approvedDocument, document);
});

test('legacy prefill preserves text and does not fabricate approved sections', () => {
  const m = model();
  const state = m.prefillState(
    { description: 'Eski açıklama', audience: 'Ebeveynler', tone: 'Samimi' },
    'Eski strateji açıklaması',
  );
  assert.equal(state.brief.offering, 'Eski strateji açıklaması');
  assert.equal(state.brief.audience, 'Ebeveynler');
  assert.equal(state.brief.valuesAndBoundaries, 'İletişim tonu: Samimi');
  assert.equal(state.approvedDocument, null);
  assert.equal(state.provenance, null);
  assert.equal(state.documentSource, 'none');
  assert.ok(Object.values(state.document).every((value) => value === ''));
});

test('validation rejects wrong types, oversized fields, oversized combined context, and incomplete approval', () => {
  const m = model();
  assert.throws(() => m.normalizeState({ brief: { ...brief, audience: 12 } }), /string/);
  assert.throws(() => m.validateState({
    ...m.normalizeState({ brief, document }),
    brief: { ...brief, offering: 'a'.repeat(2001) },
  }), /2000/);
  assert.throws(() => m.validateState({
    ...m.normalizeState({ brief, document }),
    document: { ...document, valueProposition: 'b'.repeat(3001) },
  }), /3000/);

  const hugeBrief = {
    offering: 'x'.repeat(2000),
    audience: 'x'.repeat(2000),
    transformation: 'x'.repeat(2000),
    differentiation: 'x'.repeat(2000),
    valuesAndBoundaries: 'x'.repeat(2000),
    vision: 'x'.repeat(2000),
  };
  const hugeDoc = {
    valueProposition: 'y'.repeat(2500),
    nicheAndPositioning: 'y'.repeat(2500),
    brandDna: 'y'.repeat(2500),
    contentPillars: 'y'.repeat(2500),
    slogans: 'y'.repeat(2500),
  };
  assert.throws(() => m.validateState(m.normalizeState({ brief: hugeBrief, document: hugeDoc })), /20000/);
  assert.throws(() => m.approveState('Marka', m.normalizeState({ brief })), /Belge/);
  assert.throws(() => m.approveState('', m.normalizeState({ brief, document })), /Marka adı/);
  assert.throws(() => m.approveState('Marka', m.normalizeState({ brief: { ...brief, transformation: '' }, document })), /zorunludur/);
});

test('approved context retains sections and source keys change for brand or brief edits', () => {
  const m = model();
  const state = m.approveState('Atölye Hanem', m.normalizeState({ brief, document }));
  const text = m.formatBrandContext(state);
  assert.match(text, /Gelecek Vizyonu/);
  assert.match(text, /Temel İçerik Sütunları/);
  assert.ok(text.includes(document.contentPillars));
  assert.notEqual(m.sourceKey('Atölye Hanem', state), m.sourceKey('Diğer', state));
  assert.equal(m.documentStatus('Diğer', state), 'needs_review');
});

test('normalizeState preserves valid server provenance and rejects malformed provenance objects', () => {
  const m = model();
  const provenance = {
    engineMode: 'specialist_prompt',
    model: 'test-model',
    generatedAt: '2026-12-06T22:00:00.000Z',
    specialists: [
      { slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'abc' },
    ],
  };
  const aiState = m.normalizeState({
    brief,
    document,
    provenance,
    documentSource: 'ai_generated',
    generatedDocumentHash: 'hash-1',
  });
  assert.deepEqual(aiState.provenance, provenance);
  assert.equal(aiState.documentSource, 'ai_generated');
  assert.equal(aiState.generatedDocumentHash, 'hash-1');

  const invalidProv = m.normalizeState({
    brief,
    document,
    provenance: { engineMode: 'other', model: 'm' },
  });
  assert.equal(invalidProv.provenance, null);
  assert.equal(invalidProv.documentSource, 'manual');
});
