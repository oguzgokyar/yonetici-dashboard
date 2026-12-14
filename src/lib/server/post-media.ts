import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

/**
 * Paylaşım Planı önizleme kaynağı çözümleyicisi.
 *
 * `content_posts.media_url` yayıncıya (OpenPost / Postiz) yüklendikten sonra yayıncı adresini tutar;
 * bu adresler kimlik doğrulamalı ya da geçicidir ve tarayıcıda önizlenemez. Önizleme her zaman
 * uygulamanın kendi kaynağından (asset, render, stok video, TikTok kuyruğu) sunulur.
 */

export type PostMediaRow = {
  id: string;
  project_id: string;
  content_type?: string;
  media_url?: string | null;
  local_path?: string | null;
  source_media_url?: string | null;
  media_package_id?: string | null;
};

export type PostPreviewSource =
  | { kind: "app"; url: string; thumbUrl: string }
  | { kind: "file"; filePath: string; mimeType: string }
  | null;

const dataDir = path.join(process.cwd(), ".data");
const tiktokQueueDir = path.join(dataDir, "tiktok-queue");
const UUID = /^[a-f0-9-]{36}$/i;

/** Yayın kaydına yazılacak, uygulama içi önizleme kaynağı adresi. */
export function buildSourceMediaUrl(
  source:
    | { type: "asset"; id: string }
    | { type: "video"; id: string }
    | { type: "stock"; projectId: string; id: string }
    | { type: "url"; url?: string | null }
): string {
  switch (source.type) {
    case "asset":
      return `/api/assets/${source.id}`;
    case "video":
      return `/api/videos/${source.id}`;
    case "stock":
      return `/api/projects/${source.projectId}/stock-videos/${source.id}`;
    case "url":
      return isAppMediaUrl(source.url) ? (source.url as string).split("#")[0] : "";
  }
}

function isAppMediaUrl(value?: string | null): value is string {
  if (!value) return false;
  return (
    /^\/api\/assets\/[a-f0-9-]{36}(?:[?#].*)?$/i.test(value) ||
    /^\/api\/videos\/[a-z0-9_-]{1,64}(?:[?#].*)?$/i.test(value) ||
    /^\/api\/projects\/[^/]+\/stock-videos\/[^/?#]+(?:[?#].*)?$/i.test(value)
  );
}

function thumbFor(url: string): string {
  const clean = url.split("?")[0];
  const stock = clean.match(/^\/api\/projects\/([^/]+)\/stock-videos\/([^/]+)$/);
  if (stock) return `/api/projects/${stock[1]}/stock-videos/${stock[2]}/poster`;
  return `${clean}?thumb=1`;
}

function app(url: string): PostPreviewSource {
  return { kind: "app", url: url.split("#")[0], thumbUrl: thumbFor(url) };
}

function tiktokQueueFile(localPath?: string | null): string | null {
  if (!localPath || !localPath.endsWith(".mp4")) return null;
  const resolved = path.resolve(localPath);
  if (!resolved.startsWith(tiktokQueueDir + path.sep)) return null;
  return fs.existsSync(resolved) ? resolved : null;
}

/**
 * Öncelik: açık kaynak adresi → eski kayıtlarda local_path'e yazılmış uygulama adresi →
 * TikTok kuyruk dosyası → uygulama içi media_url → Canva paketinin ilk sayfası.
 * Yayıncı (OpenPost/Postiz) adresleri bilinçli olarak kullanılmaz.
 */
export function resolvePostPreviewSource(database: DatabaseSync, row: PostMediaRow): PostPreviewSource {
  if (isAppMediaUrl(row.source_media_url)) return app(row.source_media_url);
  if (isAppMediaUrl(row.local_path)) return app(row.local_path);

  const queued = tiktokQueueFile(row.local_path);
  if (queued) return { kind: "file", filePath: queued, mimeType: "video/mp4" };

  if (isAppMediaUrl(row.media_url)) return app(row.media_url);

  if (row.media_package_id) {
    const first = database
      .prepare("SELECT asset_id FROM media_package_items WHERE package_id = ? ORDER BY position ASC LIMIT 1")
      .get(row.media_package_id) as { asset_id?: string } | undefined;
    if (first?.asset_id && UUID.test(first.asset_id)) return app(`/api/assets/${first.asset_id}`);
  }

  return null;
}

/** Liste yanıtı için istemciye verilecek önizleme adresleri (dahili yol sızdırmaz). */
export function postPreviewUrls(
  database: DatabaseSync,
  row: PostMediaRow
): { previewUrl: string | null; thumbnailUrl: string | null } {
  const source = resolvePostPreviewSource(database, row);
  if (!source) return { previewUrl: null, thumbnailUrl: null };
  if (source.kind === "app") return { previewUrl: source.url, thumbnailUrl: source.thumbUrl };
  const base = `/api/projects/${encodeURIComponent(row.project_id)}/posts/${encodeURIComponent(row.id)}/media`;
  return { previewUrl: base, thumbnailUrl: `${base}?thumb=1` };
}
