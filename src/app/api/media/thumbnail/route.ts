import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import dns from "node:dns/promises";
import net from "node:net";
import { getOpenPostStoredConfig } from "@/lib/server/openpost-client";

const execAsync = promisify(exec);

export const runtime = "nodejs";

const CACHE_DIR = path.join(process.cwd(), ".data", "video-thumbs");
// Retired Postiz publisher hosts; old content_posts rows may still reference them.
const RETIRED_PUBLISHER_URLS = ["http://postiz.43.131.47.253.sslip.io", "http://10.0.1.1:4007"];

function isPrivateAddress(address: string): boolean {
  if (net.isIPv6(address)) {
    const a = address.toLowerCase();
    if (a.startsWith("::ffff:")) return isPrivateAddress(a.slice(7));
    return a === "::1" || a === "::" || a.startsWith("fc") || a.startsWith("fd") || a.startsWith("fe80");
  }
  const [a, b] = address.split(".").map(Number);
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Uzak adres yalnızca herkese açık bir hosta işaret ediyorsa çekilir.
 * Yayıncı (OpenPost) medya adresleri kimlik doğrulamalıdır; denemek yalnızca zaman aşımı üretir.
 * Kaldırılan Postiz'in eski adresleri de eski kayıtlarda kalabildiği için engellenir.
 */
async function isFetchableRemote(value: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  const publisherHosts = [getOpenPostStoredConfig().baseUrl, ...RETIRED_PUBLISHER_URLS].map(hostOf).filter(Boolean);
  if (publisherHosts.includes(host)) return false;
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  try {
    const records = await dns.lookup(host, { all: true });
    return records.length > 0 && records.every((r) => !isPrivateAddress(r.address));
  } catch {
    return false;
  }
}

function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mediaUrl = searchParams.get("url");

  if (!mediaUrl) {
    return new NextResponse("Missing url parameter", { status: 400 });
  }

  ensureCacheDir();

  // Create unique hash for url
  const hash = crypto.createHash("md5").update(mediaUrl).digest("hex");
  const thumbPath = path.join(CACHE_DIR, `${hash}.webp`);

  if (fs.existsSync(thumbPath)) {
    const bytes = fs.readFileSync(thumbPath);
    return new NextResponse(bytes, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    });
  }

  try {
    let sourcePath = "";
    let tmpDownloadPath = "";

    if (mediaUrl.startsWith("/api/videos/")) {
      const vidId = mediaUrl.replace("/api/videos/", "").split("?")[0];
      const localMp4 = path.join(process.cwd(), ".data", "video-renders", `${vidId}.mp4`);
      if (fs.existsSync(localMp4)) {
        sourcePath = localMp4;
      }
    } else if (mediaUrl.startsWith("/api/assets/")) {
      const assetId = mediaUrl.replace("/api/assets/", "").split("?")[0];
      const localAsset = path.join(process.cwd(), ".data", "assets", `${assetId}.mp4`);
      if (fs.existsSync(localAsset)) {
        sourcePath = localAsset;
      }
    }

    if (!sourcePath) {
      if ((mediaUrl.startsWith("http://") || mediaUrl.startsWith("https://")) && (await isFetchableRemote(mediaUrl))) {
        // Download small piece or full video to generate thumbnail
        const res = await fetch(mediaUrl, {
          headers: { Range: "bytes=0-3000000" }, // fetch first 3MB
          signal: AbortSignal.timeout(10000),
          redirect: "error", // yönlendirme ile iç ağa sıçramayı engeller
        });

        if (res.ok) {
          tmpDownloadPath = path.join(CACHE_DIR, `tmp_${hash}.mp4`);
          const buf = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(tmpDownloadPath, buf);
          sourcePath = tmpDownloadPath;
        } else {
          // Fallback to full fetch if range not supported
          const fullRes = await fetch(mediaUrl, { signal: AbortSignal.timeout(15000), redirect: "error" });
          if (fullRes.ok) {
            tmpDownloadPath = path.join(CACHE_DIR, `tmp_${hash}.mp4`);
            const buf = Buffer.from(await fullRes.arrayBuffer());
            fs.writeFileSync(tmpDownloadPath, buf);
            sourcePath = tmpDownloadPath;
          }
        }
      }
    }

    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return new NextResponse("Video source could not be resolved", { status: 404 });
    }

    // Generate webp thumbnail via ffmpeg
    const cmd = `ffmpeg -y -ss 00:00:00.5 -i "${sourcePath}" -vframes 1 -vf "scale=360:-1" -c:v libwebp -quality 75 "${thumbPath}"`;
    await execAsync(cmd, { timeout: 10000 });

    if (tmpDownloadPath && fs.existsSync(tmpDownloadPath)) {
      try { fs.unlinkSync(tmpDownloadPath); } catch {}
    }

    if (fs.existsSync(thumbPath)) {
      const bytes = fs.readFileSync(thumbPath);
      return new NextResponse(bytes, {
        headers: {
          "Content-Type": "image/webp",
          "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
        },
      });
    }

    return new NextResponse("Failed to generate thumbnail", { status: 500 });
  } catch (err) {
    console.error("[Media Thumbnail API Error]:", err);
    return new NextResponse("Thumbnail generation error", { status: 500 });
  }
}
