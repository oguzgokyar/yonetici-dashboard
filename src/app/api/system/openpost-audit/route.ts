import { getOpenPostPublication, listOpenPostPublications } from "@/lib/server/openpost-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Salt-okur OpenPost biçim denetimi (oturum korumalı; middleware).
 * Son yayınların platform hedeflerinin gerçekte hangi biçimle (output_profile) gönderildiğini,
 * ayarlarını ve medyanın herkese açık erişilebilirliğini gösterir. Hiçbir yazma işlemi yapmaz,
 * token veya secret döndürmez.
 *
 * GET /api/system/openpost-audit?platform=facebook&limit=10&bucket=published
 */
type MediaInfo = {
  id?: string; mime_type?: string; width?: number; height?: number; duration_ms?: number; aspect_ratio?: string;
  public_url_ready?: boolean; public_url_status?: string; public_url_error?: string;
};
type RawRendition = {
  social_account_id?: string; platform?: string; status?: string; output_profile?: string; profile?: string;
  format_locked?: boolean; settings?: Record<string, unknown>; error_code?: string; error_message?: string;
  external_url?: string; media?: MediaInfo[];
};
type RawPublication = {
  id: string; title?: string; status: string; creation_preset?: string; scheduled_at?: string | null;
  updated_at?: string; created_at?: string; media?: MediaInfo[]; renditions?: RawRendition[];
};

const BUCKETS = new Set(["published", "failed", "scheduled", "draft"]);

type AuditItem = {
  publicationId: string; title: string; publicationStatus: string; creationPreset: string | null;
  scheduledAt: string | null; updatedAt: string | null; renditionStatus: string | null; outputProfile: string | null;
  profile: string | null; formatLocked: boolean | null; settings: Record<string, unknown>; errorCode: string | null;
  errorMessage: string | null; externalUrl: string | null; media: Array<ReturnType<typeof pickMedia>>;
};

const pickMedia = (m: MediaInfo) => ({
  mime: m.mime_type ?? null,
  width: m.width ?? null,
  height: m.height ?? null,
  durationSec: typeof m.duration_ms === "number" ? Math.round(m.duration_ms / 100) / 10 : null,
  aspect: m.aspect_ratio ?? null,
  publicUrlReady: m.public_url_ready ?? null,
  publicUrlStatus: m.public_url_status ?? null,
  publicUrlError: m.public_url_error ?? null,
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const platform = (url.searchParams.get("platform") || "facebook").trim().toLowerCase();
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 10, 1), 25);
  const bucketParam = url.searchParams.get("bucket") || "published,failed";
  const buckets = bucketParam.split(",").map((b) => b.trim()).filter((b) => BUCKETS.has(b)) as Array<
    "published" | "failed" | "scheduled" | "draft"
  >;

  try {
    const listed = (await Promise.all(buckets.map((b) => listOpenPostPublications(b, 200)))).flat() as unknown as RawPublication[];
    const sorted = listed.sort((a, b) =>
      String(b.updated_at || b.created_at || "").localeCompare(String(a.updated_at || a.created_at || ""))
    );
    const matches = (p: RawPublication) => p.renditions?.some((r) => (r.platform || "").toLowerCase() === platform);

    // Liste özetinde rendition yoksa ayrıntıyı tek tek oku (en fazla 60 istek).
    const selected: RawPublication[] = [];
    let fetched = 0;
    for (const summary of sorted) {
      if (selected.length >= limit || fetched >= 60) break;
      let pub: RawPublication = summary;
      if (!summary.renditions?.length || matches(summary)) {
        fetched++;
        pub = ((await getOpenPostPublication(summary.id)) as unknown as RawPublication | null) ?? summary;
      }
      if (matches(pub)) selected.push(pub);
    }

    const items: AuditItem[] = [];
    for (const full of selected) {
      const pubMedia = full.media ?? [];
      for (const r of full.renditions ?? []) {
        if ((r.platform || "").toLowerCase() !== platform) continue;
        const media = r.media?.length ? r.media : pubMedia;
        items.push({
          publicationId: full.id,
          title: full.title ?? "",
          publicationStatus: full.status,
          creationPreset: full.creation_preset ?? null,
          scheduledAt: full.scheduled_at ?? null,
          updatedAt: full.updated_at ?? null,
          renditionStatus: r.status ?? null,
          outputProfile: r.output_profile ?? null,
          profile: r.profile ?? null,
          formatLocked: r.format_locked ?? null,
          settings: r.settings ?? {},
          errorCode: r.error_code ?? null,
          errorMessage: r.error_message ?? null,
          externalUrl: r.external_url ?? null,
          media: media.map(pickMedia),
        });
      }
    }

    const count = (key: (i: AuditItem) => string) =>
      items.reduce<Record<string, number>>((acc, i) => ((acc[key(i)] = (acc[key(i)] || 0) + 1), acc), {});

    return Response.json({
      ok: true,
      platform,
      buckets,
      checked: items.length,
      summary: {
        byOutputProfile: count((i) => i.outputProfile || "(yok)"),
        byStatus: count((i) => i.renditionStatus || "(yok)"),
        shareToFeedSet: items.filter((i) => "share_to_feed" in i.settings).length,
        mediaNotPublic: items.filter((i) => i.media.some((m) => m.publicUrlReady === false)).length,
      },
      items,
    });
  } catch (error) {
    return Response.json(
      { ok: false, message: error instanceof Error ? error.message : "OpenPost denetimi yapılamadı." },
      { status: 502 }
    );
  }
}
