import type { DatabaseSync } from "node:sqlite";
import {
  createDefaultSharedVideoEditingConfig,
  type SharedTtsEmotion,
  type SharedTtsSpeed,
  type SharedVideoEditingConfig,
  type VideoBrandNameLayout,
  type VideoLogoPosition,
} from "../video-editing/types.ts";
import { LEGACY_RSS_CAPTION_MAP } from "../video-editing/normalizer.ts";
import type {
  StockCaptionColor,
  StockCaptionPosition,
  StockCaptionStyle,
  StockTtsVoice,
} from "../subtitle-timing.ts";

type PinnedSettingsRow = {
  frame_style?: string;
  flip_horizontal?: number;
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
      flipHorizontal: body.flipHorizontal === true,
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
    flipHorizontal: pick(body.flipHorizontal as boolean | undefined, settingsRow.flip_horizontal === 1),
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

export interface PinnedSettingsPatchInput {
  flipHorizontal?: boolean;
  frameStyle?: string;
  headlineColor?: string;
  subtitleColor?: string;
  headlineFontSize?: number;
  subtitleFontSize?: number;
  headlineBgColor?: string;
  logoPosition?: string;
  logoSize?: number;
  showBrandName?: boolean;
  brandNameText?: string;
  brandNameLayout?: string;
  brandNameColor?: string;
  selectedOverlayId?: string;
  musicTrack?: string;
  originalVolume?: number;
  musicVolume?: number;
  selectedOutroId?: string;
  ttsVoice?: string;
  ttsSpeed?: number;
  ttsEmotion?: string;
  voiceVolume?: number;
  autoDucking?: boolean;
  voiceDurationPolicy?: string;
  captionStyle?: string;
  captionColor?: string;
  captionPosition?: string;
  captionFontSize?: number;
  captionWordsPerLine?: number;
  captionUppercase?: boolean;
  autoHookHeadline?: boolean;
  autoSocialCaption?: boolean;
  voiceDelaySeconds?: number;
  aiToneStyle?: string;
  useVisionAnalysis?: boolean;
  includeBrandCta?: boolean;
  engagementGoal?: string;
  hookFormula?: string;
  commentTriggerEnabled?: boolean;
  patternInterruptZoom?: boolean;
  autoAiScript?: boolean;
}

export function mergePinnedSettingsRow(
  db: DatabaseSync,
  projectId: string,
  patch: PinnedSettingsPatchInput
): void {
  const existing = db
    .prepare("SELECT * FROM stock_project_settings WHERE project_id = ?")
    .get(projectId) as PinnedSettingsRow | undefined;

  const flipHorizontal = typeof patch.flipHorizontal === "boolean" ? Number(patch.flipHorizontal) : (existing?.flip_horizontal ?? 0);
  const now = new Date().toISOString();
  const frameStyle = patch.frameStyle ?? existing?.frame_style ?? "blur_padding";
  const headlineColor = patch.headlineColor ?? existing?.headline_color ?? "#ffffff";
  const subtitleColor = patch.subtitleColor ?? existing?.subtitle_color ?? "#cbd5e1";
  const headlineFontSize =
    typeof patch.headlineFontSize === "number"
      ? Math.max(18, Math.min(64, Math.round(patch.headlineFontSize)))
      : (existing?.headline_font_size ?? 34);
  const subtitleFontSize =
    typeof patch.subtitleFontSize === "number"
      ? Math.max(12, Math.min(40, Math.round(patch.subtitleFontSize)))
      : (existing?.subtitle_font_size ?? 20);
  const headlineBgColor = patch.headlineBgColor ?? existing?.headline_bg_color ?? "rgba(10, 12, 20, 0.82)";
  const logoPosition = patch.logoPosition ?? existing?.logo_position ?? "top_right";
  const logoSize = typeof patch.logoSize === "number" ? patch.logoSize : (existing?.logo_size ?? 130);
  const showBrandName =
    patch.showBrandName !== undefined ? (patch.showBrandName ? 1 : 0) : (existing?.show_brand_name ?? 0);
  const brandNameText =
    patch.brandNameText !== undefined ? patch.brandNameText.trim() : (existing?.brand_name_text ?? "");
  const brandNameLayout =
    patch.brandNameLayout !== undefined
      ? (patch.brandNameLayout === "stack" ? "stack" : "row")
      : (existing?.brand_name_layout ?? "row");
  const brandNameColor = patch.brandNameColor ?? existing?.brand_name_color ?? "#ffffff";
  const selectedOverlayId =
    patch.selectedOverlayId !== undefined ? patch.selectedOverlayId.trim() : (existing?.selected_overlay_id ?? "");
  const musicTrack =
    patch.musicTrack !== undefined ? (patch.musicTrack || "none") : (existing?.music_track ?? "/audio/ambient_track.mp3");
  const originalVolume =
    typeof patch.originalVolume === "number" ? patch.originalVolume : (existing?.original_volume ?? 1.0);
  const musicVolume =
    typeof patch.musicVolume === "number" ? patch.musicVolume : (existing?.music_volume ?? 0.4);
  const selectedOutroId =
    patch.selectedOutroId !== undefined ? patch.selectedOutroId.trim() : (existing?.selected_outro_id ?? "");
  const ttsVoice = patch.ttsVoice ?? existing?.tts_voice ?? "Kore";
  const ttsSpeed = typeof patch.ttsSpeed === "number" ? patch.ttsSpeed : (existing?.tts_speed ?? 1.0);
  const ttsEmotion = patch.ttsEmotion ?? existing?.tts_emotion ?? "calm";
  const voiceVolume = typeof patch.voiceVolume === "number" ? patch.voiceVolume : (existing?.voice_volume ?? 1.0);
  const autoDucking =
    patch.autoDucking !== undefined ? (patch.autoDucking ? 1 : 0) : (existing?.auto_ducking ?? 1);
  const voiceDurationPolicy =
    patch.voiceDurationPolicy !== undefined
      ? (patch.voiceDurationPolicy === "fit_video" ? "fit_video" : "fit_voice")
      : (existing?.voice_duration_policy ?? "fit_voice");
  const captionStyle = patch.captionStyle ?? existing?.caption_style ?? "reels_pop";
  const captionColor = patch.captionColor ?? existing?.caption_color ?? "yellow";
  const captionPosition = patch.captionPosition ?? existing?.caption_position ?? "bottom";
  const captionFontSize =
    typeof patch.captionFontSize === "number"
      ? Math.max(28, Math.min(84, Math.round(patch.captionFontSize)))
      : (existing?.caption_font_size ?? 56);
  const captionWordsPerLine =
    typeof patch.captionWordsPerLine === "number"
      ? Math.max(1, Math.min(6, Math.round(patch.captionWordsPerLine)))
      : (existing?.caption_words_per_line ?? 3);
  const captionUppercase =
    patch.captionUppercase !== undefined ? (patch.captionUppercase ? 1 : 0) : (existing?.caption_uppercase ?? 1);
  const autoHookHeadline =
    patch.autoHookHeadline !== undefined ? (patch.autoHookHeadline ? 1 : 0) : (existing?.auto_hook_headline ?? 1);
  const autoSocialCaption =
    patch.autoSocialCaption !== undefined ? (patch.autoSocialCaption ? 1 : 0) : (existing?.auto_social_caption ?? 1);
  const voiceDelaySeconds =
    typeof patch.voiceDelaySeconds === "number"
      ? Math.max(0, Math.min(5, patch.voiceDelaySeconds))
      : (existing?.voice_delay_seconds ?? 0);
  const aiToneStyle = patch.aiToneStyle ?? existing?.ai_tone_style ?? "hook_info";
  const useVisionAnalysis =
    patch.useVisionAnalysis !== undefined ? (patch.useVisionAnalysis ? 1 : 0) : (existing?.use_vision_analysis ?? 0);
  const includeBrandCta =
    patch.includeBrandCta !== undefined ? (patch.includeBrandCta ? 1 : 0) : (existing?.include_brand_cta ?? 0);
  const engagementGoal = patch.engagementGoal ?? existing?.engagement_goal ?? "comments";
  const hookFormula = patch.hookFormula ?? existing?.hook_formula ?? "auto";
  const commentTriggerEnabled =
    patch.commentTriggerEnabled !== undefined
      ? (patch.commentTriggerEnabled ? 1 : 0)
      : (existing?.comment_trigger_enabled ?? 1);
  const patternInterruptZoom =
    patch.patternInterruptZoom !== undefined
      ? (patch.patternInterruptZoom ? 1 : 0)
      : (existing?.pattern_interrupt_zoom ?? 0);
  const autoAiScript =
    patch.autoAiScript !== undefined ? (patch.autoAiScript ? 1 : 0) : (existing?.auto_ai_script ?? 1);

  db.prepare(`
    INSERT INTO stock_project_settings (
      project_id, flip_horizontal, frame_style, headline_color, subtitle_color, headline_font_size, subtitle_font_size, headline_bg_color,
      logo_position, logo_size, show_brand_name, brand_name_text, brand_name_layout, brand_name_color, selected_overlay_id,
      music_track, original_volume, music_volume, selected_outro_id,
      tts_voice, tts_speed, tts_emotion, voice_volume, auto_ducking, voice_duration_policy,
      caption_style, caption_color, caption_position, caption_font_size, caption_words_per_line, caption_uppercase,
      auto_hook_headline, auto_social_caption,
      voice_delay_seconds, ai_tone_style, use_vision_analysis, include_brand_cta,
      engagement_goal, hook_formula, comment_trigger_enabled, pattern_interrupt_zoom, auto_ai_script, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id) DO UPDATE SET
      flip_horizontal = excluded.flip_horizontal,
      frame_style = excluded.frame_style,
      headline_color = excluded.headline_color,
      subtitle_color = excluded.subtitle_color,
      headline_font_size = excluded.headline_font_size,
      subtitle_font_size = excluded.subtitle_font_size,
      headline_bg_color = excluded.headline_bg_color,
      logo_position = excluded.logo_position,
      logo_size = excluded.logo_size,
      show_brand_name = excluded.show_brand_name,
      brand_name_text = excluded.brand_name_text,
      brand_name_layout = excluded.brand_name_layout,
      brand_name_color = excluded.brand_name_color,
      selected_overlay_id = excluded.selected_overlay_id,
      music_track = excluded.music_track,
      original_volume = excluded.original_volume,
      music_volume = excluded.music_volume,
      selected_outro_id = excluded.selected_outro_id,
      tts_voice = excluded.tts_voice,
      tts_speed = excluded.tts_speed,
      tts_emotion = excluded.tts_emotion,
      voice_volume = excluded.voice_volume,
      auto_ducking = excluded.auto_ducking,
      voice_duration_policy = excluded.voice_duration_policy,
      caption_style = excluded.caption_style,
      caption_color = excluded.caption_color,
      caption_position = excluded.caption_position,
      caption_font_size = excluded.caption_font_size,
      caption_words_per_line = excluded.caption_words_per_line,
      caption_uppercase = excluded.caption_uppercase,
      auto_hook_headline = excluded.auto_hook_headline,
      auto_social_caption = excluded.auto_social_caption,
      voice_delay_seconds = excluded.voice_delay_seconds,
      ai_tone_style = excluded.ai_tone_style,
      use_vision_analysis = excluded.use_vision_analysis,
      include_brand_cta = excluded.include_brand_cta,
      engagement_goal = excluded.engagement_goal,
      hook_formula = excluded.hook_formula,
      comment_trigger_enabled = excluded.comment_trigger_enabled,
      pattern_interrupt_zoom = excluded.pattern_interrupt_zoom,
      auto_ai_script = excluded.auto_ai_script,
      updated_at = excluded.updated_at
  `).run(
    projectId,
    flipHorizontal,
    frameStyle,
    headlineColor,
    subtitleColor,
    headlineFontSize,
    subtitleFontSize,
    headlineBgColor,
    logoPosition,
    logoSize,
    showBrandName,
    brandNameText,
    brandNameLayout,
    brandNameColor,
    selectedOverlayId,
    musicTrack,
    originalVolume,
    musicVolume,
    selectedOutroId,
    ttsVoice,
    ttsSpeed,
    ttsEmotion,
    voiceVolume,
    autoDucking,
    voiceDurationPolicy,
    captionStyle,
    captionColor,
    captionPosition,
    captionFontSize,
    captionWordsPerLine,
    captionUppercase,
    autoHookHeadline,
    autoSocialCaption,
    voiceDelaySeconds,
    aiToneStyle,
    useVisionAnalysis,
    includeBrandCta,
    engagementGoal,
    hookFormula,
    commentTriggerEnabled,
    patternInterruptZoom,
    autoAiScript,
    now
  );
}

export function resolveVideoEditingWithPinnedSettings(
  db: DatabaseSync,
  projectId: string,
  input?: {
    usePinnedSettings?: boolean;
    editingConfig?: Partial<SharedVideoEditingConfig> | null;
  }
): SharedVideoEditingConfig {
  const settingsRow = db
    .prepare("SELECT * FROM stock_project_settings WHERE project_id = ?")
    .get(projectId) as PinnedSettingsRow | undefined;

  const projectRow = db
    .prepare("SELECT name, brand_json FROM projects WHERE id = ?")
    .get(projectId) as { name?: string; brand_json?: string } | undefined;

  let brand: { primaryColor?: string; logo?: string; brandName?: string } = {};
  try {
    brand = JSON.parse(projectRow?.brand_json || "{}") as typeof brand;
  } catch {}

  const base = createDefaultSharedVideoEditingConfig({
    textStyle: {
      headline: input?.editingConfig?.textStyle?.headline || "",
      subtitle: input?.editingConfig?.textStyle?.subtitle || "",
      headlineColor: "#ffffff",
      subtitleColor: "#cbd5e1",
      headlineFontSize: 34,
      subtitleFontSize: 20,
      headlineBgColor: "rgba(10, 12, 20, 0.82)",
      accentColor: brand.primaryColor || "#6d5dfc",
      rssHeadlineMode: input?.editingConfig?.textStyle?.rssHeadlineMode || "auto",
    },
    brandBadge: {
      logoUrl: brand.logo || "",
      logoPosition: "top_right",
      logoSize: 130,
      showBrandName: false,
      brandNameText: brand.brandName || projectRow?.name || "",
      brandNameLayout: "row",
      brandNameColor: "#ffffff",
    },
  });

  const cfg = input?.editingConfig;
  if (!settingsRow) {
    return {
      textStyle: { ...base.textStyle, ...(cfg?.textStyle || {}), accentColor: cfg?.textStyle?.accentColor || base.textStyle.accentColor },
      brandBadge: { ...base.brandBadge, ...(cfg?.brandBadge || {}), logoUrl: cfg?.brandBadge?.logoUrl || base.brandBadge.logoUrl },
      subtitles: { ...base.subtitles, ...(cfg?.subtitles || {}) },
      audioMix: { ...base.audioMix, ...(cfg?.audioMix || {}) },
      outroId: cfg?.outroId ?? "",
    };
  }

  const preferPinned = input?.usePinnedSettings === true;
  const pick = <V>(explicitVal: V | undefined, pinnedVal: V): V =>
    preferPinned ? pinnedVal : explicitVal !== undefined ? explicitVal : pinnedVal;

  const rawPinnedStyle = settingsRow.caption_style || "reels_pop";
  const pinnedCaptionStyle = (LEGACY_RSS_CAPTION_MAP[rawPinnedStyle] || "reels_pop") as StockCaptionStyle;
  const resolvedCaptionStyle = pick(cfg?.subtitles?.style, pinnedCaptionStyle);

  const pinnedMusicTrack = settingsRow.music_track || "none";
  const resolvedMusicTrack = pick(cfg?.audioMix?.musicTrack, pinnedMusicTrack);
  const hasMusic = Boolean(cfg?.audioMix?.musicSelection || (resolvedMusicTrack && resolvedMusicTrack !== "none"));
  const resolvedSpeed = pick(cfg?.audioMix?.ttsSpeed, (settingsRow.tts_speed ?? 1.0) as SharedTtsSpeed);

  return {
    textStyle: {
      headline: cfg?.textStyle?.headline ?? "",
      subtitle: cfg?.textStyle?.subtitle ?? "",
      headlineColor: pick(cfg?.textStyle?.headlineColor, settingsRow.headline_color || base.textStyle.headlineColor),
      subtitleColor: pick(cfg?.textStyle?.subtitleColor, settingsRow.subtitle_color || base.textStyle.subtitleColor),
      headlineFontSize: pick(cfg?.textStyle?.headlineFontSize, settingsRow.headline_font_size || base.textStyle.headlineFontSize),
      subtitleFontSize: pick(cfg?.textStyle?.subtitleFontSize, settingsRow.subtitle_font_size || base.textStyle.subtitleFontSize),
      headlineBgColor: pick(cfg?.textStyle?.headlineBgColor, settingsRow.headline_bg_color || base.textStyle.headlineBgColor),
      accentColor: (preferPinned ? brand.primaryColor : undefined) || cfg?.textStyle?.accentColor || base.textStyle.accentColor,
      rssHeadlineMode: cfg?.textStyle?.rssHeadlineMode || "auto",
    },
    brandBadge: {
      logoUrl: (preferPinned ? brand.logo : undefined) || cfg?.brandBadge?.logoUrl || brand.logo || "",
      logoPosition: pick(cfg?.brandBadge?.logoPosition, (settingsRow.logo_position || "top_right") as VideoLogoPosition),
      logoSize: pick(cfg?.brandBadge?.logoSize, settingsRow.logo_size ?? 130),
      showBrandName: pick(cfg?.brandBadge?.showBrandName, Boolean(settingsRow.show_brand_name)),
      brandNameText: pick(cfg?.brandBadge?.brandNameText, settingsRow.brand_name_text || brand.brandName || ""),
      brandNameLayout: pick(cfg?.brandBadge?.brandNameLayout, (settingsRow.brand_name_layout === "stack" ? "stack" : "row") as VideoBrandNameLayout),
      brandNameColor: pick(cfg?.brandBadge?.brandNameColor, settingsRow.brand_name_color || "#ffffff"),
    },
    subtitles: {
      enabled: resolvedCaptionStyle !== "off",
      text: cfg?.subtitles?.text,
      style: resolvedCaptionStyle,
      color: pick(cfg?.subtitles?.color, (settingsRow.caption_color || "yellow") as StockCaptionColor),
      position: pick(cfg?.subtitles?.position, (settingsRow.caption_position || "bottom") as StockCaptionPosition),
      fontSize: pick(cfg?.subtitles?.fontSize, settingsRow.caption_font_size || 56),
      wordsPerLine: pick(cfg?.subtitles?.wordsPerLine, settingsRow.caption_words_per_line || 3),
      uppercase: pick(cfg?.subtitles?.uppercase, settingsRow.caption_uppercase !== 0),
    },
    audioMix: {
      ttsVoice: pick(cfg?.audioMix?.ttsVoice, (settingsRow.tts_voice || "Kore") as StockTtsVoice),
      ttsSpeed: resolvedSpeed === 0.9 || resolvedSpeed === 1.15 ? resolvedSpeed : 1.0,
      ttsEmotion: pick(cfg?.audioMix?.ttsEmotion, (settingsRow.tts_emotion || "auto") as SharedTtsEmotion | "auto"),
      voiceVolume: pick(cfg?.audioMix?.voiceVolume, typeof settingsRow.voice_volume === "number" ? settingsRow.voice_volume : 1.0),
      voiceDelaySeconds: pick(cfg?.audioMix?.voiceDelaySeconds, typeof settingsRow.voice_delay_seconds === "number" ? settingsRow.voice_delay_seconds : 0),
      musicTrack: resolvedMusicTrack,
      musicSelection: cfg?.audioMix?.musicSelection ?? null,
      musicVolume: hasMusic
        ? pick(cfg?.audioMix?.musicVolume, typeof settingsRow.music_volume === "number" ? settingsRow.music_volume : 0.4)
        : 0,
      autoDucking: pick(cfg?.audioMix?.autoDucking, settingsRow.auto_ducking !== 0),
    },
    outroId: pick(cfg?.outroId, settingsRow.selected_outro_id || ""),
  };
}
