import type { YouTubePostSettings } from "./platform-settings.ts";

/** formatYouTubeTags ile aynı kural: `#` temizle, tr-TR küçük harf tekilleştir, 30 karakter, en fazla 15. */
function normalizeYouTubeTags(raw: YouTubePostSettings["tags"]): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of raw) {
    const val = (typeof t === "string" ? t : String(t?.value || "")).trim().replace(/^#+/, "").trim();
    if (!val) continue;
    const key = val.toLocaleLowerCase("tr-TR");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val.slice(0, 30));
    if (out.length >= 15) break;
  }
  return out;
}

/**
 * OpenPost rendition `settings` değerlerini platform başına üretir.
 * Anahtarlar OpenPost /capabilities çıktısındaki adlarla birebir aynıdır
 * (youtube.short/video: privacy, tags, self_declared_made_for_kids, contains_synthetic_media;
 *  facebook.reel: share_to_feed). Instagram ve TikTok için bilinçli olarak boş döner.
 */
export type DestinationInput = {
  platform: string;
  postType?: "post" | "reel" | "story" | "short_video" | "video";
  youtubeSettings?: YouTubePostSettings;
  isAiGenerated?: boolean;
  facebookShareToFeed?: boolean;
};

export function buildDestinationSettings(input: DestinationInput): Record<string, unknown> {
  const platform = input.platform.toLowerCase();

  if (platform.includes("youtube")) {
    const yt = input.youtubeSettings;
    const tags = normalizeYouTubeTags(yt?.tags);
    return {
      ...(yt?.type ? { privacy: yt.type } : {}),
      ...(yt?.selfDeclaredMadeForKids ? { self_declared_made_for_kids: yt.selfDeclaredMadeForKids === "yes" } : {}),
      ...(input.isAiGenerated !== undefined ? { contains_synthetic_media: input.isAiGenerated } : {}),
      ...(tags.length ? { tags } : {}),
    };
  }

  if (platform.includes("facebook") && (input.postType === "reel" || input.postType === "short_video")) {
    return { share_to_feed: input.facebookShareToFeed ?? true };
  }

  return {};
}

/** Yalnız OpenPost'un bu çıktı profili için ilan ettiği ayar anahtarlarını bırakır. */
export function keepDeclaredSettings(
  settings: Record<string, unknown>,
  declared: Array<{ key: string; output_profiles?: string[] | null }> | null | undefined,
  profile: string
): Record<string, unknown> {
  const allowed = new Set(
    (declared ?? []).filter((s) => !s.output_profiles?.length || s.output_profiles.includes(profile)).map((s) => s.key)
  );
  return Object.fromEntries(Object.entries(settings).filter(([key]) => allowed.has(key)));
}
