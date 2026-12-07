import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';
import { fixture } from './strategy-brand-fixture.mjs';

function setup(db) {
  const descStore = loader()('src/lib/server/brand-description-store.ts');
  descStore.migrateBrandDescriptions(db);
  let triggered = 0;
  const api = loader({
    '@/lib/server/database': { getDatabase: () => db },
    '@/lib/server/brand-description-worker': {
      triggerBrandDescriptionWorker: () => {
        triggered += 1;
      },
    },
  })('src/app/api/projects/[projectId]/strategy/brand-document/route.ts');
  return { api, descStore, getTriggered: () => triggered };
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
    `http://localhost/api/projects/${projectId}/strategy/brand-document?runId=${encodeURIComponent(runId)}`,
    { method: 'GET' },
  );

test('brand-document endpoint replaces legacy brief contract: rejects brief/brandName 400 and enqueues async site-first run 202', async () => {
  const db = fixture();
  try {
    const { api, getTriggered } = setup(db);

    const legacyBody = await api.POST(
      postReq('p', { brandName: 'Atölye Hanem', brief: { offering: 'Maker' } }),
      ctx('p'),
    );
    assert.equal(legacyBody.status, 400);
    assert.match((await legacyBody.json()).error, /proje ve site bilgilerinden çalışır/i);

    const enq = await api.POST(postReq('other', { mode: 'ensure', expectedRevision: 0 }), ctx('other'));
    assert.equal(enq.status, 202);
    const data = await enq.json();
    assert.equal(data.success, true);
    assert.ok(data.runId);
    assert.equal(getTriggered(), 1);

    const statusRes = await api.GET(getReq('other', data.runId), ctx('other'));
    assert.equal(statusRes.status, 200);
    assert.equal((await statusRes.json()).run.id, data.runId);

    assert.equal((await api.GET(getReq('p', data.runId), ctx('p'))).status, 404);
  } finally {
    db.close();
  }
});

test('brand-document endpoint enforces 404 missing project and 409 active full strategy', async () => {
  const db = fixture();
  try {
    const { api, getTriggered } = setup(db);

    assert.equal(
      (await api.POST(postReq('missing', { mode: 'ensure', expectedRevision: 0 }), ctx('missing'))).status,
      404,
    );

    db.prepare("UPDATE project_brand_strategies SET generation_status = 'generating' WHERE project_id = 'p'").run();
    assert.equal(
      (await api.POST(postReq('p', { mode: 'refresh', expectedRevision: 0 }), ctx('p'))).status,
      409,
    );
    assert.equal(getTriggered(), 0);
  } finally {
    db.close();
  }
});
