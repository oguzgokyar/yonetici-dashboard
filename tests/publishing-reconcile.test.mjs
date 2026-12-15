import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// Brand accounts in the shared OpenPost workspace.
const BETONAX_IG = "11111111-1111-4111-8111-111111111111";
const BETONAX_FB = "22222222-2222-4222-8222-222222222222";
const ATOLYE_IG = "33333333-3333-4333-8333-333333333333";
const uuid = (n) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

function compile(relPath, mocks) {
  const source = fs.readFileSync(new URL(`../${relPath}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", compiled)(
    (name) => (name in mocks ? mocks[name] : require(name)),
    mod,
    mod.exports
  );
  return mod.exports;
}

/**
 * Fake OpenPost: publications keyed by id. Records every mutating call so tests
 * can assert that other brands are never touched.
 */
function fakeOpenPost() {
  const pubs = new Map();
  const calls = [];
  const state = { deleteStatus: 200, cancelStatus: 200 };
  const add = (id, accounts, status = "scheduled", scheduledAt = "2026-12-16T09:00:00Z", title = "Gönderi") => {
    pubs.set(id, {
      id,
      status,
      revision: 3,
      title,
      scheduled_at: scheduledAt,
      renditions: accounts.map((a) => ({ social_account_id: a, platform: a === BETONAX_FB ? "facebook" : "instagram" })),
    });
  };
  const client = {
    getOpenPostPublication: async (id) => pubs.get(id) || null,
    listOpenPostPublications: async (bucket) => [...pubs.values()].filter((p) => p.status === bucket),
    deleteOpenPostPublication: async (id, rev) => {
      calls.push({ op: "delete", id, rev });
      if (state.deleteStatus === 200) pubs.delete(id);
      return new Response(state.deleteStatus === 200 ? "{}" : "forbidden", { status: state.deleteStatus });
    },
    cancelOpenPostPublication: async (id, rev) => {
      calls.push({ op: "cancel", id, rev });
      if (state.cancelStatus === 200) pubs.get(id).status = "draft";
      return new Response(state.cancelStatus === 200 ? "{}" : "boom", { status: state.cancelStatus });
    },
    fetchOpenPostAccounts: async () => [
      { id: BETONAX_IG, name: "betonax", identifier: "instagram", disabled: false },
      { id: BETONAX_FB, name: "Betonax FB", identifier: "facebook", disabled: false },
      { id: ATOLYE_IG, name: "atolye", identifier: "instagram", disabled: false },
    ],
    getOpenPostStoredConfig: () => ({ hasApiKey: true, enabled: true, baseUrl: "https://op.test" }),
    uploadMediaToOpenPost: async () => ({ id: "m1", url: "https://op.test/media/m1", originalFilename: "a.mp4" }),
    createOpenPostPublication: async () => {
      calls.push({ op: "create" });
      return { publicationId: uuid(999), status: "scheduled" };
    },
    fetchOpenPostPublicationStatus: async (id) => ({ id, status: pubs.get(id)?.status || "draft" }),
  };
  return { pubs, calls, state, add, client };
}

function setupDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE project_social_accounts (id TEXT, project_id TEXT, service TEXT DEFAULT 'openpost', integration_id TEXT, name TEXT DEFAULT '', identifier TEXT DEFAULT '', tiktok_method TEXT DEFAULT 'browser');
    CREATE TABLE content_posts (id TEXT, project_id TEXT, title TEXT, content_type TEXT, media_url TEXT, local_path TEXT DEFAULT '', caption TEXT, hashtags TEXT, status TEXT, schedule_type TEXT, scheduled_at TEXT, integration_id TEXT, post_type TEXT, postiz_post_id TEXT, postiz_media_id TEXT, media_package_id TEXT, media_json TEXT, source_media_url TEXT DEFAULT '', release_url TEXT, error_message TEXT, created_at TEXT, updated_at TEXT);
  `);
  const acc = db.prepare("INSERT INTO project_social_accounts (id, project_id, integration_id, name, identifier) VALUES (?, ?, ?, ?, ?)");
  acc.run("a1", "betonax", BETONAX_IG, "betonax", "instagram");
  acc.run("a2", "betonax", BETONAX_FB, "Betonax FB", "facebook");
  acc.run("a3", "atolye-hanem", ATOLYE_IG, "atolye", "instagram");
  return db;
}

function addLocal(db, { id, project, remoteId, integration, status = "scheduled", scheduledAt = "2026-12-16T09:00:00Z", title = "Gönderi" }) {
  db.prepare(
    `INSERT INTO content_posts (id, project_id, title, content_type, media_url, caption, hashtags, status, schedule_type, scheduled_at, integration_id, post_type, postiz_post_id, postiz_media_id, created_at, updated_at)
     VALUES (?, ?, ?, 'image', 'https://op.test/media/m1', 'cap', '', ?, 'schedule', ?, ?, 'post', ?, 'm1', '2026-12-13', '2026-12-13')`
  ).run(id, project, title, status, scheduledAt, integration, remoteId);
}

function harness() {
  const db = setupDb();
  const op = fakeOpenPost();
  const base = {
    "server-only": {},
    "@/lib/server/database": { getDatabase: () => db },
    "@/lib/server/openpost-client": op.client,
    "@/lib/social/publishing-sanitizer": { truncatePreservingWords: (t, n) => String(t).slice(0, n) },
  };
  const publisher = compile("src/lib/server/social-publisher.ts", base);
  const withPublisher = { ...base, "@/lib/server/social-publisher": publisher };
  const reconcile = compile("src/lib/server/publishing-reconcile.ts", withPublisher);
  const sync = compile("src/lib/server/publishing-sync.ts", withPublisher);
  const rescue = compile("src/app/api/system/publishing-rescue/route.ts", {
    ...withPublisher,
    "@/lib/server/publishing-reconcile": reconcile,
    "@/lib/server/publishing-sync": sync,
  });
  return { db, op, publisher, reconcile, rescue };
}

const rescueReq = (body) =>
  new Request("http://localhost/api/system/publishing-rescue", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("orphans are counted only from the selected brand's accounts", async () => {
  const h = harness();
  h.op.add(uuid(1), [BETONAX_IG]); // known to MM
  h.op.add(uuid(2), [BETONAX_FB]); // betonax orphan
  h.op.add(uuid(3), [ATOLYE_IG]); // other brand, unknown to MM
  addLocal(h.db, { id: "p1", project: "betonax", remoteId: uuid(1), integration: BETONAX_IG });

  const r = await h.reconcile.reconcileProject("betonax", new Date("2026-12-15T12:00:00Z"));
  assert.deepEqual(r.orphans.map((o) => o.id), [uuid(2)]);
  assert.equal(r.missing.length, 0);

  const other = await h.reconcile.reconcileProject("atolye-hanem", new Date("2026-12-15T12:00:00Z"));
  assert.deepEqual(other.orphans.map((o) => o.id), [uuid(3)]);
});

test("missing: scheduled in MM but draft or absent in OpenPost", async () => {
  const h = harness();
  h.op.add(uuid(4), [BETONAX_IG], "draft");
  addLocal(h.db, { id: "p4", project: "betonax", remoteId: uuid(4), integration: BETONAX_IG });
  addLocal(h.db, { id: "p5", project: "betonax", remoteId: uuid(5), integration: BETONAX_FB });

  const r = await h.reconcile.reconcileProject("betonax", new Date("2026-12-15T12:00:00Z"));
  assert.deepEqual(r.missing.map((m) => m.localPostId).sort(), ["p4", "p5"]);
});

test("overdue: still scheduled 20 minutes after its time", async () => {
  const h = harness();
  h.op.add(uuid(6), [BETONAX_IG], "scheduled", "2026-12-15T11:40:00Z");
  addLocal(h.db, { id: "p6", project: "betonax", remoteId: uuid(6), integration: BETONAX_IG, scheduledAt: "2026-12-15T11:40:00Z" });
  const r = await h.reconcile.reconcileProject("betonax", new Date("2026-12-15T12:00:00Z"));
  assert.equal(r.overdue.length, 1);
  assert.equal(r.orphans.length, 0);
});

test("brand guard: never deletes or cancels a publication with another brand's account", async () => {
  const h = harness();
  h.op.add(uuid(7), [ATOLYE_IG]);
  h.op.add(uuid(8), [BETONAX_IG, ATOLYE_IG]);
  const a = await h.publisher.removeProjectPublication("betonax", uuid(7));
  const b = await h.publisher.removeProjectPublication("betonax", uuid(8));
  assert.equal(a.ok, false);
  assert.equal(b.ok, false);
  assert.equal(h.op.calls.length, 0, "no mutating OpenPost call may happen");
  assert.ok(h.op.pubs.has(uuid(7)) && h.op.pubs.has(uuid(8)));
});

test("remove: delete with confirm first, cancel fallback, failure reported", async () => {
  const h = harness();
  h.op.add(uuid(9), [BETONAX_IG]);
  let r = await h.publisher.removeProjectPublication("betonax", uuid(9));
  assert.deepEqual([r.ok, r.action], [true, "deleted"]);
  assert.deepEqual(h.op.calls[0], { op: "delete", id: uuid(9), rev: 3 });

  h.op.add(uuid(10), [BETONAX_IG]);
  h.op.state.deleteStatus = 403;
  r = await h.publisher.removeProjectPublication("betonax", uuid(10));
  assert.deepEqual([r.ok, r.action], [true, "cancelled"]);

  h.op.add(uuid(11), [BETONAX_IG]);
  h.op.state.cancelStatus = 500;
  r = await h.publisher.removeProjectPublication("betonax", uuid(11));
  assert.equal(r.ok, false);
  assert.match(r.reason, /silme .* ve iptal .* başarısız/);

  assert.deepEqual(await h.publisher.removeProjectPublication("betonax", uuid(12)), { ok: true, action: "already_gone" });
  assert.deepEqual(await h.publisher.removeProjectPublication("betonax", "tiktok_browser_x"), { ok: true, action: "none" });
});

test("rescue requires projectId and only cancels this brand's orphans", async () => {
  const h = harness();
  let res = await h.rescue.POST(rescueReq({ action: "cancel_orphans" }));
  assert.equal(res.status, 400);

  h.op.add(uuid(20), [BETONAX_IG]); // betonax orphan
  h.op.add(uuid(21), [ATOLYE_IG]); // atolye orphan; must survive
  res = await h.rescue.POST(rescueReq({ action: "cancel_orphans", projectId: "betonax", ids: [uuid(20), uuid(21)] }));
  const json = await res.json();
  assert.equal(json.ok, true);
  assert.deepEqual(json.results.map((x) => x.id), [uuid(20)]);
  assert.ok(!h.op.pubs.has(uuid(20)));
  assert.equal(h.op.pubs.get(uuid(21)).status, "scheduled");
});

test("purge_stuck touches only the selected brand and keeps rows whose remote removal fails", async () => {
  const h = harness();
  const old = "2026-12-01T09:00:00Z";
  h.op.add(uuid(30), [BETONAX_IG], "scheduled", old);
  h.op.add(uuid(31), [ATOLYE_IG], "scheduled", old);
  addLocal(h.db, { id: "b1", project: "betonax", remoteId: uuid(30), integration: BETONAX_IG, scheduledAt: old });
  addLocal(h.db, { id: "a1", project: "atolye-hanem", remoteId: uuid(31), integration: ATOLYE_IG, scheduledAt: old });

  h.op.state.deleteStatus = 403;
  h.op.state.cancelStatus = 500;
  let json = await (await h.rescue.POST(rescueReq({ action: "purge_stuck", projectId: "betonax" }))).json();
  assert.equal(json.purgedCount, 0);
  assert.equal(h.db.prepare("SELECT status FROM content_posts WHERE id='b1'").get().status, "scheduled");

  h.op.state.deleteStatus = 200;
  json = await (await h.rescue.POST(rescueReq({ action: "purge_stuck", projectId: "betonax" }))).json();
  assert.equal(json.purgedCount, 1);
  assert.equal(h.db.prepare("SELECT status FROM content_posts WHERE id='b1'").get().status, "failed");
  assert.equal(h.db.prepare("SELECT status FROM content_posts WHERE id='a1'").get().status, "scheduled");
  assert.ok(h.op.pubs.has(uuid(31)));
});

test("brand without accounts reports an empty, alarm-free result", async () => {
  const h = harness();
  const r = await h.reconcile.reconcileProject("karton-lab");
  assert.equal(r.accounts.total, 0);
  assert.equal(r.orphans.length + r.missing.length + r.failed.length + r.overdue.length, 0);
});

// ---- posts route: DELETE / PATCH must not hide a publication that will still go out ----

function postsRoute(h, removeResult) {
  const calls = { created: 0, removed: [] };
  const mocks = {
    "node:crypto": require("node:crypto"),
    "node:path": require("node:path"),
    "node:fs": require("node:fs"),
    "@/lib/server/database": { getDatabase: () => h.db },
    "@/lib/music-attribution": { appendMusicAttribution: (c) => c, resolveMusicAttribution: () => null },
    "@/lib/server/post-media": { buildSourceMediaUrl: () => "", postPreviewUrls: () => ({}) },
    "@/lib/server/tiktok-browser-service": { uploadVideoViaTikTokBrowser: async () => ({ ok: true }) },
    "@/lib/server/tiktok-exact-scheduler": {
      scheduleExactTikTokPost: () => {},
      cancelExactTikTokPost: () => {},
      getTikTokQueueDir: () => "/tmp",
      ensureTikTokSchedulersRehydrated: async () => {},
    },
    "@/lib/server/canva-package-service": { resolvePackageItemsForPublishing: () => [] },
    "@/lib/social/publishing-sanitizer": {
      cleanYouTubeShortsTitle: (t) => t,
      cleanYouTubeLongTitle: (t) => t,
      truncatePreservingWords: (t) => t,
      sanitizeAndDeduplicateHashtags: ({ caption }) => ({ combinedFullCaption: caption, cleanHashtags: "", tags: [] }),
    },
    "@/lib/server/social-publisher": {
      createUnifiedSocialPost: async () => {
        calls.created++;
        return [{ postId: uuid(500) }];
      },
      uploadSocialMedia: async () => ({ id: "m1", path: "https://op.test/media/m1" }),
      removeProjectPublication: async (projectId, id) => {
        calls.removed.push([projectId, id]);
        return removeResult;
      },
    },
    "@/lib/server/publishing-sync": { syncProjectPostStatuses: async () => ({ syncedCount: 0, checkedCount: 0 }) },
    "@/lib/server/publishing-reconcile": { invalidateProjectReconcile: () => {} },
    "@/lib/server/image-slideshow-service": { convertImagesToYouTubeVideo: async () => ({ ok: false }) },
  };
  return { route: compile("src/app/api/projects/[projectId]/posts/route.ts", mocks), calls };
}

const ctx = (projectId) => ({ params: Promise.resolve({ projectId }) });

test("DELETE keeps the row and returns 409 when OpenPost removal fails", async () => {
  const h = harness();
  addLocal(h.db, { id: "d1", project: "betonax", remoteId: uuid(40), integration: BETONAX_IG });
  const { route } = postsRoute(h, { ok: false, action: "none", reason: "403 forbidden" });
  const res = await route.DELETE(new Request("http://x/api?id=d1"), ctx("betonax"));
  assert.equal(res.status, 409);
  const row = h.db.prepare("SELECT status, error_message FROM content_posts WHERE id='d1'").get();
  assert.equal(row.status, "failed");
  assert.match(row.error_message, /Silinemedi/);
});

test("DELETE removes the row when OpenPost removal succeeds", async () => {
  const h = harness();
  addLocal(h.db, { id: "d2", project: "betonax", remoteId: uuid(41), integration: BETONAX_IG });
  const { route, calls } = postsRoute(h, { ok: true, action: "deleted" });
  const res = await route.DELETE(new Request("http://x/api?id=d2"), ctx("betonax"));
  assert.equal(res.status, 200);
  assert.deepEqual(calls.removed, [["betonax", uuid(41)]]);
  assert.equal(h.db.prepare("SELECT count(*) n FROM content_posts WHERE id='d2'").get().n, 0);
});

test("PATCH reschedule does not create a new publication when the old one cannot be removed", async () => {
  const h = harness();
  addLocal(h.db, { id: "r1", project: "betonax", remoteId: uuid(42), integration: BETONAX_IG });
  const { route, calls } = postsRoute(h, { ok: false, action: "none", reason: "boom" });
  const res = await route.PATCH(
    new Request("http://x/api", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "r1", scheduledAt: "2026-12-17T09:00:00.000Z" }),
    }),
    ctx("betonax")
  );
  assert.equal(res.status, 409);
  assert.equal(calls.created, 0);
  const row = h.db.prepare("SELECT scheduled_at, postiz_post_id FROM content_posts WHERE id='r1'").get();
  assert.equal(row.scheduled_at, "2026-12-16T09:00:00Z");
  assert.equal(row.postiz_post_id, uuid(42));
});
