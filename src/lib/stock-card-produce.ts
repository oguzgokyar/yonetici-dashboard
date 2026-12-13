import type { MusicSelection } from "./music-discovery";
import type {
  StockCaptionColor,
  StockCaptionPosition,
  StockCaptionStyle,
  StockEngagementGoal,
  StockHookFormula,
  StockTtsVoice,
  StockVoiceDurationPolicy,
} from "./subtitle-timing";

export interface StockCardProduceStudioState {
  selectedVideoId: string;
  frameStyle: string;
  headline: string;
  subtitle: string;
  headlineColor: string;
  subtitleColor: string;
  headlineFontSize: number;
  subtitleFontSize: number;
  headlineBgColor: string;
  accentColor: string;
  logoUrl: string;
  logoPosition: "top_left" | "top_right" | "bottom_left" | "bottom_right" | "bottom_center" | "none";
  logoSize: number;
  showBrandName: boolean;
  brandNameText: string;
  brandNameLayout: "row" | "stack";
  brandNameColor: string;
  customOverlayId?: string;
  outroId?: string;
  musicTrack?: string;
  musicSelection?: MusicSelection | null;
  originalVolume: number;
  musicVolume: number;
  flipHorizontal?: boolean;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  maxDurationSeconds?: number;
  voiceoverId?: string;
  voiceoverText?: string;
  ttsVoice: StockTtsVoice;
  ttsVoiceUsed?: string;
  ttsEmotion: string;
  ttsSpeed: number;
  voiceVolume: number;
  voiceDelaySeconds: number;
  voiceDurationPolicy: StockVoiceDurationPolicy;
  autoDucking: boolean;
  patternInterruptZoom: boolean;
  subtitleConfig: {
    enabled: boolean;
    text?: string;
    style: StockCaptionStyle;
    color: StockCaptionColor;
    position: StockCaptionPosition;
    fontSize: number;
    wordsPerLine: number;
    uppercase: boolean;
  };
  socialCaption?: string;
  socialHashtags?: string[];
  includeBrandCta: boolean;
  aiToneStyle: string;
  engagementGoal: StockEngagementGoal;
  hookFormula: StockHookFormula;
  commentTriggerEnabled: boolean;
  useVisionAnalysis: boolean;
  aiTopicHint?: string;
}

export interface StockPinnedSettingsSnapshot {
  flipHorizontal?: boolean;
  frameStyle?: string;
  headlineColor?: string;
  subtitleColor?: string;
  headlineFontSize?: number;
  subtitleFontSize?: number;
  headlineBgColor?: string;
  logoPosition?: "top_left" | "top_right" | "bottom_left" | "bottom_right" | "bottom_center" | "none";
  logoSize?: number;
  showBrandName?: boolean;
  brandNameText?: string;
  brandNameLayout?: "row" | "stack";
  brandNameColor?: string;
  selectedOverlayId?: string;
  musicTrack?: string;
  originalVolume?: number;
  musicVolume?: number;
  selectedOutroId?: string;
  ttsVoice?: StockTtsVoice;
  ttsSpeed?: number;
  ttsEmotion?: string;
  voiceVolume?: number;
  voiceDelaySeconds?: number;
  autoDucking?: boolean;
  voiceDurationPolicy?: StockVoiceDurationPolicy;
  captionStyle?: StockCaptionStyle;
  captionColor?: StockCaptionColor;
  captionPosition?: StockCaptionPosition;
  captionFontSize?: number;
  captionWordsPerLine?: number;
  captionUppercase?: boolean;
  includeBrandCta?: boolean;
  aiToneStyle?: string;
  useVisionAnalysis?: boolean;
  engagementGoal?: StockEngagementGoal;
  hookFormula?: StockHookFormula;
  commentTriggerEnabled?: boolean;
  patternInterruptZoom?: boolean;
}

export function buildStockCardAiProducePayload(
  targetVideoId: string,
  state: StockCardProduceStudioState,
  pinnedSettings?: StockPinnedSettingsSnapshot | null
) {
  const isCurrent = Boolean(state.selectedVideoId && state.selectedVideoId === targetVideoId);
  const p = pinnedSettings || undefined;
  const resolvedMusicTrack = p?.musicTrack !== undefined ? p.musicTrack : state.musicTrack;
  const hasMusic = Boolean(state.musicSelection || (resolvedMusicTrack && resolvedMusicTrack !== "none"));
  const resolvedCaptionStyle = p?.captionStyle ?? state.subtitleConfig.style;

  return {
    async: true as const,
    usePinnedSettings: true as const,
    stockVideoId: targetVideoId,
    frameStyle: p?.frameStyle ?? state.frameStyle,
    headline: isCurrent && state.headline.trim() ? state.headline.trim() : undefined,
    subtitle: isCurrent && state.subtitle.trim() ? state.subtitle.trim() : undefined,
    headlineColor: p?.headlineColor ?? state.headlineColor,
    subtitleColor: p?.subtitleColor ?? state.subtitleColor,
    headlineFontSize: p?.headlineFontSize ?? state.headlineFontSize,
    subtitleFontSize: p?.subtitleFontSize ?? state.subtitleFontSize,
    headlineBgColor: p?.headlineBgColor ?? state.headlineBgColor,
    accentColor: state.accentColor,
    logoUrl: state.logoUrl,
    logoPosition: p?.logoPosition ?? state.logoPosition,
    logoSize: p?.logoSize ?? state.logoSize,
    showBrandName: p?.showBrandName ?? state.showBrandName,
    brandNameText: p?.brandNameText ?? state.brandNameText,
    brandNameLayout: p?.brandNameLayout ?? state.brandNameLayout,
    brandNameColor: p?.brandNameColor ?? state.brandNameColor,
    customOverlayId: (p?.selectedOverlayId !== undefined ? p.selectedOverlayId : state.customOverlayId) || undefined,
    outroId: (p?.selectedOutroId !== undefined ? p.selectedOutroId : state.outroId) || undefined,
    musicTrack: resolvedMusicTrack && resolvedMusicTrack !== "none" ? resolvedMusicTrack : undefined,
    musicSelection: state.musicSelection || undefined,
    originalVolume: p?.originalVolume ?? state.originalVolume,
    musicVolume: hasMusic ? (p?.musicVolume ?? state.musicVolume) : 0,
    flipHorizontal: p?.flipHorizontal ?? (isCurrent && state.flipHorizontal === true),
    trimStartSeconds: isCurrent ? state.trimStartSeconds || 0 : 0,
    trimEndSeconds: isCurrent ? state.trimEndSeconds || 0 : 0,
    maxDurationSeconds: isCurrent ? state.maxDurationSeconds : undefined,
    voiceoverId: isCurrent ? state.voiceoverId || undefined : undefined,
    voiceoverText: isCurrent && state.voiceoverText?.trim() ? state.voiceoverText.trim() : undefined,
    ttsVoice: p?.ttsVoice ?? state.ttsVoice,
    ttsVoiceUsed: isCurrent ? state.ttsVoiceUsed || undefined : undefined,
    ttsEmotion: p?.ttsEmotion ?? state.ttsEmotion,
    ttsSpeed: p?.ttsSpeed ?? state.ttsSpeed,
    voiceVolume: p?.voiceVolume ?? state.voiceVolume,
    voiceDelaySeconds: p?.voiceDelaySeconds ?? state.voiceDelaySeconds,
    voiceDurationPolicy: p?.voiceDurationPolicy ?? state.voiceDurationPolicy,
    autoDucking: p?.autoDucking ?? state.autoDucking,
    patternInterruptZoom: p?.patternInterruptZoom ?? state.patternInterruptZoom,
    subtitleConfig: {
      enabled: resolvedCaptionStyle !== "off",
      text: isCurrent && state.subtitleConfig.text?.trim() ? state.subtitleConfig.text.trim() : undefined,
      style: resolvedCaptionStyle,
      color: p?.captionColor ?? state.subtitleConfig.color,
      position: p?.captionPosition ?? state.subtitleConfig.position,
      fontSize: p?.captionFontSize ?? state.subtitleConfig.fontSize,
      wordsPerLine: p?.captionWordsPerLine ?? state.subtitleConfig.wordsPerLine,
      uppercase: p?.captionUppercase ?? state.subtitleConfig.uppercase,
    },
    socialCaption: isCurrent && state.socialCaption?.trim() ? state.socialCaption.trim() : undefined,
    socialHashtags: isCurrent && state.socialHashtags?.length ? state.socialHashtags : undefined,
    autoAiScript: true,
    autoHookHeadline: true,
    autoSocialCaption: true,
    includeBrandCta: p?.includeBrandCta ?? state.includeBrandCta,
    aiToneStyle: p?.aiToneStyle ?? state.aiToneStyle,
    engagementGoal: p?.engagementGoal ?? state.engagementGoal,
    hookFormula: p?.hookFormula ?? state.hookFormula,
    commentTriggerEnabled: p?.commentTriggerEnabled ?? state.commentTriggerEnabled,
    useVisionAnalysis: p?.useVisionAnalysis ?? state.useVisionAnalysis,
    aiTopicHint: isCurrent && state.aiTopicHint?.trim() ? state.aiTopicHint.trim() : undefined,
  };
}
