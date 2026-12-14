import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getDatabase } from "@/lib/server/database";
import { resolvePostPreviewSource, type PostMediaRow } from "@/lib/server/post-media";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const thumbDir = path.join(process.cwd(), ".data", "video-thumbs");
const MAX_CHUNK = 2 * 1024 * 1024;

type Context = { params: Promise<{ projectId: string; postId: string }> };

/** Paylaşım Planı önizlemesi: gönderinin uygulama içi kaynağına yönlendirir ya da yerel kuyruk dosyasını akıtır. */
export async function GET(request: Request, context: Context) {
  const { projectId, postId } = await context.params;
  const row = getDatabase()
    .prepare(
      "SELECT id, project_id, content_type, media_url, local_path, source_media_url, media_package_id FROM content_posts WHERE id = ? AND project_id = ?"
    )
    .get(postId, projectId) as PostMediaRow | undefined;
  if (!row) return new Response("Gönderi bulunamadı", { status: 404 });

  const source = resolvePostPreviewSource(getDatabase(), row);
  if (!source) return new Response("Önizleme kaynağı yok", { status: 404 });

  const isThumb = new URL(request.url).searchParams.get("thumb") === "1";

  if (source.kind === "app") {
    // Göreli Location: reverse proxy arkasında iç host adresinin sızmasını önler.
    return new Response(null, {
      status: 302,
      headers: { Location: isThumb ? source.thumbUrl : source.url, "Cache-Control": "private, max-age=300" },
    });
  }

  if (isThumb) {
    const thumbPath = path.join(thumbDir, `post-${row.id}.webp`);
    if (!fs.existsSync(thumbPath)) {
      try {
        fs.mkdirSync(thumbDir, { recursive: true });
        await execFileAsync(
          "ffmpeg",
          ["-y", "-ss", "00:00:00.5", "-i", source.filePath, "-vframes", "1", "-vf", "scale=360:-1", "-c:v", "libwebp", "-quality", "75", thumbPath],
          { timeout: 10_000 }
        );
      } catch {
        return new Response("Küçük resim üretilemedi", { status: 404 });
      }
    }
    return new Response(fs.readFileSync(thumbPath), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" },
    });
  }

  const fileSize = fs.statSync(source.filePath).size;
  const range = request.headers.get("range");
  let start = 0;
  let end = fileSize - 1;
  let status = 200;
  if (range) {
    const [rawStart, rawEnd] = range.replace(/bytes=/, "").split("-");
    start = Number.parseInt(rawStart, 10) || 0;
    end = rawEnd ? Math.min(Number.parseInt(rawEnd, 10), fileSize - 1) : Math.min(start + MAX_CHUNK - 1, fileSize - 1);
    if (start >= fileSize || start > end) {
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${fileSize}` } });
    }
    status = 206;
  }

  const fileStream = fs.createReadStream(source.filePath, { start, end });
  const stream = new ReadableStream({
    start(controller) {
      fileStream.on("data", (chunk) => controller.enqueue(chunk));
      fileStream.on("end", () => controller.close());
      fileStream.on("error", (err) => controller.error(err));
    },
    cancel() {
      fileStream.destroy();
    },
  });

  return new Response(stream, {
    status,
    headers: {
      "Content-Type": source.mimeType,
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, max-age=3600",
      ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${fileSize}` } : {}),
    },
  });
}
