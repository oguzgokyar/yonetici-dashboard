// Regresyon koruması: createUnifiedSocialPost → OpenPost istemcisinin gönderdiği HTTP istek dizisini
// platform başına kaydeder. Instagram ve YouTube snapshot'ları Facebook geliştirmesi boyunca DEĞİŞMEMELİ.
// Snapshot'ı bilinçli olarak yenilemek için: UPDATE_SNAPSHOTS=1 node --test tests/openpost-payload.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const SNAP_URL = new URL("./fixtures/openpost-payload.snap.json", import.meta.url);
const BASE = "https://op.test";
const WS = "ws-1";

function compile(relPath, mocks) {
  const source = fs.readFileSync(new URL(`../${relPath}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  new Function("require", "module", "exports", compiled)((name) => (name in mocks ? mocks[name] : require(name)), mod, mod.exports);
  return mod.exports;
}

const fakeDb = {
  prepare: () => ({
    get: () => ({ enabled: 1, base_url: BASE, encrypted_api_key: "enc", settings_json: JSON.stringify({ default_workspace_id: WS }) }),
    run: () => ({ changes: 1 }),
    all: () => [],
  }),
};
const sanitizer = { truncatePreservingWords: (t, n) => (t.length > n ? t.slice(0, n) : t) };

// Saf modül: platform-settings tip-importu dışında bağımlılığı yok; doğrudan derlenir.
const destinationSettings = compile("src/lib/social/destination-settings.ts", {});

const client = compile("src/lib/server/openpost-client.ts", {
  "server-only": {},
  "@/lib/server/database": { getDatabase: () => fakeDb },
  "@/lib/server/secrets": { decryptSecret: () => "test-key", encryptSecret: (v) => v, maskSecret: () => "***" },
  "@/lib/social/publishing-sanitizer": sanitizer,
  "@/lib/social/destination-settings": destinationSettings,
});
const publisher = compile("src/lib/server/social-publisher.ts", {
  "server-only": {},
  "@/lib/server/database": { getDatabase: () => fakeDb },
  "@/lib/server/openpost-client": client,
  "@/lib/social/publishing-sanitizer": sanitizer,
  "@/lib/social/destination-settings": destinationSettings,
});

/** Sahte /capabilities/resolve: medya türüne göre FB biçimi önerir (canlı davranış, 20.12 probu). */
function fakeResolve(body) {
  const mediaId = body.segments?.[0]?.media?.[0]?.media_id || "";
  const isVideo = mediaId.startsWith("m-vid");
  const output_profile = isVideo ? "facebook.reel" : "facebook.photo";
  return {
    accounts: [{
      account_id: body.account_ids[0],
      output_profile,
      compatible: false,
      issues: [{ severity: "error", code: "format_selection_required", field: "output_profile" }],
      settings: isVideo ? [{ key: "share_to_feed", type: "boolean", output_profiles: ["facebook.reel"] }] : [],
    }],
  };
}

/** Sahte OpenPost; her isteği (method, yol, gövde, Idempotency-Key) kaydeder. */
function withFakeOpenPost(destinationOptions, fn) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const headers = new Headers(init.headers || {});
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({
      method: init.method || "GET",
      path: url.pathname + url.search,
      ...(headers.get("Idempotency-Key") ? { idempotencyKey: "<set>" } : {}),
      ...(body !== undefined ? { body } : {}),
    });
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
    if (url.pathname === "/api/v1/workspaces") return json([{ id: WS }]);
    if (url.pathname.endsWith("/destination-options")) return json({ options: destinationOptions });
    if (url.pathname === "/api/v1/capabilities/resolve") return json(fakeResolve(body));
    if (url.pathname === "/api/v1/publications") return json({ id: "pub-1", status: "draft", revision: 1 });
    if (/\/publications\/pub-1\/(schedule|publish-now)$/.test(url.pathname)) return json({ publication_id: "pub-1" });
    return json({}, 404);
  };
  return fn().finally(() => { globalThis.fetch = original; }).then((result) => ({ result, calls }));
}

const YT_OPTIONS = {
  youtube_categories: [{ value: "22", label: "People" }, { value: "27", label: "Education" }],
  youtube_playlists: [{ value: "PL1", label: "Liste" }],
};

const CASES = {
  instagram_image_post: {
    options: {},
    params: { type: "schedule", date: "2026-12-21T09:00:00.000Z", integrationId: "acc-ig", platformIdentifier: "instagram",
      caption: "Instagram görsel metni\n#etiket", title: "IG Görsel", media: [{ id: "m-img", path: `${BASE}/media/m-img` }], postType: "post" },
  },
  instagram_reel: {
    options: {},
    params: { type: "schedule", date: "2026-12-21T10:00:00.000Z", integrationId: "acc-ig", platformIdentifier: "instagram",
      caption: "Instagram reel metni", title: "IG Reel", media: [{ id: "m-vid", path: `${BASE}/media/m-vid` }], postType: "reel" },
  },
  youtube_short: {
    options: YT_OPTIONS,
    params: { type: "schedule", date: "2026-12-21T11:00:00.000Z", integrationId: "acc-yt", platformIdentifier: "youtube",
      caption: "YouTube açıklama\n#Shorts", title: "YT Short Başlık", media: [{ id: "m-vid", path: `${BASE}/media/m-vid` }], postType: "reel",
      youtubeSettings: { title: "YT Short Başlık", type: "public", selfDeclaredMadeForKids: "no", tags: ["a", "b"] } },
  },
  youtube_publish_now: {
    options: YT_OPTIONS,
    params: { type: "now", integrationId: "acc-yt", platformIdentifier: "youtube",
      caption: "Hemen yayın", title: "YT Şimdi", media: [{ id: "m-vid", path: `${BASE}/media/m-vid` }], postType: "reel" },
  },
  // Plan v4: YZ beyanı + etiketler + gizlilik + çocuk beyanı OpenPost'a ulaşmalı.
  youtube_short_full_settings: {
    options: YT_OPTIONS,
    params: { type: "schedule", date: "2026-12-21T12:00:00.000Z", integrationId: "acc-yt", platformIdentifier: "youtube",
      caption: "YouTube tam ayar", title: "YT Tam", media: [{ id: "m-vid", path: `${BASE}/media/m-vid` }], postType: "reel",
      isAiGenerated: true,
      youtubeSettings: { title: "YT Tam", type: "public", selfDeclaredMadeForKids: "no", tags: ["#Mikro Beton", "zemin", "ZEMİN"] } },
  },
  // Plan v4: FB Reel biçimi kilitli + share_to_feed; FB görsel kilitli, ayarsız.
  facebook_reel: {
    options: {},
    params: { type: "schedule", date: "2026-12-21T13:00:00.000Z", integrationId: "acc-fb", platformIdentifier: "facebook",
      caption: "Facebook reel metni", title: "FB Reel", media: [{ id: "m-vid", path: `${BASE}/media/m-vid` }], postType: "reel" },
  },
  facebook_photo: {
    options: {},
    params: { type: "schedule", date: "2026-12-21T14:00:00.000Z", integrationId: "acc-fb", platformIdentifier: "facebook",
      caption: "Facebook görsel metni", title: "FB Foto", media: [{ id: "m-img", path: `${BASE}/media/m-img` }], postType: "post" },
  },
};

const snapshot = fs.existsSync(SNAP_URL) ? JSON.parse(fs.readFileSync(SNAP_URL, "utf8")) : {};
const actual = {};

for (const [name, c] of Object.entries(CASES)) {
  test(`OpenPost istek dizisi değişmedi: ${name}`, async () => {
    const { result, calls } = await withFakeOpenPost(c.options, () => publisher.createUnifiedSocialPost(c.params));
    assert.equal(result[0].postId, "pub-1");
    actual[name] = calls;
    if (process.env.UPDATE_SNAPSHOTS === "1") return;
    assert.ok(snapshot[name], `Snapshot yok: ${name}. UPDATE_SNAPSHOTS=1 ile oluşturun.`);
    assert.deepEqual(calls, snapshot[name]);
  });
}

test.after(() => {
  if (process.env.UPDATE_SNAPSHOTS !== "1") return;
  fs.mkdirSync(new URL("./fixtures/", import.meta.url), { recursive: true });
  fs.writeFileSync(SNAP_URL, JSON.stringify({ ...snapshot, ...actual }, null, 2) + "\n");
});
