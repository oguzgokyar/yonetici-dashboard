import { getDatabase } from "@/lib/server/database";
import {
  getCachedVideoPath,
  proxyDriveVideoRange,
  triggerBackgroundVideoCache,
} from "@/lib/server/google-drive";
import { createStockVideoStreamHandler, type StreamVideoRecord } from "@/lib/server/stock-video-stream";

export const runtime = "nodejs";
export const maxDuration = 120;

const handleStream = createStockVideoStreamHandler({
  findVideo: async (projectId, id) => {
    return getDatabase()
      .prepare("SELECT id, project_id, drive_file_id, name, mime_type, local_path FROM stock_videos WHERE project_id = ? AND (id = ? OR drive_file_id = ?)")
      .get(projectId, id, id) as unknown as StreamVideoRecord | undefined;
  },
  getCachedVideoPath,
  markCachedPath: (videoId, localPath) => {
    try {
      getDatabase().prepare("UPDATE stock_videos SET local_path = ? WHERE id = ?").run(localPath, videoId);
    } catch {}
  },
  triggerBackgroundVideoCache,
  proxyDriveVideoRange,
});

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string; id: string }> }
) {
  const { projectId, id } = await context.params;
  const url = new URL(request.url);
  if (url.searchParams.get("info") === "true") {
    const video = getDatabase()
      .prepare("SELECT * FROM stock_videos WHERE project_id = ? AND (id = ? OR drive_file_id = ?)")
      .get(projectId, id, id);
    if (!video) {
      return new Response("Video bulunamadı", { status: 404 });
    }
    return Response.json({ ok: true, video });
  }

  return handleStream(request, projectId, id);
}
