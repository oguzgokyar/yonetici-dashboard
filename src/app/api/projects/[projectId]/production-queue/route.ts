import { NextRequest, NextResponse } from "next/server";
import { getDatabase } from "@/lib/server/database";
import { triggerProductionWorker } from "@/lib/server/production-worker";

export const runtime = "nodejs";

export interface ProductionQueueItem {
  id: string;
  projectId: string;
  projectName?: string;
  type: "canva" | "image" | "video" | "video-layer" | "google-vids" | "other";
  typeLabel: string;
  status: "queued" | "dispatching" | "running" | "rendering" | "exporting" | "uploading" | "complete" | "failed";
  prompt: string;
  model: string;
  progressPercent: number;
  progressDetail: string;
  phase: string;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
  previewUrl?: string | null;
  canvaEditUrl?: string | null;
  itemCount?: number;
  isDirectMcp?: boolean;
  sourceStockVideoId?: string;
}

type RequestData = { contentType?: string; prompt?: string; renderer?: string; sourceStockVideoId?: string };
type ResponseData = { assets?: Array<{ url?: string }>; videoUrl?: string; url?: string };
type PackageData = {
  id?: string;
  generation_job_id?: string;
  title?: string;
  cover_asset_id?: string;
  item_count?: number;
  canva_edit_url?: string;
  video_url?: string;
};

type DbJobRow = {
  id: string;
  project_id: string;
  type: "canva" | "image" | "video" | "video-layer" | "google-vids" | "other";
  provider: string;
  model: string;
  status: "queued" | "dispatching" | "running" | "rendering" | "exporting" | "uploading" | "complete" | "failed";
  prompt: string;
  request_json: string;
  response_json: string;
  progress_json: string;
  error: string | null;
  created_at: string;
  completed_at: string | null;
};

function resolveTypeLabel(type: string, requestData: RequestData, model?: string): string {
  if (type === "canva") {
    if (model === "canva-mcp-refine") return "🪄 Canva Düzen Onarımı";
    if (model === "canva-mcp-sync") return "🔄 Canva Eşitleme";
    if ((requestData as any)?.mode === "canva_video_export") return "🎬 Canva Video (FIFO)";
    const cType = requestData?.contentType || "";
    if (cType.includes("carousel")) return "Canva Karosel";
    if (cType.includes("story")) return "Canva Story";
    if (cType.includes("video") || cType.includes("reels")) return "Canva Video";
    return "Canva Tasarım";
  }
  if (type === "google-vids") return "🎬 Google Vids (FIFO)";
  if (type === "image") return "AI Görsel";
  if (type === "video") {
    if (model === "rss-video-composer" || (requestData as any)?.isRssVideo || requestData?.renderer === "rss-video-composer") {
      return "📰 RSS Video (FIFO)";
    }
    if (requestData?.renderer === "ffmpeg-frame-engine" || requestData?.sourceStockVideoId) {
      return "🎬 Stok Video Render (FIFO)";
    }
    return "Motion Video";
  }
  if (type === "video-layer") return "Video Katmanı";
  return "İçerik Üretimi";
}

function extractPreviewUrl(type: string, responseData: ResponseData, packageRow?: PackageData, jobId?: string): string | null {
  if (type === "canva") {
    if (responseData?.videoUrl) return responseData.videoUrl;
    if (packageRow) {
      if (packageRow.video_url) return packageRow.video_url;
      if (packageRow.cover_asset_id) return `/api/assets/${packageRow.cover_asset_id}`;
    }
  }
  if (type === "image" && Array.isArray(responseData?.assets) && responseData.assets.length > 0) {
    return responseData.assets[0]?.url || null;
  }
  if (type === "video" || type === "google-vids") {
    if (jobId) return `/api/videos/${jobId}?thumb=1`;
    return responseData?.videoUrl || responseData?.url || null;
  }
  return null;
}

// GET: Fetch in-flight (running/queued) and last 10 completed production items
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const db = getDatabase()!;

  // Her kuyruk sorgusunda bekleyen işleri canlandırmak için arka plan işçisini tetikle
  try {
    triggerProductionWorker();
  } catch {}

  // 1. Fetch in-flight (active/queued) jobs
  // Not: Tamamlanmış veya galeriye başarıyla aktarılmış işler aktif sırada tutulmaz.
  const inFlightRows = db.prepare(`
    SELECT id, project_id, type, provider, model, status, prompt, request_json, response_json, progress_json, error, created_at, completed_at
    FROM generation_jobs
    WHERE project_id = ? AND status IN ('queued', 'dispatching', 'running', 'rendering', 'exporting', 'uploading')
      AND type IN ('canva', 'image', 'video', 'video-layer', 'google-vids')
    ORDER BY created_at ASC, rowid ASC
  `).all(projectId) as unknown as DbJobRow[];

  // 2. Fetch completed/failed jobs (Limit 10)
  // Not: Galeriye/medya arşivine başarıyla düşenler (complete) aktif sıradan çıkar, yalnızca geçmiş/bitti sekmesinde yer alır.
  const completedRows = db.prepare(`
    SELECT id, project_id, type, provider, model, status, prompt, request_json, response_json, progress_json, error, created_at, completed_at
    FROM generation_jobs
    WHERE project_id = ? AND status IN ('complete', 'failed')
      AND type IN ('canva', 'image', 'video', 'video-layer', 'google-vids')
    ORDER BY COALESCE(completed_at, created_at) DESC
    LIMIT 10
  `).all(projectId) as unknown as DbJobRow[];

  // Helper map for project names
  const projectRows = db.prepare("SELECT id, name FROM projects").all() as { id: string; name: string }[];
  const projectMap = new Map(projectRows.map((p) => [p.id, p.name]));

  // Helper map for media_packages if canva jobs exist
  const canvaJobIds: string[] = [];
  const directPkgIds: string[] = [];
  for (const r of [...inFlightRows, ...completedRows]) {
    if (r.type === "canva") {
      canvaJobIds.push(r.id);
      try {
        const parsed = JSON.parse(r.request_json || "{}");
        if (parsed.packageId) directPkgIds.push(parsed.packageId);
      } catch {}
    }
  }

  const packageMap = new Map<string, PackageData>();
  if (canvaJobIds.length > 0 || directPkgIds.length > 0) {
    const allIds = Array.from(new Set([...canvaJobIds, ...directPkgIds]));
    const placeholders = allIds.map(() => "?").join(",");
    const pkgs = db.prepare(`
      SELECT id, generation_job_id, title, cover_asset_id, item_count, canva_edit_url, video_url
      FROM media_packages
      WHERE generation_job_id IN (${placeholders}) OR id IN (${placeholders})
    `).all(...allIds, ...allIds) as unknown as PackageData[];
    for (const p of pkgs) {
      if (p.generation_job_id) packageMap.set(p.generation_job_id, p);
      if (p.id) packageMap.set(p.id, p);
    }
  }

  function mapRow(row: DbJobRow): ProductionQueueItem {
    let req: RequestData = {};
    let res: ResponseData = {};
    let prog: { percent?: number; detail?: string; phase?: string } = {};
    try { req = JSON.parse(row.request_json || "{}"); } catch {}
    try { res = JSON.parse(row.response_json || "{}"); } catch {}
    try { prog = JSON.parse(row.progress_json || "{}"); } catch {}

    const pkg = packageMap.get(row.id) || ((req as any)?.packageId ? packageMap.get((req as any).packageId) : undefined);
    const progressPercent = typeof prog.percent === "number"
      ? prog.percent
      : (row.status === "complete" ? 100 : (row.status === "queued" ? 5 : 45));

    const isDirectMcp = Boolean(row.model?.includes("mcp") || row.model === "canva-mcp-refine" || row.model === "canva-mcp-sync");

    let displayPrompt = row.prompt || req.prompt || "İçerik üretimi";
    // Strip redundant project prefix if present, e.g. "[Atölye Hanem] "
    displayPrompt = displayPrompt.replace(/^\[[^\]]+\]\s*/, "");

    // If it's a refine job and displays generic "Carousel", enrich with the real topic
    if (row.model === "canva-mcp-refine" && displayPrompt.startsWith("Carousel")) {
      try {
        const origJobId = pkg?.generation_job_id;
        if (origJobId) {
          const origRow = db.prepare("SELECT prompt FROM generation_jobs WHERE id=?").get(origJobId) as { prompt?: string } | undefined;
          if (origRow?.prompt) {
            const clean = origRow.prompt.trim();
            const match = clean.match(/^(?:BAŞLIK|Başlık|Konu|TITLE|Title)\s*:\s*([^\n\r]+)/i);
            const headline = match?.[1]?.trim() || clean.split(/[\r\n]+/)[0]?.trim();
            if (headline && headline.length > 5) {
              const dashIdx = displayPrompt.indexOf("—");
              const suffix = dashIdx !== -1 ? displayPrompt.slice(dashIdx) : "— 🪄 AI Düzen Onarımı";
              displayPrompt = `${headline.slice(0, 65)} ${suffix}`;
            }
          }
        }
      } catch {}
    }

    return {
      id: row.id,
      projectId: row.project_id,
      type: row.type,
      typeLabel: resolveTypeLabel(row.type, req, row.model),
      status: row.status,
      prompt: displayPrompt,
      model: row.model || "Hermes Agent",
      progressPercent,
      progressDetail: prog.detail || (row.status === "queued" ? "Sırada bekliyor..." : (row.status === "complete" ? "Tamamlandı" : (isDirectMcp ? "Canva MCP ile doğrudan işleniyor..." : "Üretiliyor..."))),
      phase: prog.phase || row.status,
      createdAt: row.created_at,
      completedAt: row.completed_at,
      error: row.error,
      previewUrl: extractPreviewUrl(row.type, res, pkg, row.id),
      canvaEditUrl: pkg?.canva_edit_url || null,
      itemCount: pkg?.item_count || (res.assets?.length ?? 1),
      isDirectMcp,
      sourceStockVideoId: req.sourceStockVideoId || undefined,
    };
  }

  const queue = inFlightRows.map(mapRow);
  const completed = completedRows.map(mapRow);

  return NextResponse.json({
    ok: true,
    activeCount: queue.length,
    queue,
    completed,
  });
}

// DELETE: Cancel / dismiss a production job
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId");

  if (!jobId) {
    return NextResponse.json({ ok: false, message: "jobId gereklidir." }, { status: 400 });
  }

  const db = getDatabase()!;
  const row = db.prepare("SELECT id, status FROM generation_jobs WHERE id = ? AND project_id = ?").get(jobId, projectId) as { id: string; status: string } | undefined;
  if (!row) {
    return NextResponse.json({ ok: false, message: "Görev bulunamadı." }, { status: 404 });
  }

  const now = new Date().toISOString();
  if (["queued", "dispatching", "running", "rendering", "exporting", "uploading", "video_exporting", "coordination_uncertain"].includes(row.status)) {
    db.prepare(`
      UPDATE generation_jobs
      SET status = 'failed', error = 'Kullanıcı tarafından iptal edildi.', completed_at = ?
      WHERE id = ? AND project_id = ?
    `).run(now, jobId, projectId);
  } else {
    // Delete record if already completed/failed
    db.prepare("DELETE FROM generation_jobs WHERE id = ? AND project_id = ?").run(jobId, projectId);
  }

  // Release any lingering Canva coordination locks if applicable
  if (row.id) {
    try {
      const { finishCanvaCoordination } = await import("@/lib/server/production-worker");
      await finishCanvaCoordination(row.id);
    } catch {}
  }

  return NextResponse.json({ ok: true, message: "Üretim kaydı güncellendi / iptal edildi." });
}
