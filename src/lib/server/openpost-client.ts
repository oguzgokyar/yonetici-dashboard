import "server-only";

import { getDatabase } from "@/lib/server/database";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/server/secrets";
import { truncatePreservingWords } from "@/lib/social/publishing-sanitizer";
import { keepDeclaredSettings } from "@/lib/social/destination-settings";

export type OpenPostConfig = {
  enabled: boolean;
  baseUrl: string;
  hasApiKey: boolean;
  maskedKey: string;
  defaultWorkspaceId?: string;
};

export type OpenPostAccount = {
  id: string;
  slug?: string;
  name: string;
  identifier: string; // e.g. "youtube", "facebook", "instagram", "tiktok"
  profile?: string;    // e.g. "@atolye-hanem"
  picture?: string;
  disabled?: boolean;
  workspaceId?: string;
};

export type OpenPostWorkspace = {
  id: string;
  name: string;
  organizationId?: string;
  color?: string;
};

const DEFAULT_OPENPOST_URL = "https://sm.atolyehanem.com";

export function getOpenPostStoredConfig(): {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  hasApiKey: boolean;
  maskedKey: string;
  defaultWorkspaceId: string;
} {
  const database = getDatabase();
  const row = database
    .prepare("SELECT enabled, base_url, encrypted_api_key, settings_json FROM integration_configs WHERE service = 'openpost'")
    .get() as { enabled?: number; base_url?: string; encrypted_api_key?: string; settings_json?: string } | undefined;

  let apiKey = process.env.OPENPOST_API_KEY || "";
  const baseUrl = row?.base_url?.trim() || process.env.OPENPOST_BASE_URL || DEFAULT_OPENPOST_URL;
  const enabled = row ? Boolean(row.enabled) : Boolean(apiKey);

  if (row?.encrypted_api_key) {
    try {
      apiKey = decryptSecret(row.encrypted_api_key);
    } catch {
      apiKey = "";
    }
  }

  let defaultWorkspaceId = "";
  if (row?.settings_json) {
    try {
      const parsed = JSON.parse(row.settings_json);
      defaultWorkspaceId = parsed.default_workspace_id || "";
    } catch {
      // ignore
    }
  }

  return {
    enabled,
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    hasApiKey: Boolean(apiKey),
    maskedKey: apiKey ? maskSecret(apiKey) : "",
    defaultWorkspaceId,
  };
}

export function saveOpenPostStoredConfig(input: {
  enabled?: boolean;
  baseUrl?: string;
  apiKey?: string;
  defaultWorkspaceId?: string;
}) {
  const database = getDatabase();
  const existing = database
    .prepare("SELECT encrypted_api_key, settings_json FROM integration_configs WHERE service = 'openpost'")
    .get() as { encrypted_api_key?: string; settings_json?: string } | undefined;

  const encryptedKey = input.apiKey?.trim()
    ? encryptSecret(input.apiKey.trim())
    : existing?.encrypted_api_key || null;

  const baseUrl = (input.baseUrl?.trim() || DEFAULT_OPENPOST_URL).replace(/\/+$/, "");
  const enabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : 1;

  let settings: Record<string, unknown> = {};
  if (existing?.settings_json) {
    try {
      settings = JSON.parse(existing.settings_json);
    } catch {
      settings = {};
    }
  }
  if (input.defaultWorkspaceId !== undefined) {
    settings.default_workspace_id = input.defaultWorkspaceId.trim();
  }

  database
    .prepare(`
      INSERT INTO integration_configs (service, enabled, base_url, encrypted_api_key, settings_json, updated_at)
      VALUES ('openpost', ?, ?, ?, ?, ?)
      ON CONFLICT(service) DO UPDATE SET
        enabled = excluded.enabled,
        base_url = excluded.base_url,
        encrypted_api_key = excluded.encrypted_api_key,
        settings_json = excluded.settings_json,
        updated_at = excluded.updated_at
    `)
    .run(enabled, baseUrl, encryptedKey, JSON.stringify(settings), new Date().toISOString());

  return getOpenPostStoredConfig();
}

/**
 * Resolves the workspace an OpenPost API token may use. OpenPost v9 tokens are
 * bound to a single workspace and answer 403 for any other workspace id, so a
 * stored default that no longer belongs to the token (e.g. after an OpenPost
 * reinstall) is replaced by the token's own workspace and persisted.
 */
export async function resolveOpenPostWorkspaceId(preferredWorkspaceId?: string): Promise<string> {
  const current = getOpenPostStoredConfig();
  if (!current.apiKey) {
    throw new Error("OpenPost API token yapılandırılmamış.");
  }

  const res = await fetch(`${current.baseUrl}/api/v1/workspaces`, {
    method: "GET",
    headers: { Authorization: `Bearer ${current.apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`OpenPost çalışma alanları alınamadı: HTTP ${res.status}`);
  }

  const list = (await res.json()) as Array<{ id: string }>;
  const ids = list.map((w) => w.id).filter(Boolean);
  const preferred = preferredWorkspaceId?.trim() || current.defaultWorkspaceId;
  if (preferred && ids.includes(preferred)) return preferred;

  const resolved = ids[0];
  if (!resolved) {
    throw new Error("OpenPost API token'ına bağlı bir çalışma alanı bulunamadı.");
  }
  if (resolved !== current.defaultWorkspaceId) {
    saveOpenPostStoredConfig({
      enabled: current.enabled,
      baseUrl: current.baseUrl,
      defaultWorkspaceId: resolved,
    });
  }
  return resolved;
}

export async function testOpenPostConnection(
  overrideBaseUrl?: string,
  overrideApiKey?: string
): Promise<{
  ok: boolean;
  message: string;
  workspaces?: OpenPostWorkspace[];
  accounts?: OpenPostAccount[];
}> {
  const current = getOpenPostStoredConfig();
  const baseUrl = (overrideBaseUrl?.trim() || current.baseUrl || DEFAULT_OPENPOST_URL).replace(/\/+$/, "");
  const apiKey = overrideApiKey?.trim() || current.apiKey;

  if (!apiKey) {
    return { ok: false, message: "OpenPost API token girilmemiş." };
  }

  try {
    const wsUrl = `${baseUrl}/api/v1/workspaces`;
    const wsRes = await fetch(wsUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!wsRes.ok) {
      if (wsRes.status === 401) {
        return { ok: false, message: "Yetkilendirme başarısız (401): API token geçersiz veya süresi dolmuş." };
      }
      return { ok: false, message: `OpenPost API hata döndürdü: HTTP ${wsRes.status}` };
    }

    const rawWorkspaces = (await wsRes.json()) as Array<{ id: string; name: string; organization_id?: string; color?: string }>;
    const workspaces: OpenPostWorkspace[] = rawWorkspaces.map((w) => ({
      id: w.id,
      name: w.name,
      organizationId: w.organization_id,
      color: w.color,
    }));

    const primaryWorkspaceId = workspaces[0]?.id || current.defaultWorkspaceId;
    let accounts: OpenPostAccount[] = [];

    if (primaryWorkspaceId) {
      accounts = await fetchOpenPostAccounts(primaryWorkspaceId, baseUrl, apiKey);
    }

    return {
      ok: true,
      message: `Bağlantı başarılı! ${workspaces.length} çalışma alanı ve ${accounts.length} sosyal hesap bulundu.`,
      workspaces,
      accounts,
    };
  } catch (error) {
    const errMessage = error instanceof Error ? error.message : String(error);
    return { ok: false, message: `OpenPost servisine bağlanılamadı: ${errMessage}` };
  }
}

export async function fetchOpenPostAccounts(
  workspaceId?: string,
  overrideBaseUrl?: string,
  overrideApiKey?: string
): Promise<OpenPostAccount[]> {
  const current = getOpenPostStoredConfig();
  const baseUrl = (overrideBaseUrl?.trim() || current.baseUrl || DEFAULT_OPENPOST_URL).replace(/\/+$/, "");
  const apiKey = overrideApiKey?.trim() || current.apiKey;

  if (!apiKey) return [];

  let targetWorkspaceId = workspaceId?.trim() || "";
  if (!overrideBaseUrl && !overrideApiKey) {
    targetWorkspaceId = await resolveOpenPostWorkspaceId(targetWorkspaceId);
  } else if (!targetWorkspaceId) {
    // Ad-hoc credentials (connection test): discover the token's own workspace
    const wsRes = await fetch(`${baseUrl}/api/v1/workspaces`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (wsRes.ok) {
      const list = (await wsRes.json()) as Array<{ id: string }>;
      targetWorkspaceId = list[0]?.id || "";
    }
  }

  if (!targetWorkspaceId) return [];

  const url = `${baseUrl}/api/v1/accounts?workspace_id=${encodeURIComponent(targetWorkspaceId)}`;
  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`OpenPost hesapları alınamadı: HTTP ${response.status}`);
  }

  const rawList = (await response.json()) as Array<{
    id: string;
    slug?: string;
    platform: string;
    account_id: string;
    account_username?: string;
    account_avatar_url?: string;
    is_active?: boolean;
  }>;

  return rawList.map((item) => {
    let picture = item.account_avatar_url || "";
    if (picture && picture.startsWith("/")) {
      picture = `${baseUrl}${picture}`;
    }
    return {
      id: item.id,
      slug: item.slug,
      name: item.account_username || item.platform,
      identifier: item.platform,
      profile: item.account_username || "",
      picture,
      disabled: item.is_active === false,
      workspaceId: targetWorkspaceId,
    };
  });
}

export type OpenPostUploadedMedia = {
  id: string;
  url: string;
  mimeType: string;
  originalFilename: string;
};

export async function uploadMediaToOpenPost(
  fileBuffer: Buffer,
  filename: string,
  mimeType: string,
  workspaceId?: string
): Promise<OpenPostUploadedMedia> {
  const current = getOpenPostStoredConfig();
  if (!current.enabled || !current.apiKey) {
    throw new Error("OpenPost entegrasyonu etkin değil veya API token eksik.");
  }

  const baseUrl = current.baseUrl;
  const apiKey = current.apiKey;
  const targetWorkspaceId = await resolveOpenPostWorkspaceId(workspaceId);

  // 1. Create upload session
  const sessUrl = `${baseUrl}/api/v1/media/upload-session`;
  const sessRes = await fetch(sessUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      workspace_id: targetWorkspaceId,
      filename,
      size: fileBuffer.length,
      mime_type: mimeType,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!sessRes.ok) {
    const errorText = await sessRes.text().catch(() => "");
    throw new Error(`OpenPost medya yükleme oturumu açılamadı (${sessRes.status}): ${errorText}`);
  }

  const sessionData = (await sessRes.json()) as {
    media_id: string;
    upload: {
      method: string;
      url: string;
      headers?: Record<string, string>;
    };
    complete_url: string;
    deduped?: boolean;
  };

  const mediaId = sessionData.media_id;

  // If already deduped on OpenPost, return immediately
  if (sessionData.deduped) {
    return {
      id: mediaId,
      url: `${baseUrl}/media/${mediaId}`,
      mimeType,
      originalFilename: filename,
    };
  }

  // 2. Upload file bytes to streaming target
  let uploadTargetUrl = sessionData.upload.url;
  if (uploadTargetUrl.startsWith("/")) {
    uploadTargetUrl = `${baseUrl}${uploadTargetUrl}`;
  }

  const uploadHeaders: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": mimeType,
    ...(sessionData.upload.headers || {}),
  };

  const uploadRes = await fetch(uploadTargetUrl, {
    method: sessionData.upload.method || "PUT",
    headers: uploadHeaders,
    body: fileBuffer as unknown as BodyInit,
    signal: AbortSignal.timeout(120_000),
  });

  if (!uploadRes.ok) {
    const errorText = await uploadRes.text().catch(() => "");
    throw new Error(`OpenPost medya verisi iletilemedi (${uploadRes.status}): ${errorText}`);
  }

  // 3. Finalize upload session
  let completeTargetUrl = sessionData.complete_url;
  if (completeTargetUrl.startsWith("/")) {
    completeTargetUrl = `${baseUrl}${completeTargetUrl}`;
  }

  const compRes = await fetch(completeTargetUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ workspace_id: targetWorkspaceId }),
    signal: AbortSignal.timeout(30_000),
  });

  if (!compRes.ok) {
    const errorText = await compRes.text().catch(() => "");
    throw new Error(`OpenPost medya tamamlama hatası (${compRes.status}): ${errorText}`);
  }

  const completeResult = (await compRes.json()) as {
    id: string;
    url?: string;
    mime_type?: string;
    original_filename?: string;
  };

  return {
    id: completeResult.id || mediaId,
    url: completeResult.url?.startsWith("/") ? `${baseUrl}${completeResult.url}` : completeResult.url || `${baseUrl}/media/${mediaId}`,
    mimeType: completeResult.mime_type || mimeType,
    originalFilename: completeResult.original_filename || filename,
  };
}

export type CreateOpenPostPublicationParams = {
  type: "now" | "schedule" | "draft";
  date?: string; // ISO 8601 UTC
  accountIds: string[]; // OpenPost social_account_ids
  title: string;
  caption: string;
  media?: Array<{ id: string; path?: string }>;
  postType?: "post" | "reel" | "story" | "short_video" | "video";
  workspaceId?: string;
  /** Platform rendition ayarları (destination-settings.ts). Boşsa istek bugünkü gibi kalır. */
  destinationSettings?: Record<string, unknown>;
  /** true: OpenPost'un seçtiği çıktı biçimini /capabilities/resolve ile alıp rendition'da kilitler (Facebook). */
  lockResolvedFormat?: boolean;
};

export async function createOpenPostPublication(
  params: CreateOpenPostPublicationParams
): Promise<{ publicationId: string; status: string }> {
  const current = getOpenPostStoredConfig();
  if (!current.enabled || !current.apiKey) {
    throw new Error("OpenPost entegrasyonu etkin değil veya API token eksik.");
  }

  const baseUrl = current.baseUrl;
  const apiKey = current.apiKey;
  const targetWorkspaceId = await resolveOpenPostWorkspaceId(params.workspaceId);

  // Map postType to OpenPost creation_preset:
  // "post" | "thread" | "story" | "short_video" | "video"
  let preset: "post" | "short_video" | "story" | "video" = "post";
  if (params.postType === "reel" || params.postType === "short_video") {
    preset = "short_video";
  } else if (params.postType === "story") {
    preset = "story";
  } else if (params.postType === "video") {
    preset = "video";
  }

  const mediaItems = (params.media || []).map((m) => ({ media_id: m.id }));

  // Auto-resolve dynamic platform destination options (e.g. YouTube category & playlist)
  const renditions: Array<Record<string, unknown>> = [];
  for (const accId of params.accountIds) {
    try {
      const optRes = await fetch(`${baseUrl}/api/v1/accounts/${accId}/destination-options`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(5_000),
      });
      if (optRes.ok) {
        const optData = (await optRes.json()) as {
          options?: {
            youtube_categories?: Array<{ value: string; label: string }>;
            youtube_playlists?: Array<{ value: string; label: string }>;
          };
        };
        const settings: Record<string, unknown> = {};
        if (optData.options?.youtube_categories && optData.options.youtube_categories.length > 0) {
          settings.category_id =
            optData.options.youtube_categories.find((c) => c.value === "27")?.value ||
            optData.options.youtube_categories[0].value;
          settings.privacy = "public";
        }
        if (optData.options?.youtube_playlists && optData.options.youtube_playlists.length > 0) {
          settings.playlist_id = optData.options.youtube_playlists[0].value;
        }
        if (Object.keys(settings).length > 0) {
          const firstLine = params.caption ? params.caption.split("\n")[0].trim() : "";
          const safeFallbackTitle = firstLine ? truncatePreservingWords(firstLine, 80) : "";
          renditions.push({
            social_account_id: accId,
            title: params.title || safeFallbackTitle || "Gönderi",
            body: params.caption,
            settings: { ...settings, ...(params.destinationSettings || {}) },
          });
        }
      }
    } catch {
      // Non-blocking fallback to server defaults
    }
  }

  // Facebook: OpenPost'un önerdiği biçimi açıkça seç ve kilitle; yalnız ilan edilen ayarları gönder.
  if (params.lockResolvedFormat) {
    for (const accId of params.accountIds) {
      if (renditions.some((r) => r.social_account_id === accId)) continue;
      try {
        const resolved = await resolveOpenPostCapabilities({
          accountId: accId,
          preset,
          mediaIds: (params.media || []).map((m) => m.id),
          caption: params.caption,
          settings: params.destinationSettings,
        });
        if (resolved?.output_profile) {
          const firstLine = params.caption ? params.caption.split("\n")[0].trim() : "";
          renditions.push({
            social_account_id: accId,
            output_profile: resolved.output_profile,
            format_locked: true,
            title: params.title || (firstLine ? truncatePreservingWords(firstLine, 80) : "") || "Gönderi",
            body: params.caption,
            settings: keepDeclaredSettings(params.destinationSettings || {}, resolved.settings, resolved.output_profile),
          });
        }
      } catch (error) {
        // Yayın kaçmasın: çözümleme başarısızsa OpenPost'un kendi seçimiyle (bugünkü davranış) devam et.
        console.warn("[OpenPost] Facebook biçim çözümlemesi atlandı:", error instanceof Error ? error.message : error);
      }
    }
  }

  const firstCaptionLine = params.caption ? params.caption.split("\n")[0].trim() : "";
  const effectivePayloadTitle = params.title || (firstCaptionLine ? truncatePreservingWords(firstCaptionLine, 80) : "") || "Gönderi";

  const payload: Record<string, unknown> = {
    workspace_id: targetWorkspaceId,
    title: effectivePayloadTitle,
    content_profile: "default",
    creation_preset: preset,
    source_text: params.caption,
    social_account_ids: params.accountIds,
    media: mediaItems.length > 0 ? mediaItems : null,
    ...(renditions.length > 0 ? { renditions } : {}),
  };

  if (params.type === "schedule" && params.date) {
    payload.scheduled_at = params.date;
  }

  // 1. Create publication
  const pubUrl = `${baseUrl}/api/v1/publications`;
  const pubRes = await fetch(pubUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });

  if (!pubRes.ok) {
    const errorText = await pubRes.text().catch(() => "");
    throw new Error(`OpenPost gönderi oluşturma hatası (${pubRes.status}): ${errorText}`);
  }

  const pubData = (await pubRes.json()) as { id: string; status: string; revision?: number };
  const publicationId = pubData.id;

  // 2. If immediate publishing requested, wait for media analysis to settle then call publish-now
  if (params.type === "now") {
    const publishNowUrl = `${baseUrl}/api/v1/publications/${publicationId}/publish-now`;
    let lastErr = "";
    for (let attempt = 1; attempt <= 6; attempt++) {
      const publishRes = await fetch(publishNowUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ expected_revision: pubData.revision || 1 }),
        signal: AbortSignal.timeout(30_000),
      });

      if (publishRes.ok) {
        return { publicationId, status: "publishing" };
      }

      lastErr = await publishRes.text().catch(() => "");
      if (lastErr.includes("Video analysis must finish") && attempt < 6) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw new Error(`OpenPost anında yayınlama hatası (${publishRes.status}): ${lastErr}`);
    }
    throw new Error(`OpenPost anında yayınlama hatası: ${lastErr}`);
  } else if (params.type === "schedule") {
    const scheduleUrl = `${baseUrl}/api/v1/publications/${publicationId}/schedule`;
    let lastErr = "";
    for (let attempt = 1; attempt <= 6; attempt++) {
      const schedRes = await fetch(scheduleUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ expected_revision: pubData.revision || 1 }),
        signal: AbortSignal.timeout(30_000),
      });

      if (schedRes.ok) {
        return { publicationId, status: "scheduled" };
      }

      lastErr = await schedRes.text().catch(() => "");
      if (lastErr.includes("Video analysis must finish") && attempt < 6) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      throw new Error(`OpenPost zamanlama hatası (${schedRes.status}): ${lastErr}`);
    }
    throw new Error(`OpenPost zamanlama hatası: ${lastErr}`);
  }

  return { publicationId, status: pubData.status || "draft" };
}

export type OpenPostPublicationStatus = {
  id: string;
  status: "draft" | "scheduled" | "publishing" | "published" | "failed" | "cancelled";
  releaseUrl?: string | null;
  errorMessage?: string | null;
};

export async function fetchOpenPostPublicationStatus(
  publicationId: string,
  workspaceId?: string
): Promise<OpenPostPublicationStatus> {
  const current = getOpenPostStoredConfig();
  if (!current.apiKey) {
    throw new Error("OpenPost API token yapılandırılmamış.");
  }

  const baseUrl = current.baseUrl;
  const apiKey = current.apiKey;
  const targetWorkspaceId = await resolveOpenPostWorkspaceId(workspaceId);

  const url = `${baseUrl}/api/v1/publications/${publicationId}?workspace_id=${encodeURIComponent(targetWorkspaceId)}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`OpenPost gönderi durumu alınamadı (${res.status})`);
  }

  const pub = (await res.json()) as {
    id: string;
    status: string;
    renditions?: Array<{
      status: string;
      error_message?: string;
      external_url?: string;
      permalink_url?: string;
    }>;
  };

  let status: OpenPostPublicationStatus["status"] = "draft";
  const rawStatus = (pub.status || "").toLowerCase();
  if (rawStatus === "published" || rawStatus === "complete") status = "published";
  else if (rawStatus === "publishing" || rawStatus === "queued" || rawStatus === "processing") status = "publishing";
  else if (rawStatus === "scheduled") status = "scheduled";
  else if (rawStatus === "failed" || rawStatus === "error") status = "failed";
  else if (rawStatus === "cancelled") status = "cancelled";

  let releaseUrl: string | null = null;
  let errorMessage: string | null = null;

  for (const rend of pub.renditions || []) {
    if (rend.external_url) {
      releaseUrl = rend.external_url;
    } else if (rend.permalink_url) {
      releaseUrl = rend.permalink_url;
    }
    if (rend.error_message) {
      errorMessage = rend.error_message;
    }
  }

  return {
    id: pub.id,
    status,
    releaseUrl,
    errorMessage,
  };
}

/** Raw publication shape used by reconciliation and safe removal. */
type PublicationMedia = { id: string; role?: string; alt_text?: string; settings?: object; thumbnail_timestamp_ms?: number };

export type OpenPostPublicationRecord = {
  workspace_id?: string;
  source_text?: string;
  creation_preset?: string;
  content_profile?: string;
  media?: PublicationMedia[];
  segments?: unknown[];
  id: string;
  status: string;
  revision: number;
  title?: string;
  scheduled_at?: string | null;
  actual_run_at?: string | null;
  renditions?: Array<{
    external_url?: string;
    social_account_id?: string; platform?: string; status?: string; error_message?: string;
    body?: string; title?: string; description?: string; settings?: Record<string, unknown>;
    media?: PublicationMedia[]; profile?: string; output_profile?: string; format_locked?: boolean;
    schedule_override?: string; segments?: unknown[]; external_id?: string;
  }>;
};

async function openPostRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const current = getOpenPostStoredConfig();
  if (!current.apiKey) throw new Error("OpenPost API token yapılandırılmamış.");
  return fetch(`${current.baseUrl}/api/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${current.apiKey}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
    signal: init.signal || AbortSignal.timeout(15_000),
    cache: "no-store",
  });
}

export type ResolvedDestination = {
  account_id?: string;
  provider?: string;
  output_profile?: string;
  profile?: string;
  compatible?: boolean;
  unavailable_reason?: string;
  issues?: Array<{ code?: string; message?: string; severity?: string; field?: string }> | null;
  settings?: Array<{ key: string; type?: string; output_profiles?: string[] | null; intents?: string[] | null }> | null;
  available_formats?: Array<{ output_profile: string; compatible: boolean }> | null;
};

/**
 * Read-only: asks OpenPost which output profile and which setting keys apply to one destination.
 * Never creates or changes a publication.
 */
export async function resolveOpenPostCapabilities(input: {
  accountId: string;
  preset: "post" | "short_video" | "story" | "video";
  mediaIds?: string[];
  caption?: string;
  settings?: Record<string, unknown>;
  requestedOutputProfile?: string;
}): Promise<ResolvedDestination | null> {
  const res = await openPostRequest("/capabilities/resolve", {
    method: "POST",
    body: JSON.stringify({
      account_ids: [input.accountId],
      creation_preset: input.preset,
      segments: [{ id: "s1", content: input.caption ?? "", media: (input.mediaIds ?? []).map((id) => ({ media_id: id })) }],
      ...(input.settings ? { account_settings: { [input.accountId]: input.settings } } : {}),
      ...(input.requestedOutputProfile ? { requested_output_profiles: { [input.accountId]: input.requestedOutputProfile } } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`OpenPost yetenek çözümleme hatası (${res.status}): ${(await res.text().catch(() => "")).slice(0, 800)}`);
  const data = (await res.json()) as { accounts?: ResolvedDestination[] | null };
  return data.accounts?.[0] ?? null;
}

/** Revision-checked edits and replay-safe draft/schedule writes. Never retry a lost response blindly. */
export async function writePublication(path: string, method: "POST" | "PUT", body: object, key: string) {
  const response = await openPostRequest(`/publications${path}`, {
    method, headers: { "Idempotency-Key": key }, body: JSON.stringify(body),
  });
  if (!response.ok) throw Object.assign(new Error(`OpenPost işlemi reddetti (${response.status}).`), { status: response.status });
  return await response.json() as { id?: string };
}

const previewText=(value:unknown,max:number)=>typeof value==='string'?value.trim().slice(0,max):'';
type Preview={id:string;author:string;text:string;at:string;unread:number;title:string;url:string;publication:string};
// Account-level inbox read: follows cursors until the oldest row predates `since`; at most 20 pages of 100.
async function inboxSince(path:'engagement'|'messages',account:string,platform:string,since:number,map:(r:Record<string,unknown>)=>Preview|null){
  const {enabled,defaultWorkspaceId:workspace}=getOpenPostStoredConfig();
  if(!enabled||!workspace||!/^[\w-]+$/.test(account)||!['instagram','facebook','youtube'].includes(platform))throw Error('unavailable');
  const items=new Map<string,Preview>();let cursor='',complete=false;const seen=new Set<string>();
  for(let page=0;page<20;page++){
    const query=new URLSearchParams({workspace_id:workspace,account_id:account,platform,limit:'100',archived:'false',...(path==='engagement'?{kind:'comment'}:{}),...(cursor?{cursor}:{})});
    const res=await openPostRequest(`/${path}?${query}`,{method:'GET',redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error([401,403].includes(res.status)?'permission_required':res.status===429?'rate_limited':'unavailable');
    const body=await res.json() as {items?:unknown;next_cursor?:unknown};
    if(!Array.isArray(body.items))throw Error('unavailable');
    let older=false;
    for(const r of body.items as Record<string,unknown>[]){
      const at=Date.parse(previewText(path==='messages'?r.last_message_at:r.remote_created_at||r.created_at,50));
      if(at<since){older=true;continue}
      if(r.workspace_id!==workspace||r.social_account_id!==account||r.platform!==platform||r.archived_at||!r.id||!(at>0))continue;
      const row=map(r);if(row)items.set(row.id,row);
    }
    const next=typeof body.next_cursor==='string'?body.next_cursor:'';
    if(older||!next){complete=true;break}
    if(seen.has(next))break;seen.add(next);cursor=next;
  }
  return {complete,items:[...items.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))};
}
/** Comments on any post of the account since `since`; own replies, hidden and deleted rows are dropped. */
export function readComments(account:string,platform:string,since:number){
  return inboxSince('engagement',account,platform,since,r=>{
    const text=previewText(r.body,1500);
    if(r.kind!=='comment'||r.hidden||r.deleted_at||r.is_ours||!text)return null;
    return {id:String(r.id),author:previewText(r.author_name,100)||previewText(r.author_handle,100),text,at:previewText(r.remote_created_at||r.created_at,50),unread:0,
      title:previewText(r.publication_title,200)||previewText(r.publication_excerpt,200),url:previewText(r.provider_post_url,500),publication:previewText(r.publication_id,200)};
  });
}
/** Conversations with activity since `since`. */
export function readConversations(account:string,platform:string,since:number){
  if(!['instagram','facebook'].includes(platform))throw Error('unavailable');
  return inboxSince('messages',account,platform,since,r=>({id:String(r.id),author:previewText(r.counterpart_name,100)||previewText(r.counterpart_handle,100),text:previewText(r.last_message_preview,160),
    at:previewText(r.last_message_at,50),unread:Number.isSafeInteger(r.unread_count)?Number(r.unread_count):0,title:'',url:'',publication:''}));
}
type AnalyticsRow = {
  rendition_id?: string;
  measurements?: Record<string, {value:number; availability:string; metadata?:{unit:string; aggregation:string; scale?:number; period_start?:string; period_end?:string}}>;
  id?: string;
  account_id?: string;
  platform: string;
  status: string;
  metrics?: Record<string, number>;
  last_synced_at?: string;
  error_code?: string;
  stale?: boolean;
  follower_delta?: number;
  follower_series?: {date: string; value: number}[];
  publication_id?: string;
  published_at?: string;
};

function measurement(row: AnalyticsRow, metric: string) {
  const value = row.metrics?.[metric];
  return row.status === "ok" && typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Internal reader. Caller must authorize the user for projectId first. */
export async function fetchProjectAnalytics(projectId: string, accountId: string, days: 7 | 30) {
  const db = getDatabase();
  const link = db.prepare(`SELECT identifier FROM project_social_accounts
    WHERE project_id=? AND integration_id=? AND disabled=0 AND service='openpost'
      AND identifier IN ('instagram','youtube','facebook')`).get(projectId, accountId);
  if (!link || !accountId.trim() || ![7, 30].includes(days)) throw new Error("Geçersiz hesap veya dönem.");
  const { enabled, defaultWorkspaceId } = getOpenPostStoredConfig();
  if (!enabled || !defaultWorkspaceId) throw new Error("OpenPost çalışma alanı tanımlı değil.");
  const query = new URLSearchParams({
    workspace_id: defaultWorkspaceId, account_id: accountId, days: String(days), limit: "100",
  });
  type Page = { accounts?: AnalyticsRow[]; content?: AnalyticsRow[]; content_next_cursor?: string };
  const body: Page = {};
  const seen = new Set<string>();
  const rows = new Map<string,AnalyticsRow>();
  for (let page=0; page<5; page++) {
    const res = await openPostRequest(`/analytics?${query}`, { method:'GET', redirect:'error', signal:AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`OpenPost istatistikleri alınamadı (${res.status}).`);
    const part: Page = await res.json();
    if (!page) body.accounts = part.accounts;
    for (const row of part.content ?? []) {
      if (row.platform!==link.identifier || row.account_id!==accountId || !row.publication_id || !(Date.parse(row.published_at??'')>0)) continue;
      const prev = rows.get(row.publication_id);
      if (!prev || (Date.parse(row.last_synced_at??'')||0) > (Date.parse(prev.last_synced_at??'')||0)) rows.set(row.publication_id,row);
    }
    const cursor = body.content_next_cursor = part.content_next_cursor;
    if (!cursor || seen.has(cursor)) break;
    seen.add(cursor); query.set('cursor',cursor);
  }
  body.content = [...rows.values()];
  // Even an account_id-filtered overview may contain every workspace account.
  const matches = body.accounts?.filter(a => a.id === accountId && a.platform === link.identifier);
  if (matches?.length !== 1) throw new Error("OpenPost hesabı doğrulanamadı.");
  const account = matches[0];
  const owns = db.prepare(`SELECT 1 FROM content_posts WHERE project_id=? AND integration_id=?
    AND postiz_post_id=? AND status='published'`);
  // A channel linked to only this brand is the brand's own account: count posts published outside Marka Motoru too.
  const exclusive = !db.prepare(`SELECT 1 FROM project_social_accounts WHERE service='openpost' AND integration_id=? AND project_id<>?`).get(accountId, projectId);
  const foreign = db.prepare(`SELECT 1 FROM content_posts WHERE postiz_post_id=? AND project_id<>?`);
  const mine = (id: string) => exclusive ? !foreign.get(id, projectId) : Boolean(owns.get(projectId, accountId, id));
  const measured = (body.content ?? [])
    .filter(row => row.account_id === accountId && row.platform === link.identifier && row.publication_id &&
      row.published_at && Date.parse(row.published_at) > 0 && mine(row.publication_id))
    .sort((a, b) => Date.parse(b.published_at!) - Date.parse(a.published_at!))
    .map(row => {
      const v = row.measurements?.estimated_watch_time, meta = v?.metadata;
      const from = Date.parse(meta?.period_start ?? ''), to = Date.parse(meta?.period_end ?? '');
      const watch = row.platform === 'youtube' && row.status === 'ok' && v?.availability === 'available' &&
        meta?.unit === 'milliseconds' && meta.aggregation === 'reporting_period_total' && (meta.scale ?? 1) === 1 &&
        Number.isSafeInteger(v.value) && v.value >= 0 && to > from ? {ms:v.value,from,to} : null;
      return {
        publicationId: row.publication_id!, publishedAt: row.published_at!, watch,
        renditionId: row.rendition_id, stale: row.stale === true,
        syncedAt: Date.parse(row.last_synced_at ?? '') > 0 ? row.last_synced_at : null,
        views: measurement(row,'views'), comments: measurement(row,'comments'),
        likes: (row.platform === 'facebook' ? measurement(row,'reactions') : null) ?? measurement(row,'likes'),
        saves: row.platform === 'instagram' ? measurement(row,'saves') : null, shares: measurement(row,'shares'),
      };
    });
  const series = (account.follower_series ?? [])
    .filter(p => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && Number.isSafeInteger(p.value) && p.value >= 0)
    .sort((a,b) => a.date.localeCompare(b.date))
    .map(({ date, value }) => ({ date, value }));
  const sync = account.last_synced_at;
  return {
    state: account.error_code === "feature_disabled" || account.error_code === "accessNotConfigured" ? account.error_code : account.status,
    syncedAt: sync && Date.parse(sync) > 0 ? sync : null,
    stale: account.stale === true,
    followers: measurement(account, "followers"),
    netChange: account.status === "ok" && series.length >= 2 && Number.isSafeInteger(account.follower_delta)
      ? account.follower_delta! : null,
    series,
    recent: measured.slice(0, 2).map(({publicationId,publishedAt,views,likes,comments})=>({publicationId,publishedAt,views,likes,comments})),
    measured,
    incomplete: Boolean((body as {content_next_cursor?:string}).content_next_cursor),
  };
}

/** Returns null when the publication no longer exists (404). */
export async function getOpenPostPublication(publicationId: string): Promise<OpenPostPublicationRecord | null> {
  const workspaceId = await resolveOpenPostWorkspaceId();
  const res = await openPostRequest(
    `/publications/${encodeURIComponent(publicationId)}?workspace_id=${encodeURIComponent(workspaceId)}`
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`OpenPost gönderisi okunamadı (${res.status})`);
  return (await res.json()) as OpenPostPublicationRecord;
}

/** Lists publications in one activity bucket (scheduled | failed | draft | published). */
export async function listOpenPostPublications(
  bucket: "scheduled" | "failed" | "draft" | "published",
  limit = 200
): Promise<OpenPostPublicationRecord[]> {
  const workspaceId = await resolveOpenPostWorkspaceId();
  const res = await openPostRequest(
    `/publications?workspace_id=${encodeURIComponent(workspaceId)}&activity_bucket=${bucket}&limit=${limit}`
  );
  if (!res.ok) throw new Error(`OpenPost gönderi listesi alınamadı (${res.status})`);
  const data = (await res.json()) as OpenPostPublicationRecord[] | null;
  return Array.isArray(data) ? data : [];
}

export async function deleteOpenPostPublication(publicationId: string, revision: number): Promise<Response> {
  const workspaceId = await resolveOpenPostWorkspaceId();
  return openPostRequest(
    `/publications/${encodeURIComponent(publicationId)}?workspace_id=${encodeURIComponent(workspaceId)}&confirm=true&expected_revision=${revision}`,
    { method: "DELETE" }
  );
}

export async function cancelOpenPostPublication(publicationId: string, revision: number): Promise<Response> {
  const workspaceId = await resolveOpenPostWorkspaceId();
  return openPostRequest(
    `/publications/${encodeURIComponent(publicationId)}/cancel?workspace_id=${encodeURIComponent(workspaceId)}`,
    { method: "POST", body: JSON.stringify({ expected_revision: revision }) }
  );
}

export async function checkOpenPostServerHealth(): Promise<boolean> {
  const current = getOpenPostStoredConfig();
  try {
    const res = await fetch(`${current.baseUrl}/api/v1/health`, { signal: AbortSignal.timeout(5_000), cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Probes whether the token may delete publications without touching data:
 * a DELETE on a random non-existent id without `confirm` answers 400 when
 * authorised and 403 when the token scope forbids deletion.
 */
export async function probeOpenPostDeletePermission(): Promise<"allowed" | "forbidden" | "unauthorized" | "unknown"> {
  const workspaceId = await resolveOpenPostWorkspaceId();
  const res = await openPostRequest(
    `/publications/00000000-0000-4000-8000-000000000000?workspace_id=${encodeURIComponent(workspaceId)}`,
    { method: "DELETE" }
  );
  if (res.status === 401) return "unauthorized";
  if (res.status === 403) return "forbidden";
  if (res.status === 400 || res.status === 404 || res.status === 422) return "allowed";
  return "unknown";
}
