import type { MusicSelection } from "../music-discovery.ts";
import type {
  StockCaptionColor,
  StockCaptionPosition,
  StockCaptionStyle,
  StockTtsVoice,
} from "../subtitle-timing.ts";

export type VideoAspectRatio = "9:16" | "16:9" | "1:1";

export type VideoLogoPosition =
  | "top_left"
  | "top_right"
  | "bottom_left"
  | "bottom_right"
  | "bottom_center"
  | "none";

export type VideoBrandNameLayout = "row" | "stack";

export type RssHeadlineMode = "auto" | "video_card" | "scene_badges" | "none";

export type SharedTtsEmotion =
  | "urgent"
  | "serious"
  | "calm"
  | "warm_storyteller"
  | "dramatic"
  | "mysterious"
  | "excited";

export type SharedTtsSpeed = 0.9 | 1.0 | 1.15;

export interface SharedVideoTextStyle {
  headline: string;
  subtitle: string;
  headlineColor: string;
  subtitleColor: string;
  headlineFontSize: number;
  subtitleFontSize: number;
  headlineBgColor: string;
  accentColor: string;
  rssHeadlineMode?: RssHeadlineMode;
}

export interface SharedVideoBrandBadge {
  logoUrl: string;
  logoPosition: VideoLogoPosition;
  logoSize: number;
  showBrandName: boolean;
  brandNameText: string;
  brandNameLayout: VideoBrandNameLayout;
  brandNameColor: string;
}

export interface SharedVideoSubtitleConfig {
  enabled: boolean;
  text?: string;
  style: StockCaptionStyle;
  color: StockCaptionColor;
  position: StockCaptionPosition;
  fontSize: number;
  wordsPerLine: number;
  uppercase: boolean;
}

export interface SharedVideoAudioMix {
  ttsVoice: StockTtsVoice;
  ttsSpeed: SharedTtsSpeed;
  ttsEmotion: SharedTtsEmotion | "auto";
  voiceVolume: number;
  voiceDelaySeconds: number;
  musicTrack: string;
  musicSelection?: MusicSelection | null;
  musicVolume: number;
  autoDucking: boolean;
}

export interface SharedVideoEditingConfig {
  textStyle: SharedVideoTextStyle;
  brandBadge: SharedVideoBrandBadge;
  subtitles: SharedVideoSubtitleConfig;
  audioMix: SharedVideoAudioMix;
  outroId: string;
}

export interface LegacyRssAudioSettingsInput {
  voiceActor?: string;
  voiceSpeed?: number;
  voiceEmotion?: string;
  captionStyle?: string;
  captionColor?: string;
  includeMusic?: boolean;
  musicMood?: string;
  musicDucking?: string;
}

export function createDefaultSharedVideoEditingConfig(
  overrides?: Partial<SharedVideoEditingConfig>
): SharedVideoEditingConfig {
  return {
    textStyle: {
      headline: "",
      subtitle: "",
      headlineColor: "#ffffff",
      subtitleColor: "#cbd5e1",
      headlineFontSize: 34,
      subtitleFontSize: 20,
      headlineBgColor: "rgba(10, 12, 20, 0.82)",
      accentColor: "#6d5dfc",
      rssHeadlineMode: "auto",
      ...(overrides?.textStyle || {}),
    },
    brandBadge: {
      logoUrl: "",
      logoPosition: "top_right",
      logoSize: 130,
      showBrandName: false,
      brandNameText: "",
      brandNameLayout: "row",
      brandNameColor: "#ffffff",
      ...(overrides?.brandBadge || {}),
    },
    subtitles: {
      enabled: true,
      style: "reels_pop",
      color: "yellow",
      position: "bottom",
      fontSize: 56,
      wordsPerLine: 3,
      uppercase: true,
      ...(overrides?.subtitles || {}),
    },
    audioMix: {
      ttsVoice: "Kore",
      ttsSpeed: 1.0,
      ttsEmotion: "auto",
      voiceVolume: 1.0,
      voiceDelaySeconds: 0,
      musicTrack: "/audio/ambient_track.mp3",
      musicSelection: null,
      musicVolume: 0.4,
      autoDucking: true,
      ...(overrides?.audioMix || {}),
    },
    outroId: overrides?.outroId || "",
  };
}
