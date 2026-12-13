import { getDatabase } from "@/lib/server/database";
import {
  mergePinnedSettingsRow,
  type PinnedSettingsPatchInput,
} from "@/lib/server/stock-pinned-settings";

export const runtime = "nodejs";

type StockProjectSettingsRow = {
  project_id: string;
  frame_style: string;
  flip_horizontal?: number;
  headline_color: string;
  subtitle_color: string;
  headline_font_size?: number;
  subtitle_font_size?: number;
  headline_bg_color: string;
  logo_position: string;
  logo_size: number;
  show_brand_name?: number;
  brand_name_text?: string;
  brand_name_layout?: string;
  brand_name_color?: string;
  selected_overlay_id?: string;
  music_track: string;
  original_volume: number;
  music_volume: number;
  selected_outro_id: string;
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
  updated_at: string;
};

type OutroRow = {
  id: string;
  project_id: string;
  title: string;
  video_url: string;
  local_path: string;
  duration_seconds: number;
  created_at: string;
};

type OverlayRow = {
  id: string;
  project_id: string;
  title: string;
  image_url: string;
  local_path: string;
  created_at: string;
};

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const db = getDatabase();

  const settingsRow = db
    .prepare("SELECT * FROM stock_project_settings WHERE project_id = ?")
    .get(projectId) as unknown as StockProjectSettingsRow | undefined;

  const outrosRows = db
    .prepare("SELECT * FROM project_outro_videos WHERE project_id = ? ORDER BY created_at DESC")
    .all(projectId) as unknown as OutroRow[];

  const overlaysRows = db
    .prepare("SELECT * FROM project_frame_overlays WHERE project_id = ? ORDER BY created_at DESC")
    .all(projectId) as unknown as OverlayRow[];

  return Response.json({
    ok: true,
    settings: settingsRow
      ? {
          frameStyle: settingsRow.frame_style,
          flipHorizontal: settingsRow.flip_horizontal === 1,
          headlineColor: settingsRow.headline_color,
          subtitleColor: settingsRow.subtitle_color,
          headlineFontSize: settingsRow.headline_font_size || 34,
          subtitleFontSize: settingsRow.subtitle_font_size || 20,
          headlineBgColor: settingsRow.headline_bg_color,
          logoPosition: settingsRow.logo_position,
          logoSize: settingsRow.logo_size,
          showBrandName: Boolean(settingsRow.show_brand_name),
          brandNameText: settingsRow.brand_name_text || "",
          brandNameLayout: settingsRow.brand_name_layout || "row",
          brandNameColor: settingsRow.brand_name_color || "#ffffff",
          selectedOverlayId: settingsRow.selected_overlay_id || "",
          musicTrack: settingsRow.music_track,
          originalVolume: settingsRow.original_volume,
          musicVolume: settingsRow.music_volume,
          selectedOutroId: settingsRow.selected_outro_id,
          ttsVoice: settingsRow.tts_voice || "Kore",
          ttsSpeed: typeof settingsRow.tts_speed === "number" ? settingsRow.tts_speed : 1.0,
          ttsEmotion: settingsRow.tts_emotion || "calm",
          voiceVolume: typeof settingsRow.voice_volume === "number" ? settingsRow.voice_volume : 1.0,
          autoDucking: settingsRow.auto_ducking !== 0,
          voiceDurationPolicy: settingsRow.voice_duration_policy || "fit_voice",
          captionStyle: settingsRow.caption_style || "reels_pop",
          captionColor: settingsRow.caption_color || "yellow",
          captionPosition: settingsRow.caption_position || "bottom",
          captionFontSize: settingsRow.caption_font_size || 56,
          captionWordsPerLine: settingsRow.caption_words_per_line || 3,
          captionUppercase: settingsRow.caption_uppercase !== 0,
          autoHookHeadline: settingsRow.auto_hook_headline !== 0,
          autoSocialCaption: settingsRow.auto_social_caption !== 0,
          voiceDelaySeconds: typeof settingsRow.voice_delay_seconds === "number" ? settingsRow.voice_delay_seconds : 0,
          aiToneStyle: settingsRow.ai_tone_style || "hook_info",
          useVisionAnalysis: Boolean(settingsRow.use_vision_analysis),
          includeBrandCta: Boolean(settingsRow.include_brand_cta),
          engagementGoal: settingsRow.engagement_goal || "comments",
          hookFormula: settingsRow.hook_formula || "auto",
          commentTriggerEnabled: settingsRow.comment_trigger_enabled !== 0,
          patternInterruptZoom: Boolean(settingsRow.pattern_interrupt_zoom),
          autoAiScript: settingsRow.auto_ai_script !== 0,
        }
      : null,
    outros: outrosRows.map((o) => ({
      id: o.id,
      title: o.title,
      videoUrl: o.video_url,
      durationSeconds: o.duration_seconds,
      createdAt: o.created_at,
    })),
    overlays: overlaysRows.map((o) => ({
      id: o.id,
      title: o.title,
      imageUrl: o.image_url,
      createdAt: o.created_at,
    })),
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const db = getDatabase();
  const body = (await request.json().catch(() => ({}))) as {
    syncFromBrand?: boolean;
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
  };

  if (body.flipHorizontal !== undefined && typeof body.flipHorizontal !== "boolean") {
    return Response.json({ ok: false, message: "Yatay çevir ayarı boolean olmalıdır." }, { status: 400 });
  }

  const existingFlip = db.prepare("SELECT flip_horizontal FROM stock_project_settings WHERE project_id = ?").get(projectId) as { flip_horizontal?: number } | undefined;
  const flipHorizontal = typeof body.flipHorizontal === "boolean" ? Number(body.flipHorizontal) : (existingFlip?.flip_horizontal ?? 0);

  if (body.syncFromBrand) {
    type ProjConceptRow = { brand_json?: string; brand_concept_json?: string };
    const proj = db.prepare("SELECT brand_json, brand_concept_json FROM projects WHERE id = ?").get(projectId) as ProjConceptRow | undefined;
    if (proj) {
      try {
        const concept = JSON.parse(proj.brand_concept_json || "{}") as Record<string, string>;
        const brand = JSON.parse(proj.brand_json || "{}") as Record<string, string>;
        const sec = concept.secondaryColor || brand.secondaryColor || "#0F4C81";
        const prim = concept.primaryColor || brand.primaryColor || "#FF6B35";
        const acc = concept.accentColor || "#FFD166";
        if (/^#[0-9a-f]{6}$/i.test(sec)) {
          const r = parseInt(sec.slice(1, 3), 16);
          const g = parseInt(sec.slice(3, 5), 16);
          const b = parseInt(sec.slice(5, 7), 16);
          body.headlineBgColor = `rgba(${r}, ${g}, ${b}, 0.88)`;
        }
        body.headlineColor = "#ffffff";
        body.subtitleColor = acc;
        body.brandNameColor = prim;
      } catch { /* ignore */ }
    }
  }

  const now = new Date().toISOString();
  const frameStyle = body.frameStyle || "blur_padding";
  const headlineColor = body.headlineColor || "#ffffff";
  const subtitleColor = body.subtitleColor || "#cbd5e1";
  const headlineFontSize = typeof body.headlineFontSize === "number" ? Math.max(18, Math.min(64, Math.round(body.headlineFontSize))) : 34;
  const subtitleFontSize = typeof body.subtitleFontSize === "number" ? Math.max(12, Math.min(40, Math.round(body.subtitleFontSize))) : 20;
  const headlineBgColor = body.headlineBgColor || "rgba(10, 12, 20, 0.82)";
  const logoPosition = body.logoPosition || "top_right";
  const logoSize = typeof body.logoSize === "number" ? body.logoSize : 130;
  const showBrandName = body.showBrandName ? 1 : 0;
  const brandNameText = (body.brandNameText || "").trim();
  const brandNameLayout = body.brandNameLayout === "stack" ? "stack" : "row";
  const brandNameColor = body.brandNameColor || "#ffffff";
  const selectedOverlayId = (body.selectedOverlayId || "").trim();
  const musicTrack = body.musicTrack !== undefined ? (body.musicTrack || "none") : "/audio/ambient_track.mp3";
  const originalVolume = typeof body.originalVolume === "number" ? body.originalVolume : 1.0;
  const musicVolume = typeof body.musicVolume === "number" ? body.musicVolume : 0.4;
  const selectedOutroId = body.selectedOutroId || "";
  const ttsVoice = body.ttsVoice || "Kore";
  const ttsSpeed = typeof body.ttsSpeed === "number" ? body.ttsSpeed : 1.0;
  const ttsEmotion = body.ttsEmotion || "calm";
  const voiceVolume = typeof body.voiceVolume === "number" ? body.voiceVolume : 1.0;
  const autoDucking = body.autoDucking === false ? 0 : 1;
  const voiceDurationPolicy = body.voiceDurationPolicy === "fit_video" ? "fit_video" : "fit_voice";
  const captionStyle = body.captionStyle || "reels_pop";
  const captionColor = body.captionColor || "yellow";
  const captionPosition = body.captionPosition || "bottom";
  const captionFontSize = typeof body.captionFontSize === "number" ? Math.max(28, Math.min(84, Math.round(body.captionFontSize))) : 56;
  const captionWordsPerLine = typeof body.captionWordsPerLine === "number" ? Math.max(1, Math.min(6, Math.round(body.captionWordsPerLine))) : 3;
  const captionUppercase = body.captionUppercase === false ? 0 : 1;
  const autoHookHeadline = body.autoHookHeadline === false ? 0 : 1;
  const autoSocialCaption = body.autoSocialCaption === false ? 0 : 1;
  const voiceDelaySeconds = typeof body.voiceDelaySeconds === "number" ? Math.max(0, Math.min(5, body.voiceDelaySeconds)) : 0;
  const aiToneStyle = body.aiToneStyle || "hook_info";
  const useVisionAnalysis = body.useVisionAnalysis ? 1 : 0;
  const includeBrandCta = body.includeBrandCta ? 1 : 0;
  const engagementGoal = body.engagementGoal || "comments";
  const hookFormula = body.hookFormula || "auto";
  const commentTriggerEnabled = body.commentTriggerEnabled === false ? 0 : 1;
  const patternInterruptZoom = body.patternInterruptZoom ? 1 : 0;
  const autoAiScript = body.autoAiScript === false ? 0 : 1;

  if (selectedOutroId) {
    const outro = db.prepare("SELECT id FROM project_outro_videos WHERE id = ? AND project_id = ?")
      .get(selectedOutroId, projectId);
    if (!outro) {
      return Response.json({ ok: false, message: "Seçilen outro bu projeye ait değil." }, { status: 400 });
    }
  }

  if (selectedOverlayId) {
    const overlay = db.prepare("SELECT id FROM project_frame_overlays WHERE id = ? AND project_id = ?")
      .get(selectedOverlayId, projectId);
    if (!overlay) {
      return Response.json({ ok: false, message: "Seçilen çerçeve katmanı bu projeye ait değil." }, { status: 400 });
    }
  }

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

  return Response.json({
    ok: true,
    message: "Stok video ve marka ayarları bu firma için varsayılan olarak kaydedildi.",
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const db = getDatabase();
  const body = (await request.json().catch(() => ({}))) as PinnedSettingsPatchInput;

  if (body.flipHorizontal !== undefined && typeof body.flipHorizontal !== "boolean") {
    return Response.json({ ok: false, message: "Yatay çevir ayarı boolean olmalıdır." }, { status: 400 });
  }

  const selectedOutroId = typeof body.selectedOutroId === "string" ? body.selectedOutroId.trim() : "";
  if (selectedOutroId) {
    const outro = db
      .prepare("SELECT id FROM project_outro_videos WHERE id = ? AND project_id = ?")
      .get(selectedOutroId, projectId);
    if (!outro) {
      return Response.json({ ok: false, message: "Seçilen outro bu projeye ait değil." }, { status: 400 });
    }
  }

  const selectedOverlayId = typeof body.selectedOverlayId === "string" ? body.selectedOverlayId.trim() : "";
  if (selectedOverlayId) {
    const overlay = db
      .prepare("SELECT id FROM project_frame_overlays WHERE id = ? AND project_id = ?")
      .get(selectedOverlayId, projectId);
    if (!overlay) {
      return Response.json({ ok: false, message: "Seçilen çerçeve katmanı bu projeye ait değil." }, { status: 400 });
    }
  }

  mergePinnedSettingsRow(db, projectId, body);

  return Response.json({
    ok: true,
    message: "Video marka ve kurgu ayarları bu firma için varsayılan olarak kaydedildi.",
  });
}
