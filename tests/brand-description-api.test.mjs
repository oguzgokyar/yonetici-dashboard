import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

function setup(db) {
  const descStore = loader()('src/lib/server/brand-description-store.ts');
  descStore.migrateBrandDescriptions(db);
  const briefStore = loader()('src/lib/server/strategy-brand-store.ts');
  briefStore.migrateBrandBriefs(db);

  let triggerCalls = 0;
  const api = loader({
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/brand-description-worker': {
      triggerBrandDescriptionWorker: () => {
        triggerCalls += 1;
      },
    },
    '@/lib/server/strategy-brand-generator': {
      generateBrandDescription: async () => {
        throw new Error('Route must not call generator synchronously');
      },
      generateBrandDocument: async () => {
        throw new Error('Old generator must not be called');
      },
    },
  })('src/app/api/projects/[projectId]/strategy/brand-document/route.ts');

  return { api, descStore, briefStore, getTriggerCalls: () => triggerCalls };
}

const ctx = (projectId) => ({ params: Promise.resolve({ projectId }) });
const postReq = (projectId, body) =>
  new Request(`http://localhost/api/projects/${projectId}/strategy/brand-document`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const getReq = (projectId, runId) =>
  new Request(
    `http://localhost/api/projects/${projectId}/strategy/brand-document${
      runId === undefined ? '' : `?runId=${encodeURIComponent(runId)}`
    }`,
    { method: 'GET' },
  );

test('POST ensure on empty project enqueues 202, deduplicates F5 duplicate with same runId, and triggers worker', async () => {
  const db = fixture();
  try {
    const { api, getTriggerCalls } = setup(db);

    const res1 = await api.POST(postReq('other', { mode: 'ensure', expectedRevision: 0 }), ctx('other'));
    assert.equal(res1.status, 202);
    const data1 = await res1.json();
    assert.equal(data1.success, true);
    assert.equal(data1.created, true);
    assert.equal(data1.reason, 'enqueued');
    assert.ok(data1.runId);
    assert.equal(data1.run.id, data1.runId);
    assert.equal(data1.run.status, 'queued');
    assert.equal(data1.workspace.activeRun.id, data1.runId);
    assert.equal(getTriggerCalls(), 1);

    // Duplicate F5 POST returns same active runId without creating a second run
    const res2 = await api.POST(postReq('other', { mode: 'ensure', expectedRevision: 0 }), ctx('other'));
    assert.equal(res2.status, 202);
    const data2 = await res2.json();
    assert.equal(data2.success, true);
    assert.equal(data2.created, false);
    assert.equal(data2.reason, 'active');
    assert.equal(data2.runId, data1.runId);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM project_brand_description_runs WHERE project_id = 'other'").get().c,
      1,
    );
  } finally {
    db.close();
  }
});

test('POST ensure returns 200 without enqueueing when legacy or saved description exists', async () => {
  const db = fixture();
  try {
    const { api, descStore, getTriggerCalls } = setup(db);

    // 'p' has legacy brand_description in project_brand_strategies
    const legacyRes = await api.POST(postReq('p', { mode: 'ensure', expectedRevision: 0 }), ctx('p'));
    assert.equal(legacyRes.status, 200);
    const legacyData = await legacyRes.json();
    assert.equal(legacyData.success, true);
    assert.equal(legacyData.created, false);
    assert.equal(legacyData.reason, 'already_exists');
    assert.equal(legacyData.runId, null);
    assert.equal(legacyData.workspace.source, 'legacy');
    assert.equal(getTriggerCalls(), 0);

    // Empty saved draft row on 'other' also returns 200 without enqueueing
    descStore.saveDescription(
      db,
      'other',
      { description: '', expectedRevision: 0 },
      { brandName: 'Diğer', socialChannels: ['Instagram'], competitors: [] },
    );
    const emptyDraftRes = await api.POST(
      postReq('other', { mode: 'ensure', expectedRevision: 0 }),
      ctx('other'),
    );
    assert.equal(emptyDraftRes.status, 200);
    const emptyDraftData = await emptyDraftRes.json();
    assert.equal(emptyDraftData.reason, 'already_exists');
    assert.equal(getTriggerCalls(), 0);
  } finally {
    db.close();
  }
});

test('POST ensure does not auto-retry failed run unless retry:true is explicitly sent', async () => {
  const db = fixture();
  try {
    const { api, descStore, getTriggerCalls } = setup(db);

    // retry:true before any failed run -> 409
    const noFailedRes = await api.POST(
      postReq('other', { mode: 'ensure', expectedRevision: 0, retry: true }),
      ctx('other'),
    );
    assert.equal(noFailedRes.status, 409);

    const first = await (
      await api.POST(postReq('other', { mode: 'ensure', expectedRevision: 0 }), ctx('other'))
    ).json();
    assert.equal(getTriggerCalls(), 1);

    const t0 = Date.now();
    descStore.claimDescription(db, 'worker-1', t0);
    descStore.failDescription(db, first.runId, 'worker-1', 'Site okunamadı', t0 + 100);

    // Re-calling ensure without retry returns 200 failed_dedupe and does NOT trigger worker
    const dedupeRes = await api.POST(postReq('other', { mode: 'ensure', expectedRevision: 0 }), ctx('other'));
    assert.equal(dedupeRes.status, 200);
    const dedupeData = await dedupeRes.json();
    assert.equal(dedupeData.created, false);
    assert.equal(dedupeData.reason, 'failed_dedupe');
    assert.equal(dedupeData.run.status, 'failed');
    assert.equal(dedupeData.workspace.latestRun.status, 'failed');
    assert.equal(getTriggerCalls(), 1);

    // Explicit retry:true enqueues a new run -> 202
    const retryRes = await api.POST(
      postReq('other', { mode: 'ensure', expectedRevision: 0, retry: true }),
      ctx('other'),
    );
    assert.equal(retryRes.status, 202);
    const retryData = await retryRes.json();
    assert.equal(retryData.created, true);
    assert.notEqual(retryData.runId, first.runId);
    assert.equal(getTriggerCalls(), 2);
  } finally {
    db.close();
  }
});

test('POST refresh checks revision CAS (409 on stale), and GET runId returns scoped artifact without leaks', async () => {
  const db = fixture();
  try {
    const { api, descStore } = setup(db);

    descStore.saveDescription(
      db,
      'p',
      { description: 'Mevcut açıklama', expectedRevision: 0 },
      { brandName: 'Atölye Hanem', socialChannels: ['Instagram'], competitors: ['@elle_girilen'] },
    );

    // Stale revision -> 409
    const staleRefresh = await api.POST(postReq('p', { mode: 'refresh', expectedRevision: 0 }), ctx('p'));
    assert.equal(staleRefresh.status, 409);

    // Valid refresh -> 202
    const refreshRes = await api.POST(postReq('p', { mode: 'refresh', expectedRevision: 1 }), ctx('p'));
    assert.equal(refreshRes.status, 202);
    const refreshData = await refreshRes.json();
    assert.equal(refreshData.run.mode, 'refresh');
    assert.equal(refreshData.run.baseRevision, 1);

    // Cross-project GET -> 404
    const crossGet = await api.GET(getReq('other', refreshData.runId), ctx('other'));
    assert.equal(crossGet.status, 404);

    // Missing runId query -> 400
    const missingRunId = await api.GET(getReq('p', undefined), ctx('p'));
    assert.equal(missingRunId.status, 400);

    // Finish refresh as worker -> GET returns completed artifact, while DB saved description stays untouched
    const t0 = Date.now();
    descStore.claimDescription(db, 'worker-1', t0);
    const provenance = {
      engineMode: 'specialist_prompt',
      model: 'configured-model',
      generatedAt: '2026-12-07T10:00:00.000Z',
      specialists: [
        { slug: 'business-strategist', name: 'Business Strategist', source: 'specialized/business-strategist.md', fingerprint: 'fp1' },
      ],
    };
    descStore.finishDescription(
      db,
      refreshData.runId,
      'worker-1',
      {
        description: 'Yenilenen aday açıklama',
        provenance,
        sources: [{ url: 'https://atolye.example/', title: 'Ana', fetchedAt: '2026-12-07T10:00:00.000Z' }],
        warnings: ['Alt sayfa 404'],
      },
      t0 + 500,
    );

    const getDone = await api.GET(getReq('p', refreshData.runId), ctx('p'));
    assert.equal(getDone.status, 200);
    const doneData = await getDone.json();
    assert.equal(doneData.success, true);
    assert.equal(doneData.run.status, 'completed');
    assert.equal(doneData.run.baseRevision, 1);
    assert.equal(doneData.run.artifact.description, 'Yenilenen aday açıklama');
    assert.deepEqual(doneData.run.artifact.provenance, provenance);
    assert.equal(doneData.run.artifact.sources.length, 1);
    assert.deepEqual(doneData.run.artifact.warnings, ['Alt sayfa 404']);
    // No internal fields leaked
    assert.equal(doneData.run.inputJson, undefined);
    assert.equal(doneData.run.input_json, undefined);
    assert.equal(doneData.run.owner, undefined);
    // Saved description is NOT overwritten until user explicitly saves
    assert.equal(doneData.workspace.description, 'Mevcut açıklama');
    assert.equal(doneData.workspace.revision, 1);
  } finally {
    db.close();
  }
});

test('POST rejects old brief payload, forged context fields, corrupt JSON, missing project, and active full strategy', async () => {
  const db = fixture();
  try {
    const { api, getTriggerCalls } = setup(db);

    // Old brief payload -> 400 with exact migration guidance
    const oldPayload = await api.POST(
      postReq('p', { brandName: 'Atölye Hanem', brief: { offering: 'Eski' } }),
      ctx('p'),
    );
    assert.equal(oldPayload.status, 400);
    assert.match((await oldPayload.json()).error, /proje ve site bilgilerinden çalışır/i);

    // Forged override fields rejected -> 400
    for (const forged of [
      { mode: 'ensure', expectedRevision: 0, website: 'http://127.0.0.1' },
      { mode: 'ensure', expectedRevision: 0, model: 'evil-model' },
      { mode: 'ensure', expectedRevision: 0, projectId: 'other' },
      { mode: 'ensure', expectedRevision: 0, provenance: { model: 'fake' } },
      { mode: 'invalid', expectedRevision: 0 },
      { mode: 'ensure', expectedRevision: -1 },
      { mode: 'ensure', expectedRevision: 0, retry: 'yes' },
    ]) {
      const res = await api.POST(postReq('other', forged), ctx('other'));
      assert.equal(res.status, 400);
    }

    // Corrupt JSON -> 400
    assert.equal((await api.POST(postReq('other', '{bad-json'), ctx('other'))).status, 400);

    // Missing project -> 404
    assert.equal(
      (await api.POST(postReq('nonexistent', { mode: 'ensure', expectedRevision: 0 }), ctx('nonexistent'))).status,
      404,
    );

    // Active full strategy -> 409
    db.prepare("UPDATE project_brand_strategies SET generation_status = 'generating' WHERE project_id = 'p'").run();
    const busyRes = await api.POST(postReq('p', { mode: 'refresh', expectedRevision: 0 }), ctx('p'));
    assert.equal(busyRes.status, 409);

    assert.equal(getTriggerCalls(), 0);
  } finally {
    db.close();
  }
});

test('GET expires stale running lease to failed without triggering worker', async () => {
  const db = fixture();
  try {
    const { api, descStore, getTriggerCalls } = setup(db);
    const enq = await (
      await api.POST(postReq('other', { mode: 'ensure', expectedRevision: 0 }), ctx('other'))
    ).json();
    assert.equal(getTriggerCalls(), 1);

    const past = Date.now() - 300_000;
    descStore.claimDescription(db, 'dead-worker', past);

    const getRes = await api.GET(getReq('other', enq.runId), ctx('other'));
    assert.equal(getRes.status, 200);
    const data = await getRes.json();
    assert.equal(data.run.status, 'failed');
    assert.match(data.run.error, /kesildi|yeniden/i);
    assert.equal(getTriggerCalls(), 1);
  } finally {
    db.close();
  }
});

test('POST ensure retry:true succeeds once after broken website is fixed in project profile', async () => {
  const db = fixture();
  try {
    const { api, descStore, getTriggerCalls } = setup(db);

    db.prepare('UPDATE projects SET brand_json = ? WHERE id = ?').run(
      JSON.stringify({ website: 'https://broken.invalid', description: 'Kısa profil' }),
      'other',
    );

    const firstRes = await api.POST(
      postReq('other', { mode: 'ensure', expectedRevision: 0 }),
      ctx('other'),
    );
    assert.equal(firstRes.status, 202);
    const firstData = await firstRes.json();
    assert.equal(getTriggerCalls(), 1);

    const t0 = Date.now();
    descStore.claimDescription(db, 'worker-1', t0);
    descStore.failDescription(db, firstData.runId, 'worker-1', 'Site okunamadı', t0 + 100);

    // Fix website in project profile -> inputHash changes
    db.prepare('UPDATE projects SET brand_json = ? WHERE id = ?').run(
      JSON.stringify({ website: 'https://fixed.example', description: 'Kısa profil' }),
      'other',
    );

    // Explicit retry:true is accepted once with new inputHash
    const retryRes = await api.POST(
      postReq('other', { mode: 'ensure', expectedRevision: 0, retry: true }),
      ctx('other'),
    );
    assert.equal(retryRes.status, 202);
    const retryData = await retryRes.json();
    assert.equal(retryData.created, true);
    assert.notEqual(retryData.runId, firstData.runId);
    assert.equal(getTriggerCalls(), 2);

    // Duplicate retry while active returns same active runId without creating a third run
    const dupRetryRes = await api.POST(
      postReq('other', { mode: 'ensure', expectedRevision: 0, retry: true }),
      ctx('other'),
    );
    assert.equal(dupRetryRes.status, 202);
    const dupRetryData = await dupRetryRes.json();
    assert.equal(dupRetryData.created, false);
    assert.equal(dupRetryData.reason, 'active');
    assert.equal(dupRetryData.runId, retryData.runId);
    assert.equal(
      db.prepare("SELECT COUNT(*) AS c FROM project_brand_description_runs WHERE project_id = 'other'").get().c,
      2,
    );
  } finally {
    db.close();
  }
});
