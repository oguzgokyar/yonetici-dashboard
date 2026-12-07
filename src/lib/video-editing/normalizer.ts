import type {
  StockCaptionColor,
  StockCaptionPosition,
  StockCaptionStyle,
  StockTtsVoice,
} from "../subtitle-timing.ts";
import {
  createDefaultSharedVideoEditingConfig,
  type LegacyRssAudioSettingsInput,
  type SharedTtsEmotion,
  type SharedTtsSpeed,
  type SharedVideoEditingConfig,
  type VideoAspectRatio,
  type VideoBrandNameLayout,
  type VideoLogoPosition,
} from "./types.ts";

export function resolveVideoDimensions(aspectRatio: VideoAspectRatio | string | undefined): {
  width: number;
  height: number;
} {
  if (aspectRatio === "16:9") return { width: 1920, height: 1080 };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

export const LEGACY_RSS_CAPTION_MAP: Record<string, StockCaptionStyle> = {
  tiktok_pop: "reels_pop",
  bold_box: "bold_headline_bar",
  cinema_clean: "editorial_clean",
  reels_pop: "reels_pop",
  glass_pill: "glass_pill",
  karaoke_glow: "karaoke_glow",
  editorial_clean: "editorial_clean",
  bold_headline_bar: "bold_headline_bar",
  off: "off",
};

const VALID_CAPTION_COLORS = new Set<StockCaptionColor>([
  "yellow",
  "green",
  "cyan",
  "white",
  "brand",
]);

const VALID_CAPTION_POSITIONS = new Set<StockCaptionPosition>([
  "bottom",
  "mid_low",
  "center",
  "top_mid",
]);

const VALID_LOGO_POSITIONS = new Set<VideoLogoPosition>([
  "top_left",
  "top_right",
  "bottom_left",
  "bottom_right",
  "bottom_center",
  "none",
]);

const VALID_TTS_VOICES = new Set<StockTtsVoice>([
  "Kore",
  "Aoede",
  "Puck",
  "Charon",
  "Fenrir",
  "random",
]);

const VALID_EMOTIONS = new Set<SharedTtsEmotion | "auto">([
  "auto",
  "urgent",
  "serious",
  "calm",
  "warm_storyteller",
  "dramatic",
  "mysterious",
  "excited",
]);

function normalizeSpeed(val: number | undefined): SharedTtsSpeed {
  if (val === 0.9 || val === 1.15) return val;
  return 1.0;
}

function duckingDbToMusicVolume(ducking: string | undefined): number {
  if (ducking === "-24dB") return 0.22;
  if (ducking === "-12dB") return 0.5;
  return 0.35;
}

export function normalizeLegacyRssEditingConfig(
  legacy?: LegacyRssAudioSettingsInput | null,
  explicit?: Partial<SharedVideoEditingConfig> | null
): SharedVideoEditingConfig {
  const defaults = createDefaultSharedVideoEditingConfig();

  const rawCaptionStyle = explicit?.subtitles?.style ?? legacy?.captionStyle ?? defaults.subtitles.style;
  const captionStyle = LEGACY_RSS_CAPTION_MAP[rawCaptionStyle] || "reels_pop";

  const rawCaptionColor = explicit?.subtitles?.color ?? legacy?.captionColor ?? defaults.subtitles.color;
  const captionColor: StockCaptionColor = VALID_CAPTION_COLORS.has(rawCaptionColor as StockCaptionColor)
    ? (rawCaptionColor as StockCaptionColor)
    : "yellow";

  const rawCaptionPosition = explicit?.subtitles?.position ?? defaults.subtitles.position;
  const captionPosition: StockCaptionPosition = VALID_CAPTION_POSITIONS.has(
    rawCaptionPosition as StockCaptionPosition
  )
    ? (rawCaptionPosition as StockCaptionPosition)
    : "bottom";

  const rawLogoPos = explicit?.brandBadge?.logoPosition ?? defaults.brandBadge.logoPosition;
  const logoPosition: VideoLogoPosition = VALID_LOGO_POSITIONS.has(rawLogoPos as VideoLogoPosition)
    ? (rawLogoPos as VideoLogoPosition)
    : "top_right";

  const rawBrandLayout: VideoBrandNameLayout =
    explicit?.brandBadge?.brandNameLayout === "stack" ? "stack" : "row";

  const rawVoice = explicit?.audioMix?.ttsVoice ?? legacy?.voiceActor ?? defaults.audioMix.ttsVoice;
  const ttsVoice: StockTtsVoice = VALID_TTS_VOICES.has(rawVoice as StockTtsVoice)
    ? (rawVoice as StockTtsVoice)
    : "Kore";

  const rawEmotion = explicit?.audioMix?.ttsEmotion ?? legacy?.voiceEmotion ?? defaults.audioMix.ttsEmotion;
  const ttsEmotion: SharedTtsEmotion | "auto" = VALID_EMOTIONS.has(rawEmotion as SharedTtsEmotion | "auto")
    ? (rawEmotion as SharedTtsEmotion | "auto")
    : "auto";

  const ttsSpeed = normalizeSpeed(explicit?.audioMix?.ttsSpeed ?? legacy?.voiceSpeed);

  const includeMusic =
    explicit?.audioMix?.musicSelection
      ? true
      : explicit?.audioMix?.musicTrack !== undefined
        ? explicit.audioMix.musicTrack !== "none"
        : legacy?.includeMusic !== false;

  const musicTrack = !includeMusic
    ? "none"
    : explicit?.audioMix?.musicTrack || defaults.audioMix.musicTrack;

  const musicVolume = !includeMusic
    ? 0
    : typeof explicit?.audioMix?.musicVolume === "number"
      ? Math.max(0, Math.min(1, explicit.audioMix.musicVolume))
      : legacy?.musicDucking
        ? duckingDbToMusicVolume(legacy.musicDucking)
        : defaults.audioMix.musicVolume;

  return {
    textStyle: {
      ...defaults.textStyle,
      ...(explicit?.textStyle || {}),
      headlineFontSize: Math.max(
        18,
        Math.min(64, Math.round(explicit?.textStyle?.headlineFontSize ?? defaults.textStyle.headlineFontSize))
      ),
      subtitleFontSize: Math.max(
        12,
        Math.min(40, Math.round(explicit?.textStyle?.subtitleFontSize ?? defaults.textStyle.subtitleFontSize))
      ),
    },
    brandBadge: {
      ...defaults.brandBadge,
      ...(explicit?.brandBadge || {}),
      logoPosition,
      logoSize: Math.max(60, Math.min(240, Math.round(explicit?.brandBadge?.logoSize ?? defaults.brandBadge.logoSize))),
      brandNameLayout: rawBrandLayout,
    },
    subtitles: {
      ...defaults.subtitles,
      ...(explicit?.subtitles || {}),
      enabled: captionStyle !== "off" && explicit?.subtitles?.enabled !== false,
      style: captionStyle,
      color: captionColor,
      position: captionPosition,
      fontSize: Math.max(
        28,
        Math.min(84, Math.round(explicit?.subtitles?.fontSize ?? defaults.subtitles.fontSize))
      ),
      wordsPerLine: Math.max(
        1,
        Math.min(6, Math.round(explicit?.subtitles?.wordsPerLine ?? defaults.subtitles.wordsPerLine))
      ),
      uppercase: explicit?.subtitles?.uppercase !== false,
    },
    audioMix: {
      ...defaults.audioMix,
      ...(explicit?.audioMix || {}),
      ttsVoice,
      ttsSpeed,
      ttsEmotion,
      voiceVolume:
        typeof explicit?.audioMix?.voiceVolume === "number"
          ? Math.max(0, Math.min(2, explicit.audioMix.voiceVolume))
          : defaults.audioMix.voiceVolume,
      voiceDelaySeconds:
        typeof explicit?.audioMix?.voiceDelaySeconds === "number"
          ? Math.max(0, Math.min(5, explicit.audioMix.voiceDelaySeconds))
          : defaults.audioMix.voiceDelaySeconds,
      musicTrack,
      musicSelection: includeMusic ? (explicit?.audioMix?.musicSelection ?? null) : null,
      musicVolume,
      autoDucking: explicit?.audioMix?.autoDucking ?? true,
    },
    outroId: (explicit?.outroId || "").trim(),
  };
}
