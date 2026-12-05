import {
  cleanYouTubeShortsTitle,
  cleanYouTubeLongTitle,
  truncatePreservingWords,
} from "./publishing-sanitizer";

export type YouTubeTagObject = {
  value: string;
  label: string;
};

export type YouTubePostSettings = {
  title: string;                              // Required, 2-100 chars
  type: "public" | "unlisted" | "private";
  selfDeclaredMadeForKids?: "yes" | "no";
  tags?: Array<string | YouTubeTagObject>;    // Postiz requires [{ value, label }]
};

export type TikTokPostSettings = {
  title?: string;
  content_posting_method?: "DIRECT_POST" | "UPLOAD";
  privacy_level?: "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";
  comment?: boolean;
  duet?: boolean;
  stitch?: boolean;
  autoAddMusic?: "yes" | "no";
  brand_content_toggle?: boolean;
  brand_organic_toggle?: boolean;
  video_made_with_ai?: boolean;
};

export type PlatformSettingsParams = {
  platformIdentifier?: string;
  caption: string;
  postType?: "post" | "reel" | "story";
  youtubeSettings?: YouTubePostSettings;
  tiktokSettings?: TikTokPostSettings;
  videoDurationSeconds?: number;
  videoAspectRatio?: "9:16" | "16:9" | "1:1" | "4:5";
  isAiGenerated?: boolean;
  relatedVideoUrl?: string;
};

/**
 * Detects if a video should be published as YouTube Shorts.
 * Criteria: reel postType OR (9:16 aspect ratio AND duration <= 60 seconds).
 */
export function isYouTubeShorts(
  params: Pick<PlatformSettingsParams, "videoDurationSeconds" | "videoAspectRatio" | "postType">
): boolean {
  if (params.postType === "reel") return true;
  return params.videoAspectRatio === "9:16" && (params.videoDurationSeconds ?? 999) <= 60;
}

/**
 * Normalizes YouTube tags into Postiz's expected [{ value, label }] format.
 * Strips leading '#' hashes, trims whitespace, deduplicates, and limits to 15 tags.
 */
export function formatYouTubeTags(rawTags?: Array<string | YouTubeTagObject>): YouTubeTagObject[] {
  if (!Array.isArray(rawTags) || rawTags.length === 0) return [];

  const seen = new Set<string>();
  const result: YouTubeTagObject[] = [];

  for (const t of rawTags) {
    let val = "";
    let lbl = "";
    if (typeof t === "string") {
      val = t.trim().replace(/^#+/, "").trim();
      lbl = val;
    } else if (t && typeof t === "object") {
      val = String(t.value || "").trim().replace(/^#+/, "").trim();
      lbl = String(t.label || val).trim().replace(/^#+/, "").trim();
    }
    if (!val) continue;

    const lower = val.toLocaleLowerCase("tr-TR");
    if (seen.has(lower)) continue;
    seen.add(lower);

    const cleanVal = val.slice(0, 30);
    const cleanLbl = lbl.slice(0, 30);
    result.push({ value: cleanVal, label: cleanLbl });
    if (result.length >= 15) break;
  }

  return result;
}

/**
 * Builds platform-specific settings for a Postiz post based on the platform identifier.
 */
export function buildPlatformSettings(params: PlatformSettingsParams): Record<string, unknown> {
  const platform = (params.platformIdentifier || "instagram").toLowerCase();

  if (platform.includes("youtube")) {
    const isShorts = isYouTubeShorts(params);
    let title = params.youtubeSettings?.title?.trim() || "";
    if (!title) {
      const rawFallback = params.caption ? params.caption.split("\n")[0].trim() : "";
      title = rawFallback || "Video";
    }
    const finalTitle = isShorts
      ? cleanYouTubeShortsTitle(title, 65)
      : cleanYouTubeLongTitle(title, 80);
    const formattedTags = formatYouTubeTags(params.youtubeSettings?.tags);

    return {
      __type: "youtube",
      title: finalTitle,
      type: params.youtubeSettings?.type || "public",
      selfDeclaredMadeForKids: params.youtubeSettings?.selfDeclaredMadeForKids || "no",
      ...(isShorts && { shorts: true }),
      tags: formattedTags,
    };
  }

  if (platform.includes("tiktok")) {
    const rawTitle =
      params.tiktokSettings?.title ||
      (params.caption ? params.caption.split("\n")[0].trim() : undefined);
    const title = rawTitle ? truncatePreservingWords(rawTitle, 80) : undefined;

    const isAi = params.tiktokSettings?.video_made_with_ai ?? params.isAiGenerated ?? true;

    return {
      __type: "tiktok",
      ...(title ? { title } : {}),
      content_posting_method: params.tiktokSettings?.content_posting_method || "DIRECT_POST",
      privacy_level: params.tiktokSettings?.privacy_level || "SELF_ONLY",
      comment: params.tiktokSettings?.comment ?? true,
      duet: params.tiktokSettings?.duet ?? true,
      stitch: params.tiktokSettings?.stitch ?? true,
      autoAddMusic: params.tiktokSettings?.autoAddMusic || "no",
      brand_content_toggle: params.tiktokSettings?.brand_content_toggle ?? false,
      brand_organic_toggle: params.tiktokSettings?.brand_organic_toggle ?? false,
      video_made_with_ai: isAi,
    };
  }

  if (platform.includes("x") || platform.includes("twitter")) {
    return {
      __type: "x",
      who_can_reply_post: "everyone",
      made_with_ai: params.isAiGenerated ?? true,
    };
  }

  // Instagram / Instagram Standalone (default)
  const postizPostType = params.postType === "story" ? "story" : "post";
  return {
    post_type: postizPostType,
    ...(params.isAiGenerated !== undefined ? { is_ai_generated: params.isAiGenerated } : {}),
  };
}

/**
 * Auto-appends #Shorts to caption for YouTube Shorts videos if not already present,
 * and appends AI disclosure or related video link if configured.
 */
export function buildCaption(params: PlatformSettingsParams): string {
  const platform = (params.platformIdentifier || "instagram").toLowerCase();
  let caption = params.caption;

  if (platform.includes("youtube") && isYouTubeShorts(params)) {
    const hasShorts = caption.toLowerCase().includes("#shorts");
    const hasShortsInTitle = (params.youtubeSettings?.title || "").toLowerCase().includes("#shorts");
    if (!hasShorts && !hasShortsInTitle) {
      caption = `${caption}\n\n#Shorts`;
    }
    if (params.isAiGenerated && !caption.toLowerCase().includes("#madewithai") && !caption.toLowerCase().includes("#yapayzeka")) {
      caption = `${caption} #MadeWithAI`;
    }
  }

  if (params.relatedVideoUrl && params.relatedVideoUrl.trim()) {
    const cleanUrl = params.relatedVideoUrl.trim();
    if (!caption.includes(cleanUrl)) {
      caption = `${caption}\n\n👉 İlgili Video: ${cleanUrl}`;
    }
  }

  return caption;
}
