import "server-only";

import { getDatabase } from "@/lib/server/database";
import {
  getOpenPostStoredConfig,
  fetchOpenPostAccounts,
  uploadMediaToOpenPost,
  createOpenPostPublication,
  getOpenPostPublication,
  deleteOpenPostPublication,
  cancelOpenPostPublication,
} from "@/lib/server/openpost-client";
import { truncatePreservingWords } from "@/lib/social/publishing-sanitizer";
import { buildDestinationSettings } from "@/lib/social/destination-settings";
import type { YouTubePostSettings, TikTokPostSettings } from "@/lib/social/platform-settings";

/** OpenPost is the only publisher; the type is kept for stored `service` columns. */
export type PublisherService = "openpost";

export type UnifiedAccount = {
  id: string;
  service: PublisherService;
  integrationId: string;
  name: string;
  identifier: string; // "youtube" | "facebook" | "instagram" | "tiktok"
  profile?: string;
  picture?: string;
  disabled?: boolean;
};

export function getActivePublisherService(): {
  activeService: PublisherService;
  isOpenPostConfigured: boolean;
  openPostEnabled: boolean;
  openPostWebUrl: string;
} {
  const config = getOpenPostStoredConfig();
  return {
    activeService: "openpost",
    isOpenPostConfigured: config.hasApiKey,
    openPostEnabled: config.enabled,
    openPostWebUrl: config.baseUrl || "https://sm.atolyehanem.com",
  };
}

export async function fetchAvailableAccountsForActivePublisher(): Promise<UnifiedAccount[]> {
  const accounts = await fetchOpenPostAccounts().catch(() => []);
  return accounts.map((a) => ({
    id: a.id,
    service: "openpost",
    integrationId: a.id,
    name: a.name,
    identifier: a.identifier,
    profile: a.profile,
    picture: a.picture,
    disabled: a.disabled,
  }));
}

export type UnifiedUploadedMedia = {
  id: string;
  path: string;
  name?: string;
  service: PublisherService;
};

export async function uploadSocialMedia(
  fileBuffer: Buffer,
  filename: string,
  mimeType: string
): Promise<UnifiedUploadedMedia> {
  const res = await uploadMediaToOpenPost(fileBuffer, filename, mimeType);
  return { id: res.id, path: res.url, name: res.originalFilename, service: "openpost" };
}

export type CreateUnifiedPostParams = {
  type: "now" | "schedule" | "draft";
  date?: string; // ISO 8601 UTC
  integrationId: string;
  platformIdentifier?: string;
  caption: string;
  title?: string;
  media?: Array<{ id: string; path?: string }>;
  postType?: "post" | "reel" | "story" | "short_video" | "video";
  youtubeSettings?: YouTubePostSettings;
  tiktokSettings?: TikTokPostSettings;
  isAiGenerated?: boolean;
  relatedVideoUrl?: string;
  /** Facebook Reel'i akışta da paylaş (varsayılan true). */
  facebookShareToFeed?: boolean;
};

export async function createUnifiedSocialPost(
  params: CreateUnifiedPostParams
): Promise<Array<{ postId: string; integration: string }>> {
  let preset: "post" | "short_video" | "story" | "video" = "post";
  if (params.postType === "reel" || params.postType === "short_video") {
    preset = "short_video";
  } else if (params.postType === "story") {
    preset = "story";
  } else if (params.postType === "video") {
    preset = "video";
  }

  const platform = (params.platformIdentifier || "").toLowerCase();
  const destinationSettings = buildDestinationSettings({
    platform,
    postType: params.postType,
    youtubeSettings: params.youtubeSettings,
    isAiGenerated: params.isAiGenerated,
    facebookShareToFeed: params.facebookShareToFeed,
  });
  const isFacebook = platform.includes("facebook");

  const firstLine = params.caption ? params.caption.split("\n")[0].trim() : "";
  const safeFallbackTitle = firstLine ? truncatePreservingWords(firstLine, 80) : "";
  const pubResult = await createOpenPostPublication({
    type: params.type,
    date: params.date,
    accountIds: [params.integrationId],
    title: params.title || safeFallbackTitle || "Gönderi",
    caption: params.caption,
    media: params.media,
    postType: preset,
    ...(Object.keys(destinationSettings).length ? { destinationSettings } : {}),
    ...(isFacebook ? { lockResolvedFormat: true } : {}),
  });

  return [{ postId: pubResult.publicationId, integration: params.integrationId }];
}

export type RemovePublicationResult = {
  ok: boolean;
  action: "deleted" | "cancelled" | "already_gone" | "already_published" | "none";
  reason?: string;
};

/** OpenPost social account ids owned by one project/brand. */
export function getProjectAccountIds(projectId: string): Set<string> {
  const rows = getDatabase()
    .prepare("SELECT integration_id FROM project_social_accounts WHERE project_id = ?")
    .all(projectId) as Array<{ integration_id: string }>;
  return new Set(rows.map((r) => r.integration_id).filter(Boolean));
}

export const isPublisherUuid = (id: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/**
 * Removes a publication from OpenPost on behalf of one brand only.
 * Brand guard: every rendition must target an account of `projectId`;
 * otherwise nothing is touched. Tries permanent delete first, then cancel.
 * Callers must keep their local row when `ok` is false.
 */
export async function removeProjectPublication(
  projectId: string,
  publicationId: string
): Promise<RemovePublicationResult> {
  // Non-UUID ids are TikTok browser queue ids or retired Postiz ids: nothing remote to remove.
  if (!publicationId || !isPublisherUuid(publicationId)) return { ok: true, action: "none" };

  let publication;
  try {
    publication = await getOpenPostPublication(publicationId);
  } catch (error) {
    return { ok: false, action: "none", reason: error instanceof Error ? error.message : String(error) };
  }
  if (!publication) return { ok: true, action: "already_gone" };

  const projectAccounts = getProjectAccountIds(projectId);
  const renditionAccounts = (publication.renditions || [])
    .map((r) => r.social_account_id || "")
    .filter(Boolean);
  const foreign = renditionAccounts.filter((a) => !projectAccounts.has(a));
  if (renditionAccounts.length === 0 || foreign.length > 0) {
    return {
      ok: false,
      action: "none",
      reason: "Bu OpenPost gönderisi başka bir markanın hesabını içeriyor; güvenlik için dokunulmadı.",
    };
  }

  const status = (publication.status || "").toLowerCase();
  if (status === "published") return { ok: true, action: "already_published" };

  const revision = publication.revision || 1;
  const del = await deleteOpenPostPublication(publicationId, revision).catch(() => null);
  if (del && (del.ok || del.status === 404)) return { ok: true, action: "deleted" };
  const deleteDetail = del ? `${del.status} ${(await del.text().catch(() => "")).slice(0, 160)}` : "ağ hatası";

  if (status === "draft" || status === "cancelled") {
    return { ok: true, action: "cancelled", reason: `Silinemedi (${deleteDetail}); gönderi zaten zamanlanmamış.` };
  }

  const cancel = await cancelOpenPostPublication(publicationId, revision).catch(() => null);
  if (cancel && cancel.ok) return { ok: true, action: "cancelled", reason: `Silme yerine iptal edildi (${deleteDetail}).` };
  const cancelDetail = cancel ? `${cancel.status} ${(await cancel.text().catch(() => "")).slice(0, 160)}` : "ağ hatası";

  return { ok: false, action: "none", reason: `OpenPost silme (${deleteDetail}) ve iptal (${cancelDetail}) başarısız.` };
}
