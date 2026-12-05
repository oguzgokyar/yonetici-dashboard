import {
  normalizeHashtagList,
  normalizeSearchTagList,
  platformVisibleHashtagLimit,
  type SocialPlatform,
} from "./hashtag-policy.ts";

/**
 * Truncates text at word boundaries so words are never cut in half.
 * Cleans up dangling punctuation (commas, hyphens, colons) at the cut point.
 */
export function truncatePreservingWords(text: string, maxLength: number): string {
  const trimmed = (text || "").trim();
  if (!trimmed || trimmed.length <= maxLength) return trimmed;

  const slice = trimmed.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(" ");
  const candidate = lastSpace > maxLength * 0.4 ? slice.slice(0, lastSpace) : slice;

  return candidate.replace(/[\s\-_,:;.]+$/, "").trim();
}

/**
 * Formats and validates a YouTube Shorts video title.
 * - Extracts and normalizes any existing #Shorts / #shorts tag.
 * - Truncates base title at word boundary (default 55 chars) so title doesn't overflow mobile Shorts feed.
 * - Appends single canonical " #Shorts" tag (total length <= 65 chars).
 */
export function cleanYouTubeShortsTitle(rawTitle: string, maxTotalLength = 65): string {
  let clean = (rawTitle || "").trim();
  if (!clean) return "Video #Shorts";

  // Remove existing #Shorts (case-insensitive) from title to re-append canonically
  clean = clean.replace(/#shorts\b/gi, "").replace(/\s+/g, " ").trim();
  clean = clean.replace(/[\s\-_,:;.]+$/, "").trim();

  const maxBodyLength = Math.max(20, maxTotalLength - 9); // reserve room for " #Shorts"
  const body = truncatePreservingWords(clean, maxBodyLength);

  return body ? `${body} #Shorts` : "Video #Shorts";
}

/**
 * Formats a regular (long / standard) YouTube video title.
 * Max 75-80 chars, word-safe, never includes #Shorts.
 */
export function cleanYouTubeLongTitle(rawTitle: string, maxTotalLength = 80): string {
  let clean = (rawTitle || "").trim();
  if (!clean) return "Video Paylaşımı";
  clean = clean.replace(/#shorts\b/gi, "").replace(/\s+/g, " ").trim();
  return truncatePreservingWords(clean, maxTotalLength);
}

export type SanitizeHashtagsInput = {
  caption?: string;
  hashtags?: string | string[];
  platform?: SocialPlatform | string;
  title?: string;
  isShorts?: boolean;
};

export type SanitizeHashtagsResult = {
  cleanCaption: string;
  cleanHashtags: string;
  tags: string[];
  combinedFullCaption: string;
};

/**
 * Deduplicates and aligns hashtags and caption content:
 * 1. Finds all hashtags already present inside caption body (case-insensitive).
 * 2. Deduplicates incoming `hashtags` with TR locale awareness.
 * 3. Prevents any hashtag already embedded in the caption from being duplicated in `cleanHashtags`.
 * 4. Ensures #Shorts is never duplicated when already in title or caption.
 * 5. Enforces platform-specific visible limit (e.g. YouTube max 3, TikTok max 5).
 * 6. Generates clean backend search tags for YouTube.
 */
export function sanitizeAndDeduplicateHashtags(
  input: SanitizeHashtagsInput
): SanitizeHashtagsResult {
  const rawCaption = (input.caption || "").trim();
  const rawTitle = (input.title || "").trim();
  const platform = (input.platform || "instagram").toLowerCase() as SocialPlatform;
  const isYouTube = platform.includes("youtube");
  const isShorts = Boolean(
    input.isShorts ||
      (isYouTube && (rawTitle.toLowerCase().includes("#shorts") || rawCaption.toLowerCase().includes("#shorts")))
  );

  // 1. Collect all hashtags already embedded in caption body
  const captionEmbeddedMatches = rawCaption.match(/#[\p{L}\p{N}_-]+/gu) || [];
  const seenKeys = new Set<string>();

  for (const match of captionEmbeddedMatches) {
    const key = match.replace(/^#+/, "").toLocaleLowerCase("tr-TR");
    if (key) seenKeys.add(key);
  }

  // If title already has #shorts, do not duplicate it in extra hashtags
  if (rawTitle.toLowerCase().includes("#shorts")) {
    seenKeys.add("shorts");
  }

  // 2. Normalize and deduplicate incoming hashtags
  const incomingList = normalizeHashtagList(input.hashtags || []);
  const extraHashtags: string[] = [];

  for (const tag of incomingList) {
    const key = tag.replace(/^#+/, "").toLocaleLowerCase("tr-TR");
    if (!key || seenKeys.has(key)) continue;

    // Filter out platform-specific spam / foreign tags
    if (isYouTube && key === "shorts" && isShorts) {
      // Allow only if not seen
    }
    seenKeys.add(key);
    extraHashtags.push(tag);
  }

  // 3. Enforce platform-specific visible limits
  const visibleLimit =
    platform === "youtube"
      ? 3
      : platform === "tiktok"
      ? 5
      : platform === "facebook"
      ? 3
      : platform === "twitter"
      ? 2
      : platformVisibleHashtagLimit(platform) || 15;

  const totalAllowed = Math.max(1, visibleLimit - captionEmbeddedMatches.length);
  const slicedExtra = extraHashtags.slice(0, Math.max(0, totalAllowed));
  const cleanHashtags = slicedExtra.join(" ");

  // 4. Combined full caption
  let combinedFullCaption = rawCaption;
  if (cleanHashtags) {
    combinedFullCaption = rawCaption ? `${rawCaption}\n\n${cleanHashtags}` : cleanHashtags;
  }

  // 5. YouTube search tags (10-15 clean search tags)
  const allTagCandidates: string[] = [];
  // Derive tags from embedded + extra hashtags
  for (const tag of [...captionEmbeddedMatches, ...slicedExtra]) {
    const cleanWord = tag.replace(/^#+/, "").trim();
    if (cleanWord.length >= 2) allTagCandidates.push(cleanWord);
  }
  const tags = normalizeSearchTagList(allTagCandidates).slice(0, 15);

  return {
    cleanCaption: rawCaption,
    cleanHashtags,
    tags,
    combinedFullCaption,
  };
}
