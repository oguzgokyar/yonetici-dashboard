import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { loader } from './growth-test-loader.mjs';

const ctxMod = () => loader()('src/lib/server/brand-description-context.ts');

function createContextDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE projects (
      id TEXT PRIMARY KEY,
      name TEXT,
      brand_json TEXT,
      brand_concept_json TEXT
    );
    CREATE TABLE project_brand_strategies (
      project_id TEXT PRIMARY KEY,
      brand_name TEXT DEFAULT '',
      brand_description TEXT DEFAULT '',
      social_channels_json TEXT DEFAULT '[]',
      competitors_json TEXT DEFAULT '[]'
    );
    CREATE TABLE project_brand_briefs (
      project_id TEXT PRIMARY KEY,
      revision INTEGER NOT NULL DEFAULT 0,
      state_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE project_brand_descriptions (
      project_id TEXT PRIMARY KEY,
      description TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 0
    );
  `);
  return db;
}

test('builds unified context from project profile, concept, strategy, and manual competitors without mandatory brief errors', () => {
  const { buildBrandDescriptionContext } = ctxMod();
  const project = {
    id: 'p',
    name: 'Atölye Hanem',
    brand_json: JSON.stringify({
      website: 'https://atolye.example',
      industry: 'Maker eğitimi',
      description: 'Düşük maliyetli yaparak öğrenme',
      audience: '7–14 yaş; ebeveynler ve öğretmenler',
      tone: 'Merak uyandıran',
      defaultCta: 'Atölyeye katılın',
    }),
    brand_concept_json: JSON.stringify({
      summary: 'Üreten nesil',
      personality: 'Keşifçi rehber',
    }),
  };
  const strategy = {
    brand_name: 'Atölye Hanem',
    brand_description: 'Önceki yön',
    social_channels_json: '["Instagram"]',
    competitors_json: '["@elle_girilen"]',
  };

  const ctx = buildBrandDescriptionContext(project, strategy, null, null);
  assert.equal(ctx.brandName, 'Atölye Hanem');
  assert.equal(ctx.profile.source, 'project_profile');
  assert.equal(ctx.profile.website, 'https://atolye.example');
  assert.equal(ctx.profile.industry, 'Maker eğitimi');
  assert.equal(ctx.profile.audience, '7–14 yaş; ebeveynler ve öğretmenler');
  assert.equal(ctx.profile.tone, 'Merak uyandıran');
  assert.equal(ctx.profile.defaultCta, 'Atölyeye katılın');
  assert.equal(ctx.concept.source, 'brand_concept');
  assert.equal(ctx.concept.summary, 'Üreten nesil');
  assert.equal(ctx.concept.personality, 'Keşifçi rehber');
  assert.equal(ctx.userDirection, 'Önceki yön');
  assert.equal(ctx.userDirectionSource, 'strategy_description');
  assert.deepEqual(ctx.socialChannels, ['Instagram']);
  assert.deepEqual(ctx.competitors, ['@elle_girilen']);

  // Missing optional fields never throw brief validation errors; absent strategy defaults to 3 social channels
  const sparse = buildBrandDescriptionContext(
    { id: 's', name: 'Sade Marka', brand_json: '{}', brand_concept_json: '{}' },
    null,
    null,
    null,
  );
  assert.equal(sparse.brandName, 'Sade Marka');
  assert.equal(sparse.userDirection, '');
  assert.equal(sparse.userDirectionSource, 'none');
  assert.deepEqual(sparse.socialChannels, ['Instagram', 'TikTok', 'YouTube']);
  assert.deepEqual(sparse.competitors, []);

  // Explicit persisted empty or subset socialChannels on strategy row are preserved
  const explicitEmptyChannels = buildBrandDescriptionContext(
    { id: 's2', name: 'Seçili Marka', brand_json: '{}', brand_concept_json: '{}' },
    { brand_name: 'Seçili Marka', brand_description: '', social_channels_json: '[]', competitors_json: '[]' },
    null,
    null,
  );
  assert.deepEqual(explicitEmptyChannels.socialChannels, []);

  const explicitSingleChannel = buildBrandDescriptionContext(
    { id: 's3', name: 'Tek Kanal', brand_json: '{}', brand_concept_json: '{}' },
    { brand_name: 'Tek Kanal', brand_description: '', social_channels_json: '["YouTube"]', competitors_json: '[]' },
    null,
    null,
  );
  assert.deepEqual(explicitSingleChannel.socialChannels, ['YouTube']);
});

test('readBrandDescriptionContext prioritizes current description > legacy brief > strategy fallback, rejects corrupt JSON and missing project', () => {
  const { readBrandDescriptionContext } = ctxMod();
  const db = createContextDb();
  try {
    db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?)').run(
      'p1',
      'Atölye Hanem',
      JSON.stringify({ website: 'https://atolye.example', industry: 'Maker' }),
      JSON.stringify({ summary: 'Yaparak öğrenme' }),
    );
    db.prepare('INSERT INTO project_brand_strategies VALUES (?, ?, ?, ?, ?)').run(
      'p1',
      'Atölye Hanem',
      'Eski strateji açıklaması',
      '["Instagram"]',
      '["@elle_girilen"]',
    );
    db.prepare('INSERT INTO project_brand_briefs VALUES (?, 1, ?)').run(
      'p1',
      JSON.stringify({
        brief: { offering: 'Kartondan mekanizmalar' },
        document: { valueProposition: 'Çocuklar üretir' },
      }),
    );

    // Without new description row, legacy brief takes precedence over strategy fallback
    const legacyCtx = readBrandDescriptionContext(db, 'p1');
    assert.equal(legacyCtx.userDirectionSource, 'legacy_brief');
    assert.match(legacyCtx.userDirection, /Kartondan mekanizmalar/);
    assert.match(legacyCtx.userDirection, /Çocuklar üretir/);

    // With new description row, currentDescription takes precedence
    db.prepare('INSERT INTO project_brand_descriptions VALUES (?, ?, 1)').run(
      'p1',
      'Kullanıcının yeni tek metni',
    );
    const currentCtx = readBrandDescriptionContext(db, 'p1');
    assert.equal(currentCtx.userDirectionSource, 'brand_description');
    assert.equal(currentCtx.userDirection, 'Kullanıcının yeni tek metni');

    // Missing project -> 404
    assert.throws(() => readBrandDescriptionContext(db, 'unknown'), /404/);

    // Corrupt JSON -> explicit error
    db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?)').run(
      'bad',
      'Bozuk',
      '{not-json',
      '{}',
    );
    assert.throws(() => readBrandDescriptionContext(db, 'bad'), /JSON|bozuk/i);

    // Project without strategy row defaults to 3 social channels while keeping imported profile as seed
    db.prepare('INSERT INTO projects VALUES (?, ?, ?, ?)').run(
      'imported',
      'İthal Marka',
      JSON.stringify({ website: 'https://ithal.example', description: 'Kısa profil metni' }),
      JSON.stringify({ summary: 'Konsept' }),
    );
    const importedCtx = readBrandDescriptionContext(db, 'imported');
    assert.deepEqual(importedCtx.socialChannels, ['Instagram', 'TikTok', 'YouTube']);
    assert.equal(importedCtx.profile.description, 'Kısa profil metni');
    assert.equal(importedCtx.userDirection, '');
    assert.equal(importedCtx.userDirectionSource, 'none');
  } finally {
    db.close();
  }
});

test('caps site read text to 24000 chars and detects insufficient context', () => {
  const { buildBrandDescriptionContext, capSiteReadResult, hasSufficientBrandContext } = ctxMod();

  const capped = capSiteReadResult({
    pages: [
      { url: 'https://a.test/', title: 'A', text: 'a'.repeat(15000), fetchedAt: '2026-12-07T00:00:00Z' },
      { url: 'https://a.test/hakkimizda', title: 'B', text: 'b'.repeat(15000), fetchedAt: '2026-12-07T00:00:00Z' },
    ],
    warnings: [],
  });
  const total = capped.pages.reduce((sum, p) => sum + p.text.length, 0);
  assert.equal(total, 24000);
  assert.equal(capped.pages[0].text.length, 15000);
  assert.equal(capped.pages[1].text.length, 9000);

  const emptyCtx = buildBrandDescriptionContext(
    { id: 'e', name: 'Sadece İsim', brand_json: JSON.stringify({ website: 'https://ornek.test' }), brand_concept_json: '{}' },
    null,
    null,
    null,
  );
  assert.equal(hasSufficientBrandContext(emptyCtx, { pages: [], warnings: ['Site okunamadı'] }), false);
  assert.equal(
    hasSufficientBrandContext(emptyCtx, {
      pages: [{ url: 'https://ornek.test/', title: 'Ana', text: 'Gerçek site metni', fetchedAt: '2026-12-07T00:00:00Z' }],
      warnings: [],
    }),
    true,
  );
});
