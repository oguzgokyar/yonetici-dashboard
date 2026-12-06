import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { loader } from './growth-test-loader.mjs';

const brief = {
  offering: 'Düşük maliyetli Maker etkinlikleri',
  audience: '7-14 yaş çocuklar; karar verici ebeveynler ve öğretmenler',
  transformation: 'Pasif tüketimden üretime geçiş',
  differentiation: 'Mekanizmayı yaparken nedenini anlama',
  valuesAndBoundaries: 'Yetişkin gözetimi ve mahremiyet',
  vision: 'Gelecekte robotik ve çocuk girişimciliği',
};

const documentFixture = {
  valueProposition: 'Kime: 7-14 yaş çocuklar ve ebeveynler. Ne: Maker deneyimleri. Fayda: üretme özgüveni.',
  nicheAndPositioning: 'Maker ve STEM odağı; yalnızca dekoratif el işi değil.',
  brandDna: '1. Erişilebilir üretim. 2. Toplumsal fayda. 3. Yaparak öğrenme.',
  contentPillars: '1. Maker & STEM. 2. Dijital üretim. 3. Girişimcilik. 4. Değer odaklı icatlar.',
  slogans: 'Ana: Dünyayı inşa et. Ebeveyn: Birlikte üretin. Vizyon: Fikrin prototipe dönüşsün.',
};

test('single completeText call delivers all three real specialist instructions and server provenance', async () => {
  const calls = [];
  const specialistsMod = loader()('src/lib/server/brand-document-specialists.ts');
  const expectedSpecialists = specialistsMod.loadBrandSpecialists();

  const gen = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async (system, prompt, options) => {
        calls.push({ system, prompt, options });
        return { content: JSON.stringify(documentFixture), model: 'configured-test-model' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  const result = await gen.generateBrandDocument('Atölye Hanem', brief);

  assert.equal(calls.length, 1);
  const call = calls[0];

  // All 3 real specialist bodies reach the prompt
  assert.match(call.system, /Strategy is a choice about what NOT to do/);
  assert.match(call.system, /Messaging Architecture/);
  assert.match(call.system, /Stage 1: Brand Learning & Baseline Audit/);

  // Domain & safety directives
  assert.match(call.system, /Gelecek Vizyonu/);
  assert.match(call.system, /Kime/);
  assert.match(call.system, /dört/);
  assert.match(call.system, /hesap keşfetme/i);

  // User prompt has only given brandName + brief
  const parsedUserPrompt = JSON.parse(call.prompt);
  assert.equal(parsedUserPrompt.brandName, 'Atölye Hanem');
  assert.equal(parsedUserPrompt.brief.offering, brief.offering);
  assert.equal(Object.keys(parsedUserPrompt).length, 2);

  // Configured model only; no silent model override
  assert.equal(call.options?.model, undefined);
  assert.equal(call.options?.maxTokens, 6500);

  // Document and provenance
  assert.deepEqual(result.document, documentFixture);
  assert.equal(result.provenance.engineMode, 'specialist_prompt');
  assert.equal(result.provenance.model, 'configured-test-model');
  assert.ok(!Number.isNaN(Date.parse(result.provenance.generatedAt)));
  assert.equal(result.provenance.specialists.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(result.provenance.specialists[i].slug, expectedSpecialists[i].slug);
    assert.equal(result.provenance.specialists[i].name, expectedSpecialists[i].name);
    assert.equal(result.provenance.specialists[i].source, expectedSpecialists[i].source);
    assert.equal(
      result.provenance.specialists[i].fingerprint,
      createHash('sha256').update(expectedSpecialists[i].instructions).digest('hex'),
    );
  }
});

test('model error propagates without retry or fallback', async () => {
  let calls = 0;
  const gen = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        calls++;
        throw new Error('Model zaman aşımı');
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  await assert.rejects(() => gen.generateBrandDocument('Atölye Hanem', brief), /Model zaman aşımı/);
  assert.equal(calls, 1);
});

test('incomplete sections or malformed json throws without second call', async () => {
  let calls = 0;
  const gen = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        calls++;
        return { content: JSON.stringify({ ...documentFixture, slogans: '   ' }), model: 'm' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  await assert.rejects(() => gen.generateBrandDocument('Atölye Hanem', brief), /eksik/i);
  assert.equal(calls, 1);

  let jsonCalls = 0;
  const genBadJson = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        jsonCalls++;
        return { content: '{broken', model: 'm' };
      },
      parseJsonResponse: () => {
        throw new Error('AI geçerli JSON üretmedi.');
      },
    },
  })('src/lib/server/strategy-brand-generator.ts');

  await assert.rejects(() => genBadJson.generateBrandDocument('Atölye Hanem', brief), /JSON/);
  assert.equal(jsonCalls, 1);
});

test('missing specialist guidance fails closed before model call', async () => {
  let calls = 0;
  const gen = loader({
    '@/lib/server/brand-document-specialists': {
      loadBrandSpecialists: () => {
        throw new Error('Gerekli uzman yönergesi yüklenemedi');
      },
    },
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        calls++;
        return { content: JSON.stringify(documentFixture), model: 'm' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  await assert.rejects(() => gen.generateBrandDocument('Atölye Hanem', brief), /uzman yönergesi/);
  assert.equal(calls, 0);
});

test('validation errors reject before model call', async () => {
  let calls = 0;
  const gen = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        calls++;
        return { content: JSON.stringify(documentFixture), model: 'm' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  await assert.rejects(() => gen.generateBrandDocument('   ', brief), /Marka adı/);
  await assert.rejects(
    () => gen.generateBrandDocument('Atölye Hanem', { ...brief, transformation: '' }),
    /zorunludur/,
  );
  assert.equal(calls, 0);
});
