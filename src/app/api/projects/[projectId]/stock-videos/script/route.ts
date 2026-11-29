import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { completeText, parseJsonResponse } from "@/lib/server/cliproxy-text";
import { getDatabase } from "@/lib/server/database";
import { ensureCachedVideo } from "@/lib/server/google-drive";
import {
  analyzeStockVideoKeyframes,
  buildStockScriptPrompt,
  sanitizeGeneratedStockScript,
  type StockScriptToneStyle,
} from "@/lib/server/stock-script-generator";
import type { BrandConcept } from "@/lib/brand-concept";
import {
  recommendedWordBudget,
  type StockEngagementGoal,
  type StockHookFormula,
} from "@/lib/subtitle-timing";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await context.params;
  const body = (await request.json().catch(() => null)) as {
    stockVideoId?: string;
    durationSeconds?: number;
    trimStartSeconds?: number;
    trimEndSeconds?: number;
    voiceSpeed?: number;
    toneStyle?: StockScriptToneStyle;
    userHint?: string;
    existingHeadline?: string;
    existingSubtitle?: string;
    autoHookHeadline?: boolean;
    autoSocialCaption?: boolean;
    includeBrandCta?: boolean;
    engagementGoal?: StockEngagementGoal;
    hookFormula?: StockHookFormula;
    commentTriggerEnabled?: boolean;
    useVisionAnalysis?: boolean;
  } | null;

  if (!body?.stockVideoId) {
    return Response.json({ ok: false, message: "Stok video seçilmedi." }, { status: 400 });
  }

  const db = getDatabase();
  const projectRow = db
    .prepare("SELECT name, brand_json, brand_concept_json FROM projects WHERE id = ?")
    .get(projectId) as { name?: string; brand_json?: string; brand_concept_json?: string } | undefined;

  if (!projectRow) {
    return Response.json({ ok: false, message: "Proje bulunamadı." }, { status: 404 });
  }

  let brand: Record<string, string> = {};
  let brandConcept: Partial<BrandConcept> = {};
  try {
    brand = JSON.parse(projectRow.brand_json || "{}") as Record<string, string>;
    if (!brand.brandName && projectRow.name) brand.brandName = projectRow.name;
  } catch {}
  try {
    brandConcept = JSON.parse(projectRow.brand_concept_json || "{}") as Partial<BrandConcept>;
  } catch {}

  let videoName = "Stok Video";
  let durationSeconds = typeof body.durationSeconds === "number" && body.durationSeconds > 0 ? body.durationSeconds : 15;
  let driveFileId = "";
  let localVideoPath = "";
  let parsedMeta: Record<string, unknown> = {};

  if (body.stockVideoId.startsWith("studio_merge_")) {
    const mergeId = body.stockVideoId.replace("studio_merge_", "");
    const studioDbPath = "/opt/data/sinematik-studio/data/huobao.sqlite3";
    if (fs.existsSync(studioDbPath)) {
      const sdb = new DatabaseSync(studioDbPath, { readOnly: true });
      const mRow = sdb
        .prepare(
          `SELECT m.title, m.merged_url, m.duration, e.episode_number, d.title as drama_title
           FROM video_merges m
           JOIN episodes e ON m.episode_id = e.id
           JOIN dramas d ON m.drama_id = d.id
           WHERE m.id = ? AND m.status = 'completed'`
        )
        .get(mergeId) as { title?: string; merged_url?: string; duration?: number; episode_number?: number; drama_title?: string } | undefined;
      sdb.close();
      if (mRow) {
        videoName = `${mRow.drama_title || "Sinematik"} - Bölüm ${mRow.episode_number || 1}`;
        if (!body.durationSeconds && mRow.duration) durationSeconds = Number(mRow.duration);
        if (mRow.merged_url) {
          const abs = path.join("/opt/data/sinematik-studio/data", mRow.merged_url);
          if (fs.existsSync(abs)) localVideoPath = abs;
        }
      }
    }
  } else {
    const stockRow = db
      .prepare("SELECT name, drive_file_id, duration_seconds, local_path, metadata_json FROM stock_videos WHERE project_id = ? AND (id = ? OR drive_file_id = ?)")
      .get(projectId, body.stockVideoId, body.stockVideoId) as {
      name: string;
      drive_file_id: string;
      duration_seconds?: number;
      local_path?: string;
      metadata_json?: string;
    } | undefined;

    if (!stockRow) {
      return Response.json({ ok: false, message: "Stok video bulunamadı." }, { status: 404 });
    }
    videoName = stockRow.name;
    driveFileId = stockRow.drive_file_id;
    if (!body.durationSeconds && stockRow.duration_seconds) durationSeconds = stockRow.duration_seconds;
    if (stockRow.local_path && fs.existsSync(stockRow.local_path)) localVideoPath = stockRow.local_path;
    try {
      parsedMeta = JSON.parse(stockRow.metadata_json || "{}") as Record<string, unknown>;
    } catch {}
  }

  let visualSummary = "";
  if (body.useVisionAnalysis) {
    try {
      if (!localVideoPath && driveFileId) {
        localVideoPath = (await ensureCachedVideo(driveFileId, projectId)).localPath;
      }
      if (localVideoPath && fs.existsSync(/*turbopackIgnore: true*/ localVideoPath)) {
        visualSummary = await analyzeStockVideoKeyframes({
          localVideoPath,
          durationSeconds,
          trimStartSeconds: body.trimStartSeconds,
          trimEndSeconds: body.trimEndSeconds,
        });
      }
    } catch {
      visualSummary = "";
    }
  }

  const voiceSpeed = typeof body.voiceSpeed === "number" && body.voiceSpeed >= 0.5 && body.voiceSpeed <= 2.0 ? body.voiceSpeed : 1.0;
  const autoHookHeadline = Boolean(body.autoHookHeadline);
  const autoSocialCaption = Boolean(body.autoSocialCaption);
  const includeBrandCta = body.includeBrandCta === true;
  const engagementGoal: StockEngagementGoal = ["balanced", "comments", "saves", "shares"].includes(body.engagementGoal || "")
    ? (body.engagementGoal as StockEngagementGoal)
    : "comments";
  const hookFormula: StockHookFormula = ["auto", "negative_curiosity", "contrarian", "result_first"].includes(body.hookFormula || "")
    ? (body.hookFormula as StockHookFormula)
    : "auto";
  const commentTriggerEnabled = body.commentTriggerEnabled !== false;
  const toneStyle: StockScriptToneStyle = ["hook_info", "problem_solution", "story", "punchy_cta"].includes(body.toneStyle || "")
    ? (body.toneStyle as StockScriptToneStyle)
    : "hook_info";

  const prompt = buildStockScriptPrompt({
    brand,
    brandConcept,
    videoName,
    videoMeta: {
      rawTitle: typeof parsedMeta.title === "string" ? parsedMeta.title : typeof parsedMeta.rawTitle === "string" ? parsedMeta.rawTitle : undefined,
      rawDescription: typeof parsedMeta.description === "string" ? parsedMeta.description : typeof parsedMeta.rawDescription === "string" ? parsedMeta.rawDescription : undefined,
      keywords: Array.isArray(parsedMeta.keywords) ? (parsedMeta.keywords as string[]) : undefined,
    },
    existingHeadline: body.existingHeadline,
    existingSubtitle: body.existingSubtitle,
    userHint: body.userHint,
    visualSummary,
    durationSeconds,
    voiceSpeed,
    toneStyle,
    autoHookHeadline,
    autoSocialCaption,
    includeBrandCta,
    engagementGoal,
    hookFormula,
    commentTriggerEnabled,
  });

  try {
    const { content } = await completeText(
      "Sen dikey sosyal medya videoları (Reels, TikTok, Shorts) için yüksek etkileşimli Türkçe dış ses senaryosu, kanca başlık ve paylaşım açıklaması üreten kıdemli kreatif direktörsün. Yalnızca geçerli JSON döndür.",
      prompt,
      { temperature: 0.65, maxTokens: 1200 }
    );
    const parsed = parseJsonResponse<{
      voiceoverText?: string;
      hookHeadline?: string;
      hookSubtitle?: string;
      socialDescription?: string;
      hashtags?: string[] | string;
    }>(content);

    const result = sanitizeGeneratedStockScript(parsed, {
      autoHookHeadline,
      autoSocialCaption,
      wordBudget: recommendedWordBudget(durationSeconds, voiceSpeed),
      visualSummary: visualSummary || undefined,
    });

    return Response.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ ok: false, message }, { status: 500 });
  }
}
