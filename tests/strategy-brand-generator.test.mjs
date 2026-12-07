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

const makerContext = {
  brandName: 'Atölye Hanem',
  profile: {
    source: 'project_profile',
    website: 'https://atolye.example',
    industry: 'Maker eğitimi',
    description: 'Düşük maliyetli düzenekler',
    audience: '7–14 yaş, ebeveynler ve öğretmenler',
    tone: 'Merak uyandıran',
    defaultCta: '',
  },
  concept: {
    source: 'brand_concept',
    summary: 'Yaparak öğrenme',
    personality: '',
  },
  userDirection: 'Gelecek vizyonu: robotik, yapay zeka ve çocuk girişimciliği; bugünkü hizmet olarak anlatma.',
  userDirectionSource: 'brand_description',
  socialChannels: ['Instagram'],
  competitors: ['@elle_girilen'],
};

const makerSite = {
  pages: [
    {
      url: 'https://atolye.example/hakkimizda',
      title: 'Hakkımızda',
      text: 'Atık karton ve basit malzemelerle çalışan mekanizmalar yapıyoruz. Aileler ve öğretmenler için uygulamalı STEM etkinlikleri paylaşıyoruz.',
      fetchedAt: '2026-12-07T00:00:00Z',
    },
  ],
  warnings: ['Bazı alt sayfalar okunamadı'],
};

test('site-first generateBrandDescription synthesizes one text with all 3 real specialists and server sources', async () => {
  const calls = [];
  const specialistsMod = loader()('src/lib/server/brand-document-specialists.ts');
  const expectedSpecialists = specialistsMod.loadBrandSpecialists();

  const gen = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async (system, prompt, options) => {
        calls.push({ system, prompt, options });
        return {
          content: JSON.stringify({
            description: '1. Marka Değer Vaadi\nKime: 7–14 yaş çocuklar ve ebeveynler.',
            sources: [{ url: 'https://uydurma.example', title: 'Sahte', fetchedAt: '2026-01-01' }],
          }),
          model: 'configured-site-model',
        };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  const result = await gen.generateBrandDescription(makerContext, makerSite);

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.match(call.system, /Strategy is a choice about what NOT to do/);
  assert.match(call.system, /Messaging Architecture/);
  assert.match(call.system, /Stage 1: Brand Learning & Baseline Audit/);
  assert.match(call.system, /verilen marka\/proje bilgileri ve web sitesi kaynaklarından Türkçe/i);
  assert.match(call.system, /Yalnız geçerli JSON/);

  const userPayload = JSON.parse(call.prompt);
  assert.equal(userPayload.context.brandName, 'Atölye Hanem');
  assert.equal(userPayload.context.userDirection, makerContext.userDirection);
  assert.deepEqual(userPayload.context.competitors, ['@elle_girilen']);
  assert.equal(userPayload.site.length, 1);
  assert.equal(userPayload.site[0].url, 'https://atolye.example/hakkimizda');

  assert.equal(call.options?.model, undefined);
  assert.equal(call.options?.temperature, 0.5);
  assert.equal(call.options?.maxTokens, 6500);

  assert.equal(result.description, '1. Marka Değer Vaadi\nKime: 7–14 yaş çocuklar ve ebeveynler.');
  assert.deepEqual(result.sources, [
    {
      url: 'https://atolye.example/hakkimizda',
      title: 'Hakkımızda',
      fetchedAt: '2026-12-07T00:00:00Z',
    },
  ]);
  assert.deepEqual(result.warnings, ['Bazı alt sayfalar okunamadı']);
  assert.equal(result.provenance.engineMode, 'specialist_prompt');
  assert.equal(result.provenance.model, 'configured-site-model');
  assert.equal(result.provenance.specialists.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(
      result.provenance.specialists[i].fingerprint,
      createHash('sha256').update(expectedSpecialists[i].instructions).digest('hex'),
    );
  }

  // Missing audience/transformation in sparse profile does not fail validation
  const sparseB2b = {
    brandName: 'Endüstriyel Pres A.Ş.',
    profile: {
      source: 'project_profile',
      website: 'https://pres.example',
      industry: 'CNC metal şekillendirme',
      description: '',
      audience: '',
      tone: '',
      defaultCta: '',
    },
    concept: { source: 'brand_concept', summary: '', personality: '' },
    userDirection: '',
    userDirectionSource: 'none',
    socialChannels: ['LinkedIn'],
    competitors: [],
  };
  const b2bRes = await gen.generateBrandDescription(sparseB2b, { pages: [], warnings: [] });
  assert.ok(b2bRes.description.length > 0);
  assert.equal(calls.length, 2);
});

test('site-first generateBrandDescription rejects insufficient context, missing specialists, oversized or malformed output', async () => {
  let calls = 0;
  const gen = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        calls++;
        return { content: JSON.stringify({ description: 'x'.repeat(20001) }), model: 'm' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');

  const emptyContext = {
    brandName: 'Boş Marka',
    profile: {
      source: 'project_profile',
      website: 'https://bos.example',
      industry: '',
      description: '',
      audience: '',
      tone: '',
      defaultCta: '',
    },
    concept: { source: 'brand_concept', summary: '', personality: '' },
    userDirection: '',
    userDirectionSource: 'none',
    socialChannels: [],
    competitors: [],
  };

  await assert.rejects(
    () => gen.generateBrandDescription(emptyContext, { pages: [], warnings: ['Timeout'] }),
    /insufficient_context/,
  );
  assert.equal(calls, 0);

  // Oversized response fails without second call
  await assert.rejects(() => gen.generateBrandDescription(makerContext, makerSite), /20000/);
  assert.equal(calls, 1);

  // Missing description field fails without second call
  const genEmptyDesc = loader({
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        calls++;
        return { content: JSON.stringify({ description: '   ' }), model: 'm' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');
  await assert.rejects(() => genEmptyDesc.generateBrandDescription(makerContext, makerSite), /açıklama/i);
  assert.equal(calls, 2);

  // Missing specialist fails before model call
  let noSpecCalls = 0;
  const genNoSpec = loader({
    '@/lib/server/brand-document-specialists': {
      loadBrandSpecialists: () => {
        throw new Error('Gerekli uzman yönergesi yüklenemedi');
      },
    },
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        noSpecCalls++;
        return { content: JSON.stringify({ description: 'ok' }), model: 'm' };
      },
      parseJsonResponse: (text) => JSON.parse(text),
    },
  })('src/lib/server/strategy-brand-generator.ts');
  await assert.rejects(() => genNoSpec.generateBrandDescription(makerContext, makerSite), /uzman yönergesi/);
  assert.equal(noSpecCalls, 0);
});
