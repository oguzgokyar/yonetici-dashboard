import fs from "node:fs";
import { resolveVoiceoverFilePath } from "@/lib/server/stock-voiceover-cache";

export const runtime = "nodejs";

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string; voiceoverId: string }> }
) {
  const { voiceoverId } = await context.params;
  const filePath = resolveVoiceoverFilePath(voiceoverId);
  if (!filePath) return new Response("Ses dosyası bulunamadı", { status: 404 });

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = request.headers.get("range");

  if (range) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = Number.parseInt(parts[0], 10);
    const end = parts[1] ? Number.parseInt(parts[1], 10) : fileSize - 1;
    const chunkSize = end - start + 1;
    const stream = fs.createReadStream(filePath, { start, end });
    // @ts-expect-error Node stream to Web ReadableStream
    return new Response(stream, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${end}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkSize),
        "Content-Type": "audio/mpeg",
      },
    });
  }

  const stream = fs.createReadStream(filePath);
  // @ts-expect-error Node stream to Web ReadableStream
  return new Response(stream, {
    headers: {
      "Content-Length": String(fileSize),
      "Content-Type": "audio/mpeg",
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
