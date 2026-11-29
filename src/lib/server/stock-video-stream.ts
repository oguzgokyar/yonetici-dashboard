import fs from "node:fs";
import { Readable } from "node:stream";

export type StreamVideoRecord = {
  id: string;
  project_id: string;
  drive_file_id: string;
  name: string;
  mime_type?: string | null;
  local_path?: string | null;
};

export type StockVideoStreamDeps = {
  findVideo: (projectId: string, id: string) => Promise<StreamVideoRecord | undefined>;
  getCachedVideoPath: (fileId: string) => string | null;
  markCachedPath: (videoId: string, localPath: string) => Promise<void> | void;
  triggerBackgroundVideoCache: (
    fileId: string,
    projectId: string,
    onCached?: (localPath: string) => void
  ) => void;
  proxyDriveVideoRange: (options: {
    fileId: string;
    projectId: string;
    rangeHeader?: string | null;
    signal?: AbortSignal;
  }) => Promise<Response>;
};

function parseByteRange(rangeHeader: string, fileSize: number): { start: number; end: number } | "invalid" {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";

  let start = 0;
  let end = fileSize - 1;

  if (!rawStart && rawEnd) {
    const suffix = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(rawStart, 10);
    end = rawEnd ? Number.parseInt(rawEnd, 10) : fileSize - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || end < start) {
    return "invalid";
  }

  return { start, end: Math.min(end, fileSize - 1) };
}

function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header
    .split(",")
    .some((part) => {
      const token = part.trim();
      return token === etag || token === `W/${etag}` || token === "*";
    });
}

export function createStockVideoStreamHandler(deps: StockVideoStreamDeps) {
  return async (request: Request, projectId: string, id: string): Promise<Response> => {
    const video = await deps.findVideo(projectId, id);
    if (!video || video.project_id !== projectId) {
      return new Response("Video bulunamadı", { status: 404 });
    }

    let localPath: string | null = null;
    if (video.local_path && fs.existsSync(/*turbopackIgnore: true*/ video.local_path)) {
      const st = fs.statSync(/*turbopackIgnore: true*/ video.local_path);
      if (st.size > 1000) localPath = video.local_path;
    }
    if (!localPath) {
      localPath = deps.getCachedVideoPath(video.drive_file_id);
      if (localPath && !video.local_path) {
        await deps.markCachedPath(video.id, localPath);
      }
    }

    const contentType = video.mime_type || "video/mp4";
    const range = request.headers.get("range");

    // Fast path 1: Local disk cache HIT (with ETag, 304, Range 206, 416)
    if (localPath) {
      const stat = fs.statSync(/*turbopackIgnore: true*/ localPath);
      const fileSize = stat.size;
      const etag = `"stock-${video.id}-${fileSize}-${Math.floor(stat.mtimeMs)}"`;

      if (etagMatches(request.headers.get("if-none-match"), etag)) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etag,
            "Cache-Control": "private, max-age=86400",
          },
        });
      }

      if (range) {
        const parsed = parseByteRange(range, fileSize);
        if (parsed === "invalid") {
          return new Response(null, {
            status: 416,
            headers: {
              "Content-Range": `bytes */${fileSize}`,
              "Accept-Ranges": "bytes",
            },
          });
        }
        const chunkSize = parsed.end - parsed.start + 1;
        const fileStream = fs.createReadStream(/*turbopackIgnore: true*/ localPath, { start: parsed.start, end: parsed.end });
        return new Response(Readable.toWeb(fileStream) as unknown as BodyInit, {
          status: 206,
          headers: {
            "Content-Range": `bytes ${parsed.start}-${parsed.end}/${fileSize}`,
            "Accept-Ranges": "bytes",
            "Content-Length": String(chunkSize),
            "Content-Type": contentType,
            "Cache-Control": "private, max-age=86400",
            ETag: etag,
          },
        });
      }

      const fileStream = fs.createReadStream(/*turbopackIgnore: true*/ localPath);
      return new Response(Readable.toWeb(fileStream) as unknown as BodyInit, {
        status: 200,
        headers: {
          "Content-Length": String(fileSize),
          "Content-Type": contentType,
          "Accept-Ranges": "bytes",
          "Cache-Control": "private, max-age=86400",
          ETag: etag,
          "Content-Disposition": `inline; filename="${encodeURIComponent(video.name)}"`,
        },
      });
    }

    // Fast path 2: Cache MISS — stream Range immediately from Drive while warming disk cache once
    deps.triggerBackgroundVideoCache(video.drive_file_id, projectId, (savedPath) => {
      void Promise.resolve(deps.markCachedPath(video.id, savedPath)).catch(() => {});
    });

    try {
      const driveRes = await deps.proxyDriveVideoRange({
        fileId: video.drive_file_id,
        projectId,
        rangeHeader: range,
        signal: request.signal,
      });

      if (!driveRes.ok && driveRes.status !== 206) {
        const errText = await driveRes.text().catch(() => "");
        return new Response(`Video yüklenirken hata (${driveRes.status}): ${errText}`, {
          status: driveRes.status >= 400 ? driveRes.status : 502,
        });
      }

      const headers = new Headers();
      headers.set("Content-Type", driveRes.headers.get("content-type") || contentType);
      headers.set("Accept-Ranges", "bytes");
      headers.set("Cache-Control", "private, max-age=3600");
      const contentRange = driveRes.headers.get("content-range");
      if (contentRange) headers.set("Content-Range", contentRange);
      const contentLength = driveRes.headers.get("content-length");
      if (contentLength) headers.set("Content-Length", contentLength);

      return new Response(driveRes.body, {
        status: driveRes.status,
        headers,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return new Response(`Video yüklenirken hata: ${message}`, { status: 500 });
    }
  };
}
