import { getDatabase } from "@/lib/server/database";
import {
  planCinematicStoryboard,
  type CinematicVisualMood,
  type TargetDurationRange,
  type NarrativeMode,
  type StoryboardResponse,
} from "@/lib/server/cinematic-prompt-director";

export const runtime = "nodejs";
export const maxDuration = 180;

type Context = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, context: Context) {
  try {
    const { projectId } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      topic?: string;
      visualMood?: CinematicVisualMood;
      targetDuration?: TargetDurationRange;
      aspectRatio?: "9:16" | "16:9" | "1:1";
      narrativeMode?: NarrativeMode;
      includeMusic?: boolean;
      revisionFeedback?: string;
      currentStoryboard?: StoryboardResponse;
      sceneDurations?: number[];
      engine?: "vids" | "flow";
    };

    const topic = (body.topic || "").trim();
    if (!topic) {
      return Response.json(
        { ok: false, message: "Lütfen bir video konusu veya fikri girin." },
        { status: 400 }
      );
    }

    const db = getDatabase();
    const project = db
      .prepare("SELECT name, brand_json, brand_concept_json FROM projects WHERE id = ?")
      .get(projectId) as { name?: string; brand_json?: string; brand_concept_json?: string } | undefined;

    if (!project) {
      return Response.json(
        { ok: false, message: "Proje bulunamadı." },
        { status: 404 }
      );
    }

    let brandName = project.name || "";
    let brandConcept: Record<string, string> | undefined;
    try {
      const brand = JSON.parse(project.brand_json || "{}") as { brandName?: string };
      if (brand.brandName) brandName = brand.brandName;
      if (project.brand_concept_json) {
        brandConcept = JSON.parse(project.brand_concept_json) as Record<string, string>;
      }
    } catch {
      // ignore
    }

    const storyboard = await planCinematicStoryboard({
      topic,
      visualMood: body.visualMood,
      targetDuration: body.targetDuration,
      aspectRatio: body.aspectRatio,
      narrativeMode: body.narrativeMode,
      includeMusic: body.includeMusic,
      brandName,
      brandConcept,
      revisionFeedback: body.revisionFeedback,
      currentStoryboard: body.currentStoryboard,
      sceneDurations: Array.isArray(body.sceneDurations) ? body.sceneDurations.map(Number) : undefined,
      engine: body.engine === "vids" ? "vids" : "flow",
    });

    return Response.json({
      ok: true,
      storyboard,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Senaryo oluşturulurken hata oluştu.";
    return Response.json({ ok: false, message }, { status: 500 });
  }
}
