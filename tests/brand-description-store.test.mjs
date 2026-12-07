import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './strategy-brand-fixture.mjs';
import { loader } from './growth-test-loader.mjs';

const storeMod = () => loader()('src/lib/server/brand-description-store.ts');

const sampleProvenance = {
  engineMode: 'specialist_prompt',
  model: 'gemini-test',
  generatedAt: '2026-12-07T08:00:00.000Z',
  specialists: [
    {
      slug: 'business-strategist',
      name: 'Business Strategist',
      source: 'specialized/business-strategist.md',
      fingerprint: 'fp1',
    },
  ],
};

const sampleContext = {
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
  concept: {
    source: 'brand_concept',
    summary: 'Üreten nesil',
    personality: 'Keşifçi',
  },
  userDirection: '',
  userDirectionSource: 'none',
  socialChannels: ['Instagram'],
  competitors: ['@elle_girilen'],
};

const sampleResult = {
  description: '1. Marka Değer Vaadi\nKarton mekanizmalarla üretim deneyimi.',
  provenance: sampleProvenance,
  sources: [
    {
      url: 'https://atolye.example/',
      title: 'Ana Sayfa',
      fetchedAt: '2026-12-07T08:00:00.000Z',
    },
  ],
  warnings: [],
};

test('freeform save persists without approval and cannot overwrite a newer revision', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);
    s.migrateBrandDescriptions(db);

    const metadata = {
      brandName: 'Atölye Hanem',
      socialChannels: ['Instagram'],
      competitors: ['@elle_girilen'],
    };
    const before = db.prepare("SELECT brand_json FROM projects WHERE id='p'").get().brand_json;
    const saved = s.saveDescription(
      db,
      'p',
      { description: 'Kullanıcının tek serbest metni', expectedRevision: 0 },
      metadata,
    );
    assert.equal(saved.revision, 1);
    assert.equal(saved.source, 'manual');
    assert.equal(saved.provenance, null);

    assert.throws(
      () => s.saveDescription(db, 'p', { description: 'Eski sekme', expectedRevision: 0 }, metadata),
      /409/,
    );
    assert.equal(s.readDescription(db, 'p').description, 'Kullanıcının tek serbest metni');
    assert.equal(
      db.prepare("SELECT brand_description FROM project_brand_strategies WHERE project_id='p'").get()
        .brand_description,
      'Kullanıcının tek serbest metni',
    );
    assert.equal(db.prepare("SELECT brand_json FROM projects WHERE id='p'").get().brand_json, before);
    assert.equal(db.prepare("SELECT count(*) n FROM project_strategy_ideas WHERE id='keep'").get().n, 1);
  } finally {
    db.close();
  }
});

test('readDescription returns null when table is absent and throws on corrupt JSON', () => {
  const db = fixture();
  try {
    const s = storeMod();
    assert.equal(s.readDescription(db, 'p'), null);

    s.migrateBrandDescriptions(db);
    db.prepare(
      `INSERT INTO project_brand_descriptions(project_id, description, revision, provenance_json, created_at, updated_at)
       VALUES ('p', 'metin', 1, '{bad-json', '2026-12-07T00:00:00Z', '2026-12-07T00:00:00Z')`,
    ).run();
    assert.throws(() => s.readDescription(db, 'p'), /JSON|bozuk|geçersiz/i);
  } finally {
    db.close();
  }
});

test('ensure deduplicates identical runs, respects existing legacy/user text, and auto-saves only when empty', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    // Clear legacy strategy description on 'other' so it is truly empty
    const first = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0 },
      { ...sampleContext, brandName: 'Diğer' },
    );
    assert.equal(first.created, true);
    assert.ok(first.run?.id);

    // Duplicate ensure returns the exact same active run ID
    const second = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0 },
      { ...sampleContext, brandName: 'Diğer' },
    );
    assert.equal(second.created, false);
    assert.equal(second.run.id, first.run.id);

    // Existing legacy strategy text on 'p' prevents ensure from creating a run
    const blockedByLegacy = s.enqueueDescription(
      db,
      'p',
      { mode: 'ensure', expectedRevision: 0 },
      { ...sampleContext, userDirection: 'Eski açıklama', userDirectionSource: 'strategy_description' },
    );
    assert.equal(blockedByLegacy.created, false);
    assert.equal(blockedByLegacy.run, null);
    assert.equal(blockedByLegacy.reason, 'already_exists');

    // Claim and finish 'other' ensure -> auto-saves revision 1 + compat mirror
    const now = 1_700_000_000_000;
    const claimed = s.claimDescription(db, 'worker-1', now);
    assert.equal(claimed.id, first.run.id);
    const finished = s.finishDescription(db, claimed.id, 'worker-1', sampleResult, now + 1000);
    assert.equal(finished.ok, true);
    assert.equal(finished.applied, true);
    assert.equal(finished.revision, 1);

    const savedOther = s.readDescription(db, 'other');
    assert.equal(savedOther.description, sampleResult.description);
    assert.equal(savedOther.source, 'ai_generated');
    assert.deepEqual(savedOther.sources, sampleResult.sources);
    assert.equal(
      db.prepare("SELECT brand_description FROM project_brand_strategies WHERE project_id='other'").get()
        .brand_description,
      sampleResult.description,
    );
    // strategy_context_hash is NOT auto-marked fresh
    assert.equal(savedOther.strategyContextHash, '');

    // Empty saved draft row on 'p' also blocks ensure
    s.saveDescription(
      db,
      'p',
      { description: '', expectedRevision: 0 },
      { brandName: 'Atölye Hanem', socialChannels: [], competitors: [] },
    );
    const blockedByEmptyRow = s.enqueueDescription(
      db,
      'p',
      { mode: 'ensure', expectedRevision: 0 },
      sampleContext,
    );
    assert.equal(blockedByEmptyRow.created, false);
    assert.equal(blockedByEmptyRow.reason, 'already_exists');
  } finally {
    db.close();
  }
});

test('two owners claim atomically; heartbeat enforces owner and lease; expired run fails without auto-retry', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    const enq = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0 },
      { ...sampleContext, brandName: 'Diğer' },
    );
    const t0 = 1_700_000_000_000;
    const c1 = s.claimDescription(db, 'owner-A', t0);
    const c2 = s.claimDescription(db, 'owner-B', t0 + 10);
    assert.equal(c1.id, enq.run.id);
    assert.equal(c2, null);

    // Heartbeat succeeds only for owner-A before expiry
    assert.equal(s.heartbeatDescription(db, c1.id, 'owner-B', t0 + 5000), false);
    assert.equal(s.heartbeatDescription(db, c1.id, 'owner-A', t0 + 5000), true);

    // After lease expires (240s after last heartbeat), next claim marks it failed and does NOT retry
    const expiredAt = t0 + 5000 + 240_000;
    assert.equal(s.claimDescription(db, 'owner-B', expiredAt), null);

    const failedRow = s.getDescriptionRun(db, 'other', c1.id);
    assert.equal(failedRow.status, 'failed');
    assert.match(failedRow.error, /kesildi|yeniden/i);

    // Late finish by expired owner-A is rejected and does not write description
    const late = s.finishDescription(db, c1.id, 'owner-A', sampleResult, expiredAt + 100);
    assert.equal(late.ok, false);
    assert.equal(late.applied, false);
    assert.equal(s.readDescription(db, 'other'), null);
  } finally {
    db.close();
  }
});

test('manual save during running ensure cancels job and prevents late result leak', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    const enq = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0 },
      { ...sampleContext, brandName: 'Diğer' },
    );
    const t0 = 1_700_000_000_000;
    const claimed = s.claimDescription(db, 'worker-1', t0);

    // User manually saves while generation is running
    const saved = s.saveDescription(
      db,
      'other',
      { description: 'Kullanıcının kendi metni', expectedRevision: 0 },
      { brandName: 'Diğer', socialChannels: ['Instagram'], competitors: [] },
    );
    assert.equal(saved.revision, 1);

    // Worker tries to finish after manual save
    const finishRes = s.finishDescription(db, claimed.id, 'worker-1', sampleResult, t0 + 1000);
    assert.equal(finishRes.ok, false);
    assert.equal(finishRes.applied, false);
    assert.equal(finishRes.status, 'cancelled');

    // User text remains untouched
    assert.equal(s.readDescription(db, 'other').description, 'Kullanıcının kendi metni');
    assert.equal(s.getDescriptionRun(db, 'other', enq.run.id).status, 'cancelled');
  } finally {
    db.close();
  }
});

test('refresh does not auto-overwrite description; applies only on explicit save with generationRunId; cross-project 404', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    const meta = {
      brandName: 'Atölye Hanem',
      socialChannels: ['Instagram'],
      competitors: ['@elle_girilen'],
    };
    const initial = s.saveDescription(
      db,
      'p',
      { description: 'Mevcut metin', expectedRevision: 0 },
      meta,
    );
    assert.equal(initial.revision, 1);

    const enq = s.enqueueDescription(
      db,
      'p',
      { mode: 'refresh', expectedRevision: 1 },
      { ...sampleContext, userDirection: 'Mevcut metin' },
    );
    assert.equal(enq.created, true);

    const t0 = 1_700_000_000_000;
    const claimed = s.claimDescription(db, 'worker-1', t0);
    const finishRes = s.finishDescription(db, claimed.id, 'worker-1', sampleResult, t0 + 1000);
    assert.equal(finishRes.ok, true);
    assert.equal(finishRes.applied, false);

    // Existing description is still untouched until explicit save
    assert.equal(s.readDescription(db, 'p').description, 'Mevcut metin');
    assert.equal(s.readDescription(db, 'p').revision, 1);

    // Cross-project artifact is rejected with 404
    assert.throws(
      () =>
        s.saveDescription(
          db,
          'other',
          { description: sampleResult.description, expectedRevision: 0, generationRunId: claimed.id },
          { brandName: 'Diğer', socialChannels: [], competitors: [] },
        ),
      /404/,
    );

    // Saving exact generated text marks ai_generated with server provenance
    const appliedExact = s.saveDescription(
      db,
      'p',
      { description: sampleResult.description, expectedRevision: 1, generationRunId: claimed.id },
      meta,
    );
    assert.equal(appliedExact.revision, 2);
    assert.equal(appliedExact.source, 'ai_generated');
    assert.deepEqual(appliedExact.provenance, sampleProvenance);

    // Subsequent manual edit preserves provenance and flips source to ai_edited
    const edited = s.saveDescription(
      db,
      'p',
      { description: `${sampleResult.description}\nEk not`, expectedRevision: 2 },
      meta,
    );
    assert.equal(edited.revision, 3);
    assert.equal(edited.source, 'ai_edited');
    assert.deepEqual(edited.provenance, sampleProvenance);
  } finally {
    db.close();
  }
});

test('failed ensure is not auto-retried on same input; explicit retry:true enqueues after failure', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    const ctx = { ...sampleContext, brandName: 'Diğer' };
    const r1 = s.enqueueDescription(db, 'other', { mode: 'ensure', expectedRevision: 0 }, ctx);
    const t0 = 1_700_000_000_000;
    s.claimDescription(db, 'w1', t0);
    assert.equal(s.failDescription(db, r1.run.id, 'w1', 'Model 502 hatası', t0 + 500), true);

    // Same input without retry:true does NOT enqueue a new job
    const deduped = s.enqueueDescription(db, 'other', { mode: 'ensure', expectedRevision: 0 }, ctx);
    assert.equal(deduped.created, false);
    assert.equal(deduped.reason, 'failed_dedupe');
    assert.equal(deduped.run.id, r1.run.id);

    // Explicit retry:true enqueues a fresh job
    const retried = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0, retry: true },
      ctx,
    );
    assert.equal(retried.created, true);
    assert.notEqual(retried.run.id, r1.run.id);
    assert.equal(retried.run.status, 'queued');
  } finally {
    db.close();
  }
});

test('active full strategy blocks description save and enqueue with 409; input_json excludes secrets', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    db.prepare("UPDATE project_brand_strategies SET generation_status='generating' WHERE project_id='p'").run();
    assert.throws(
      () =>
        s.saveDescription(
          db,
          'p',
          { description: 'Yeni', expectedRevision: 0 },
          { brandName: 'Atölye Hanem', socialChannels: [], competitors: [] },
        ),
      /409/,
    );
    assert.throws(
      () => s.enqueueDescription(db, 'p', { mode: 'refresh', expectedRevision: 0 }, sampleContext),
      /409/,
    );

    // Check input_json excludes extra secret properties if accidentally passed
    const enq = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0 },
      { ...sampleContext, brandName: 'Diğer', apiKey: 'sk-secret', encrypted_api_key: 'enc' },
    );
    assert.equal(enq.run.inputJson.includes('sk-secret'), false);
    assert.equal(enq.run.inputJson.includes('encrypted_api_key'), false);
  } finally {
    db.close();
  }
});

test('explicit retry after failed ensure is allowed with NEW input hash after profile update, blocks duplicate active and bad revision', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    const brokenCtx = {
      ...sampleContext,
      brandName: 'Diğer',
      profile: { ...sampleContext.profile, website: 'https://broken.invalid' },
    };
    const r1 = s.enqueueDescription(db, 'other', { mode: 'ensure', expectedRevision: 0 }, brokenCtx);
    const t0 = 1_700_000_000_000;
    s.claimDescription(db, 'w1', t0);
    assert.equal(s.failDescription(db, r1.run.id, 'w1', 'Site okunamadı', t0 + 100), true);

    // Same input without retry stays failed_dedupe
    const autoSame = s.enqueueDescription(db, 'other', { mode: 'ensure', expectedRevision: 0 }, brokenCtx);
    assert.equal(autoSame.created, false);
    assert.equal(autoSame.reason, 'failed_dedupe');

    // User fixes website in profile -> NEW inputHash -> explicit retry:true succeeds once
    const fixedCtx = {
      ...sampleContext,
      brandName: 'Diğer',
      profile: { ...sampleContext.profile, website: 'https://fixed.example' },
    };
    assert.throws(
      () => s.enqueueDescription(db, 'other', { mode: 'ensure', expectedRevision: 1, retry: true }, fixedCtx),
      /409/,
    );
    const retried = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0, retry: true },
      fixedCtx,
    );
    assert.equal(retried.created, true);
    assert.equal(retried.reason, 'enqueued');
    assert.notEqual(retried.run.id, r1.run.id);
    assert.notEqual(retried.run.inputHash, r1.run.inputHash);

    // Duplicate retry while active returns the same active run, no duplicate active row
    const dupRetry = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0, retry: true },
      fixedCtx,
    );
    assert.equal(dupRetry.created, false);
    assert.equal(dupRetry.reason, 'active');
    assert.equal(dupRetry.run.id, retried.run.id);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM project_brand_description_runs WHERE project_id='other' AND status IN ('queued','running')").get().c,
      1,
    );
  } finally {
    db.close();
  }
});

test('enqueueDescription expires stale running lease before active checks and finishDescription never wipes absent-strategy channel defaults', () => {
  const db = fixture();
  try {
    const s = storeMod();
    s.migrateBrandDescriptions(db);

    const brokenCtx = {
      ...sampleContext,
      brandName: 'Diğer',
      socialChannels: [],
      profile: { ...sampleContext.profile, website: 'https://broken.invalid' },
    };
    const r1 = s.enqueueDescription(db, 'other', { mode: 'ensure', expectedRevision: 0 }, brokenCtx);
    const t0 = 1_700_000_000_000;
    s.claimDescription(db, 'dead-worker', t0);

    // Well after lease expiry (240s), enqueueDescription with new input & retry:true expires stale run instead of false 409
    const afterExpiry = t0 + 300_000;
    const fixedCtx = {
      ...sampleContext,
      brandName: 'Diğer',
      socialChannels: [],
      profile: { ...sampleContext.profile, website: 'https://fixed.example' },
    };
    const r2 = s.enqueueDescription(
      db,
      'other',
      { mode: 'ensure', expectedRevision: 0, retry: true },
      fixedCtx,
      afterExpiry,
    );
    assert.equal(r2.created, true);
    assert.equal(s.getDescriptionRun(db, 'other', r1.run.id).status, 'failed');

    // Finish r2 on 'other' (which had NO strategy row) -> compat mirror defaults to 3 social channels
    const claimed = s.claimDescription(db, 'live-worker', afterExpiry + 10);
    assert.equal(claimed.id, r2.run.id);
    const fin = s.finishDescription(db, claimed.id, 'live-worker', sampleResult, afterExpiry + 100);
    assert.equal(fin.ok, true);
    assert.equal(fin.applied, true);
    const stratRow = db.prepare("SELECT social_channels_json FROM project_brand_strategies WHERE project_id='other'").get();
    assert.deepEqual(JSON.parse(stratRow.social_channels_json), ['Instagram', 'TikTok', 'YouTube']);
  } finally {
    db.close();
  }
});
