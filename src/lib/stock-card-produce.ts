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

export function buildStockCardAiProducePayload(
  targetVideoId: string,
  state: StockCardProduceStudioState
) {
  const isCurrent = Boolean(state.selectedVideoId && state.selectedVideoId === targetVideoId);
  const hasMusic = Boolean(state.musicSelection || (state.musicTrack && state.musicTrack !== "none"));

  return {
    async: true as const,
    stockVideoId: targetVideoId,
    frameStyle: state.frameStyle,
    headline: isCurrent && state.headline.trim() ? state.headline.trim() : undefined,
    subtitle: isCurrent && state.subtitle.trim() ? state.subtitle.trim() : undefined,
    headlineColor: state.headlineColor,
    subtitleColor: state.subtitleColor,
    headlineFontSize: state.headlineFontSize,
    subtitleFontSize: state.subtitleFontSize,
    headlineBgColor: state.headlineBgColor,
    accentColor: state.accentColor,
    logoUrl: state.logoUrl,
    logoPosition: state.logoPosition,
    logoSize: state.logoSize,
    showBrandName: state.showBrandName,
    brandNameText: state.brandNameText,
    brandNameLayout: state.brandNameLayout,
    brandNameColor: state.brandNameColor,
    customOverlayId: state.customOverlayId || undefined,
    outroId: state.outroId || undefined,
    musicTrack: state.musicTrack && state.musicTrack !== "none" ? state.musicTrack : undefined,
    musicSelection: state.musicSelection || undefined,
    originalVolume: state.originalVolume,
    musicVolume: hasMusic ? state.musicVolume : 0,
    trimStartSeconds: isCurrent ? state.trimStartSeconds || 0 : 0,
    trimEndSeconds: isCurrent ? state.trimEndSeconds || 0 : 0,
    maxDurationSeconds: isCurrent ? state.maxDurationSeconds : undefined,
    voiceoverId: isCurrent ? state.voiceoverId || undefined : undefined,
    voiceoverText: isCurrent && state.voiceoverText?.trim() ? state.voiceoverText.trim() : undefined,
    ttsVoice: state.ttsVoice,
    ttsVoiceUsed: isCurrent ? state.ttsVoiceUsed || undefined : undefined,
    ttsEmotion: state.ttsEmotion,
    ttsSpeed: state.ttsSpeed,
    voiceVolume: state.voiceVolume,
    voiceDelaySeconds: state.voiceDelaySeconds,
    voiceDurationPolicy: state.voiceDurationPolicy,
    autoDucking: state.autoDucking,
    patternInterruptZoom: state.patternInterruptZoom,
    subtitleConfig: {
      enabled: state.subtitleConfig.enabled,
      text: isCurrent && state.subtitleConfig.text?.trim() ? state.subtitleConfig.text.trim() : undefined,
      style: state.subtitleConfig.style,
      color: state.subtitleConfig.color,
      position: state.subtitleConfig.position,
      fontSize: state.subtitleConfig.fontSize,
      wordsPerLine: state.subtitleConfig.wordsPerLine,
      uppercase: state.subtitleConfig.uppercase,
    },
    socialCaption: isCurrent && state.socialCaption?.trim() ? state.socialCaption.trim() : undefined,
    socialHashtags: isCurrent && state.socialHashtags?.length ? state.socialHashtags : undefined,
    autoAiScript: true,
    autoHookHeadline: true,
    autoSocialCaption: true,
    includeBrandCta: state.includeBrandCta,
    aiToneStyle: state.aiToneStyle,
    engagementGoal: state.engagementGoal,
    hookFormula: state.hookFormula,
    commentTriggerEnabled: state.commentTriggerEnabled,
    useVisionAnalysis: state.useVisionAnalysis,
    aiTopicHint: isCurrent && state.aiTopicHint?.trim() ? state.aiTopicHint.trim() : undefined,
  };
}
