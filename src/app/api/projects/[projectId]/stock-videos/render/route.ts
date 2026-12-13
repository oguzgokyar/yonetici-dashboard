import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { renderFramedStockVideo, type FrameStyle } from "@/lib/server/stock-video-renderer";
import { getDatabase } from "@/lib/server/database";
import { runInFifoQueue, triggerProductionWorker } from "@/lib/server/production-worker";
import { resolveStockRenderWithPinnedSettings } from "@/lib/server/stock-pinned-settings";
import type { MusicSelection } from "@/lib/music-discovery";
import { validateMusicSelection } from "@/lib/music-discovery";
import { MusicDiscoveryError } from "@/lib/server/music-discovery";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const body = (await request.json().catch(() => null)) as {
    async?: boolean;
    stockVideoId?: string;
    frameStyle?: FrameStyle;
    headline?: string;
    subtitle?: string;
    headlineColor?: string;
    subtitleColor?: string;
    headlineFontSize?: number;
    subtitleFontSize?: number;
    headlineBgColor?: string;
    accentColor?: string;
    logoUrl?: string;
    logoPosition?: "top_left" | "top_right" | "bottom_left" | "bottom_right" | "bottom_center" | "none";
    logoSize?: number;
    showBrandName?: boolean;
    brandNameText?: string;
    brandNameLayout?: "row" | "stack";
    brandNameColor?: string;
    customOverlayId?: string;
    outroId?: string;
    musicTrack?: string;
    musicSelection?: MusicSelection;
    originalVolume?: number;
    musicVolume?: number;
    maxDurationSeconds?: number;
    flipHorizontal?: boolean;
    trimStartSeconds?: number;
    trimEndSeconds?: number;
    voiceoverId?: string;
    voiceoverText?: string;
    ttsVoice?: Parameters<typeof renderFramedStockVideo>[0]["ttsVoice"];
    ttsVoiceUsed?: Parameters<typeof renderFramedStockVideo>[0]["ttsVoiceUsed"];
    ttsEmotion?: Parameters<typeof renderFramedStockVideo>[0]["ttsEmotion"];
    ttsSpeed?: Parameters<typeof renderFramedStockVideo>[0]["ttsSpeed"];
    voiceVolume?: number;
    voiceDelaySeconds?: number;
    voiceDurationPolicy?: Parameters<typeof renderFramedStockVideo>[0]["voiceDurationPolicy"];
    autoDucking?: boolean;
    patternInterruptZoom?: boolean;
    subtitleConfig?: Parameters<typeof renderFramedStockVideo>[0]["subtitleConfig"];
    socialCaption?: string;
    socialHashtags?: string[];
    autoAiScript?: boolean;
    autoHookHeadline?: boolean;
    autoSocialCaption?: boolean;
    includeBrandCta?: boolean;
    aiToneStyle?: Parameters<typeof renderFramedStockVideo>[0]["aiToneStyle"];
    engagementGoal?: Parameters<typeof renderFramedStockVideo>[0]["engagementGoal"];
    hookFormula?: Parameters<typeof renderFramedStockVideo>[0]["hookFormula"];
    commentTriggerEnabled?: boolean;
    useVisionAnalysis?: boolean;
    aiTopicHint?: string;
    usePinnedSettings?: boolean;
  } | null;

  if (!body?.stockVideoId) {
    return Response.json(
      { ok: false, message: "Stok video seçilmedi." },
      { status: 400 }
    );
  }

  if (body.flipHorizontal !== undefined && typeof body.flipHorizontal !== "boolean") {
    return Response.json({ ok: false, message: "Yatay çevir ayarı boolean olmalıdır." }, { status: 400 });
  }

  if (body.musicSelection) {
    try {
      validateMusicSelection(body.musicSelection);
    } catch {
      return Response.json(
        { ok: false, message: "Geçersiz müzik seçimi veya başlangıç noktası." },
        { status: 400 }
      );
    }
  }

  const db = getDatabase();
  let stockRow = db
    .prepare("SELECT id, name FROM stock_videos WHERE project_id = ? AND (id = ? OR drive_file_id = ?)")
    .get(projectId, body.stockVideoId, body.stockVideoId) as { id: string; name: string } | undefined;

  if (!stockRow && body.stockVideoId?.startsWith("studio_merge_")) {
    const mergeIdStr = body.stockVideoId.replace("studio_merge_", "");
    const studioDbPath = "/opt/data/sinematik-studio/data/huobao.sqlite3";
    if (fs.existsSync(studioDbPath)) {
      const sdb = new DatabaseSync(studioDbPath, { readOnly: true });
      const mRow = sdb.prepare(`
        SELECT m.id, e.episode_number, d.title as drama_title
        FROM video_merges m
        JOIN episodes e ON m.episode_id = e.id
        JOIN dramas d ON m.drama_id = d.id
        WHERE m.id = ? AND m.status = 'completed'
      `).get(mergeIdStr) as unknown as { id: number; episode_number: number | null; drama_title: string | null } | undefined;
      sdb.close();
      if (mRow) {
        stockRow = {
          id: body.stockVideoId,
          name: `${mRow.drama_title || "Sinematik"} - Bölüm ${mRow.episode_number || 1} (Tam Film)`,
        };
      }
    }
  }

  if (!stockRow) {
    return Response.json(
      { ok: false, message: "Stok video veritabanında bulunamadı." },
      { status: 404 }
    );
  }

  const jobId = crypto.randomUUID();
  const now = new Date().toISOString();
  const resolvedBody = resolveStockRenderWithPinnedSettings(db, projectId, body);
  const videoTitle = resolvedBody.headline?.trim() || `Stok Video - ${stockRow.name}`;

  const renderOptions = {
    jobId,
    projectId,
    stockVideoId: body.stockVideoId,
    frameStyle: (resolvedBody.frameStyle || "blur_padding") as FrameStyle,
    headline: resolvedBody.headline,
    subtitle: resolvedBody.subtitle,
    headlineColor: resolvedBody.headlineColor,
    subtitleColor: resolvedBody.subtitleColor,
    headlineFontSize: resolvedBody.headlineFontSize,
    subtitleFontSize: resolvedBody.subtitleFontSize,
    headlineBgColor: resolvedBody.headlineBgColor,
    accentColor: resolvedBody.accentColor,
    logoUrl: resolvedBody.logoUrl,
    logoPosition: resolvedBody.logoPosition,
    logoSize: resolvedBody.logoSize,
    showBrandName: resolvedBody.showBrandName,
    brandNameText: resolvedBody.brandNameText,
    brandNameLayout: resolvedBody.brandNameLayout,
    brandNameColor: resolvedBody.brandNameColor,
    customOverlayId: resolvedBody.customOverlayId,
    outroId: resolvedBody.outroId,
    musicTrack: resolvedBody.musicTrack,
    musicSelection: resolvedBody.musicSelection,
    originalVolume: resolvedBody.originalVolume,
    musicVolume: resolvedBody.musicVolume,
    maxDurationSeconds:
      typeof resolvedBody.maxDurationSeconds === "number" && resolvedBody.maxDurationSeconds > 0
        ? resolvedBody.maxDurationSeconds
        : undefined,
    flipHorizontal: resolvedBody.flipHorizontal === true,
    trimStartSeconds: typeof resolvedBody.trimStartSeconds === "number" ? resolvedBody.trimStartSeconds : 0,
    trimEndSeconds: typeof resolvedBody.trimEndSeconds === "number" ? resolvedBody.trimEndSeconds : 0,
    voiceoverId: resolvedBody.voiceoverId,
    voiceoverText: resolvedBody.voiceoverText,
    ttsVoice: resolvedBody.ttsVoice,
    ttsVoiceUsed: resolvedBody.ttsVoiceUsed,
    ttsEmotion: resolvedBody.ttsEmotion,
    ttsSpeed: resolvedBody.ttsSpeed,
    voiceVolume: resolvedBody.voiceVolume,
    voiceDelaySeconds: resolvedBody.voiceDelaySeconds,
    voiceDurationPolicy: resolvedBody.voiceDurationPolicy,
    autoDucking: resolvedBody.autoDucking,
    patternInterruptZoom: resolvedBody.patternInterruptZoom,
    subtitleConfig: resolvedBody.subtitleConfig as Parameters<typeof renderFramedStockVideo>[0]["subtitleConfig"],
    socialCaption: resolvedBody.socialCaption,
    socialHashtags: resolvedBody.socialHashtags,
    autoAiScript: resolvedBody.autoAiScript,
    autoHookHeadline: resolvedBody.autoHookHeadline,
    autoSocialCaption: resolvedBody.autoSocialCaption,
    includeBrandCta: resolvedBody.includeBrandCta,
    aiToneStyle: resolvedBody.aiToneStyle,
    engagementGoal: resolvedBody.engagementGoal,
    hookFormula: resolvedBody.hookFormula,
    commentTriggerEnabled: resolvedBody.commentTriggerEnabled,
    useVisionAnalysis: resolvedBody.useVisionAnalysis,
    aiTopicHint: resolvedBody.aiTopicHint,
  };

  // Pre-insert queued job so the Production Queue drawer immediately picks it up
  db.prepare(`
    INSERT INTO generation_jobs (id, project_id, type, provider, model, status, prompt, request_json, progress_json, created_at)
    VALUES (?, ?, 'video', 'local', 'ffmpeg-frame-engine', 'queued', ?, ?, ?, ?)
  `).run(
    jobId,
    projectId,
    `Stok videoya özel çerçeve ve başlık ekleme: ${videoTitle}`,
    JSON.stringify({
      ...renderOptions,
      sourceStockVideoId: stockRow.id,
      headline: body.headline?.trim() || "",
      subtitle: body.subtitle?.trim() || "",
      renderer: "ffmpeg-frame-engine",
    }),
    JSON.stringify({ percent: 10, phase: "queued", detail: "Stok video hazırlanıyor ve sıraya alındı..." }),
    now
  );

  // If async mode is requested, fire FIFO background worker so jobs process one by one
  if (body.async) {
    triggerProductionWorker();

    return Response.json({
      ok: true,
      queued: true,
      jobId,
      message: "Video render görevi üretim sırasına eklendi.",
    });
  }

  try {
    const result = await runInFifoQueue(jobId, () => renderFramedStockVideo(renderOptions));
    return Response.json({ ok: true, video: result, jobId });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return Response.json(
      { ok: false, message: msg },
      { status: err instanceof MusicDiscoveryError ? err.statusCode : 500 }
    );
  }
}
