import {
  fetchOpenPostAccounts,
  listOpenPostPublications,
  resolveOpenPostCapabilities,
  type ResolvedDestination,
} from "@/lib/server/openpost-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GEÇİCİ (Plan v4 Faz 0.1) — salt-okur ayar biçimi kanıtı. Yalnız POST /capabilities/resolve çağırır;
 * yayın oluşturmaz/değiştirmez, secret döndürmez. Kanıttan sonra silinecek.
 * GET /api/system/openpost-audit/probe-settings
 */
const summarize = (r: ResolvedDestination | null) =>
  r && {
    outputProfile: r.output_profile ?? null,
    compatible: r.compatible ?? null,
    unavailableReason: r.unavailable_reason ?? null,
    issues: (r.issues ?? []).map((i) => ({ severity: i.severity, code: i.code, field: i.field, message: i.message })),
    declaredSettings: (r.settings ?? [])
      .filter((s) => ["tags", "privacy", "contains_synthetic_media", "self_declared_made_for_kids", "share_to_feed", "category_id"].includes(s.key))
      .map((s) => ({ key: s.key, type: s.type, outputProfiles: s.output_profiles ?? null })),
  };

async function attempt(label: string, fn: () => Promise<ResolvedDestination | null>) {
  try {
    return { label, ok: true, result: summarize(await fn()) };
  } catch (error) {
    return { label, ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 900) };
  }
}

export async function GET() {
  try {
    const accounts = await fetchOpenPostAccounts();
    const yt = accounts.find((a) => a.identifier === "youtube" && !a.disabled);
    const fb = accounts.find((a) => a.identifier === "facebook" && !a.disabled);

    // Gerçek, analiz edilmiş medya kimlikleri: son yayınlanmış gönderilerden.
    const published = await listOpenPostPublications("published", 50);
    const mediaOf = (platform: string, mime: string) => {
      for (const p of published as unknown as Array<{ media?: Array<{ id?: string; mime_type?: string }>; renditions?: Array<{ platform?: string }> }>) {
        if (!p.renditions?.some((r) => r.platform === platform)) continue;
        const m = p.media?.find((x) => x.id && (x.mime_type || "").startsWith(mime));
        if (m?.id) return m.id;
      }
      for (const p of published as unknown as Array<{ media?: Array<{ id?: string; mime_type?: string }> }>) {
        const m = p.media?.find((x) => x.id && (x.mime_type || "").startsWith(mime));
        if (m?.id) return m.id;
      }
      return undefined;
    };
    const videoId = mediaOf("youtube", "video/") || mediaOf("facebook", "video/");
    const fbVideoId = mediaOf("facebook", "video/") || videoId;
    const fbImageId = mediaOf("facebook", "image/");

    const baseYt = { contains_synthetic_media: true, self_declared_made_for_kids: false, privacy: "public" };
    const checks = [];
    if (yt) {
      const common = { accountId: yt.id, preset: "short_video" as const, mediaIds: videoId ? [videoId] : [], caption: "Probe #test" };
      checks.push(await attempt("youtube_baseline_no_settings", () => resolveOpenPostCapabilities(common)));
      checks.push(await attempt("youtube_tags_array", () => resolveOpenPostCapabilities({ ...common, settings: { ...baseYt, tags: ["mikro beton", "zemin"] } })));
      checks.push(await attempt("youtube_tags_string", () => resolveOpenPostCapabilities({ ...common, settings: { ...baseYt, tags: "mikro beton,zemin" } })));
      checks.push(await attempt("youtube_bad_type_probe", () => resolveOpenPostCapabilities({ ...common, settings: { contains_synthetic_media: "evet" } })));
    }
    if (fb) {
      checks.push(await attempt("facebook_reel_share_to_feed", () =>
        resolveOpenPostCapabilities({ accountId: fb.id, preset: "short_video", mediaIds: fbVideoId ? [fbVideoId] : [], caption: "Probe", settings: { share_to_feed: true } })));
      checks.push(await attempt("facebook_photo_no_settings", () =>
        resolveOpenPostCapabilities({ accountId: fb.id, preset: "post", mediaIds: fbImageId ? [fbImageId] : [], caption: "Probe" })));
      checks.push(await attempt("facebook_photo_with_share_to_feed", () =>
        resolveOpenPostCapabilities({ accountId: fb.id, preset: "post", mediaIds: fbImageId ? [fbImageId] : [], caption: "Probe", settings: { share_to_feed: true } })));
    }

    return Response.json({
      ok: true,
      accounts: { youtube: Boolean(yt), facebook: Boolean(fb) },
      media: { video: Boolean(videoId), fbVideo: Boolean(fbVideoId), fbImage: Boolean(fbImageId) },
      checks,
    });
  } catch (error) {
    return Response.json({ ok: false, message: error instanceof Error ? error.message : String(error) }, { status: 502 });
  }
}
