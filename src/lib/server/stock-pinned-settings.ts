import type { DatabaseSync } from "node:sqlite";

type PinnedSettingsRow = {
  frame_style?: string;
  headline_color?: string;
  subtitle_color?: string;
  headline_font_size?: number;
  subtitle_font_size?: number;
  headline_bg_color?: string;
  logo_position?: string;
  logo_size?: number;
  show_brand_name?: number;
  brand_name_text?: string;
  brand_name_layout?: string;
  brand_name_color?: string;
  selected_overlay_id?: string;
  music_track?: string;
  original_volume?: number;
  music_volume?: number;
  selected_outro_id?: string;
  tts_voice?: string;
  tts_speed?: number;
  tts_emotion?: string;
  voice_volume?: number;
  auto_ducking?: number;
  voice_duration_policy?: string;
  caption_style?: string;
  caption_color?: string;
  caption_position?: string;
  caption_font_size?: number;
  caption_words_per_line?: number;
  caption_uppercase?: number;
  auto_hook_headline?: number;
  auto_social_caption?: number;
  voice_delay_seconds?: number;
  ai_tone_style?: string;
  use_vision_analysis?: number;
  include_brand_cta?: number;
  engagement_goal?: string;
  hook_formula?: string;
  comment_trigger_enabled?: number;
  pattern_interrupt_zoom?: number;
  auto_ai_script?: number;
};

export type StockRenderBodyWithPinned<T extends Record<string, unknown>> = T & {
  usePinnedSettings?: boolean;
};

export function resolveStockRenderWithPinnedSettings<T extends Record<string, unknown>>(
  db: DatabaseSync,
  projectId: string,
  body: StockRenderBodyWithPinned<T>
): T & {
  subtitleConfig?: {
    enabled?: boolean;
    text?: string;
    style?: string;
    color?: string;
    position?: string;
    fontSize?: number;
    wordsPerLine?: number;
    uppercase?: boolean;
  };
} {
  const settingsRow = db
    .prepare("SELECT * FROM stock_project_settings WHERE project_id = ?")
    .get(projectId) as PinnedSettingsRow | undefined;

  const projectRow = db
    .prepare("SELECT brand_json FROM projects WHERE id = ?")
    .get(projectId) as { brand_json?: string } | undefined;

  let brand: { primaryColor?: string; logo?: string; brandName?: string } = {};
  try {
    brand = JSON.parse(projectRow?.brand_json || "{}") as typeof brand;
  } catch {}

  if (!settingsRow) {
    return {
      ...body,
      accentColor: (body.accentColor as string | undefined) || brand.primaryColor,
      logoUrl: (body.logoUrl as string | undefined) || brand.logo,
    };
  }

  const preferPinned = body.usePinnedSettings === true;
  const pick = <V>(bodyVal: V | undefined, pinnedVal: V): V =>
    preferPinned ? pinnedVal : bodyVal !== undefined ? bodyVal : pinnedVal;

  const pinnedMusicTrack =
    settingsRow.music_track && settingsRow.music_track !== "none" ? settingsRow.music_track : undefined;
  const bodyMusicTrack =
    typeof body.musicTrack === "string" && body.musicTrack !== "none" ? body.musicTrack : undefined;

  const rawSub = (body.subtitleConfig as Record<string, unknown> | undefined) || {};
  const pinnedCapStyle = settingsRow.caption_style || "reels_pop";
  const resolvedCaptionStyle = pick(rawSub.style as string | undefined, pinnedCapStyle);
  const resolvedMusicTrack = preferPinned
    ? (body.musicSelection ? undefined : pinnedMusicTrack)
    : (bodyMusicTrack ?? pinnedMusicTrack);

  return {
    ...body,
    frameStyle: pick(body.frameStyle as string | undefined, settingsRow.frame_style || "blur_padding"),
    headlineColor: pick(body.headlineColor as string | undefined, settingsRow.headline_color || "#ffffff"),
    subtitleColor: pick(body.subtitleColor as string | undefined, settingsRow.subtitle_color || "#cbd5e1"),
    headlineFontSize: pick(body.headlineFontSize as number | undefined, settingsRow.headline_font_size || 34),
    subtitleFontSize: pick(body.subtitleFontSize as number | undefined, settingsRow.subtitle_font_size || 20),
    headlineBgColor: pick(body.headlineBgColor as string | undefined, settingsRow.headline_bg_color || "rgba(10, 12, 20, 0.82)"),
    accentColor: (preferPinned ? brand.primaryColor : undefined) || (body.accentColor as string | undefined) || brand.primaryColor,
    logoUrl: (preferPinned ? brand.logo : undefined) || (body.logoUrl as string | undefined) || brand.logo,
    logoPosition: pick(body.logoPosition as string | undefined, settingsRow.logo_position || "top_right"),
    logoSize: pick(body.logoSize as number | undefined, settingsRow.logo_size ?? 130),
    showBrandName: pick(body.showBrandName as boolean | undefined, Boolean(settingsRow.show_brand_name)),
    brandNameText: pick(body.brandNameText as string | undefined, settingsRow.brand_name_text || ""),
    brandNameLayout: pick(body.brandNameLayout as string | undefined, settingsRow.brand_name_layout || "row"),
    brandNameColor: pick(body.brandNameColor as string | undefined, settingsRow.brand_name_color || "#ffffff"),
    customOverlayId: pick(
      body.customOverlayId as string | undefined,
      settingsRow.selected_overlay_id || undefined
    ),
    outroId: pick(
      body.outroId as string | undefined,
      settingsRow.selected_outro_id || undefined
    ),
    musicTrack: resolvedMusicTrack,
    originalVolume: pick(body.originalVolume as number | undefined, settingsRow.original_volume ?? 1.0),
    musicVolume: body.musicSelection || resolvedMusicTrack
      ? pick(body.musicVolume as number | undefined, settingsRow.music_volume ?? 0.4)
      : 0,
    ttsVoice: pick(body.ttsVoice as string | undefined, settingsRow.tts_voice || "Kore"),
    ttsSpeed: pick(body.ttsSpeed as number | undefined, typeof settingsRow.tts_speed === "number" ? settingsRow.tts_speed : 1.0),
    ttsEmotion: pick(body.ttsEmotion as string | undefined, settingsRow.tts_emotion || "calm"),
    voiceVolume: pick(body.voiceVolume as number | undefined, typeof settingsRow.voice_volume === "number" ? settingsRow.voice_volume : 1.0),
    voiceDelaySeconds: pick(body.voiceDelaySeconds as number | undefined, typeof settingsRow.voice_delay_seconds === "number" ? settingsRow.voice_delay_seconds : 0),
    autoDucking: pick(body.autoDucking as boolean | undefined, settingsRow.auto_ducking !== 0),
    voiceDurationPolicy: pick(body.voiceDurationPolicy as string | undefined, settingsRow.voice_duration_policy || "fit_voice"),
    patternInterruptZoom: pick(body.patternInterruptZoom as boolean | undefined, Boolean(settingsRow.pattern_interrupt_zoom)),
    aiToneStyle: pick(body.aiToneStyle as string | undefined, settingsRow.ai_tone_style || "hook_info"),
    useVisionAnalysis: pick(body.useVisionAnalysis as boolean | undefined, Boolean(settingsRow.use_vision_analysis)),
    includeBrandCta: pick(body.includeBrandCta as boolean | undefined, Boolean(settingsRow.include_brand_cta)),
    engagementGoal: pick(body.engagementGoal as string | undefined, settingsRow.engagement_goal || "comments"),
    hookFormula: pick(body.hookFormula as string | undefined, settingsRow.hook_formula || "auto"),
    commentTriggerEnabled: pick(body.commentTriggerEnabled as boolean | undefined, settingsRow.comment_trigger_enabled !== 0),
    autoAiScript: pick(body.autoAiScript as boolean | undefined, settingsRow.auto_ai_script !== 0),
    autoHookHeadline: pick(body.autoHookHeadline as boolean | undefined, settingsRow.auto_hook_headline !== 0),
    autoSocialCaption: pick(body.autoSocialCaption as boolean | undefined, settingsRow.auto_social_caption !== 0),
    subtitleConfig: {
      enabled: resolvedCaptionStyle !== "off",
      text: typeof rawSub.text === "string" ? rawSub.text : undefined,
      style: resolvedCaptionStyle,
      color: pick(rawSub.color as string | undefined, settingsRow.caption_color || "yellow"),
      position: pick(rawSub.position as string | undefined, settingsRow.caption_position || "bottom"),
      fontSize: pick(rawSub.fontSize as number | undefined, settingsRow.caption_font_size || 56),
      wordsPerLine: pick(rawSub.wordsPerLine as number | undefined, settingsRow.caption_words_per_line || 3),
      uppercase: pick(rawSub.uppercase as boolean | undefined, settingsRow.caption_uppercase !== 0),
    },
  };
}
