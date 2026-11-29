import {
  generateStockScriptForVideo,
  type StockScriptToneStyle,
} from "@/lib/server/stock-script-generator";
import type { StockEngagementGoal, StockHookFormula } from "@/lib/subtitle-timing";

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

  try {
    const result = await generateStockScriptForVideo({
      projectId,
      stockVideoId: body.stockVideoId,
      durationSeconds: body.durationSeconds,
      trimStartSeconds: body.trimStartSeconds,
      trimEndSeconds: body.trimEndSeconds,
      voiceSpeed: body.voiceSpeed,
      toneStyle: body.toneStyle,
      userHint: body.userHint,
      existingHeadline: body.existingHeadline,
      existingSubtitle: body.existingSubtitle,
      autoHookHeadline: Boolean(body.autoHookHeadline),
      autoSocialCaption: Boolean(body.autoSocialCaption),
      includeBrandCta: body.includeBrandCta === true,
      engagementGoal: body.engagementGoal,
      hookFormula: body.hookFormula,
      commentTriggerEnabled: body.commentTriggerEnabled,
      useVisionAnalysis: Boolean(body.useVisionAnalysis),
    });

    return Response.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = message === "Proje bulunamadı." || message === "Stok video bulunamadı." ? 404 : 500;
    return Response.json({ ok: false, message }, { status });
  }
}
