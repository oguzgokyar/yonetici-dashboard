import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getDatabase } from "@/lib/server/database";
import { renderAnimatedCreative } from "@/lib/server/local-remotion-renderer";
import { runInFifoQueue } from "@/lib/server/production-worker";
import type { AnimatedCreativeProps, MotionStyle } from "@/remotion/types";

export const runtime = "nodejs";
export const maxDuration = 300;

type ImageAsset = { id: string; url: string; mimeType: string };
type ImageJobRow = { response_json: string };
type VideoJobRow = { id: string; request_json: string; response_json: string; created_at: string; completed_at: string | null };

function parseAssets(value: string) {
  try { return (JSON.parse(value) as { assets?: ImageAsset[] }).assets || []; }
  catch { return []; }
}

function findAsset(projectId: string, assetId: string) {
  const rows = getDatabase().prepare("SELECT id, request_json, response_json FROM generation_jobs WHERE project_id=? AND type='image' AND status='complete'").all(projectId) as unknown as (ImageJobRow & { request_json?: string })[];
  const validRows = rows.filter((r) => {
    try {
      const req = JSON.parse(r.request_json || "{}");
      return req.isCharacterAnchor !== true;
    } catch {
      return true;
    }
  });
  return validRows.flatMap((row) => parseAssets(row.response_json)).find((asset) => asset.id === assetId);
}

function assetDataUrl(asset: ImageAsset) {
  const assetDir = path.join(process.cwd(), ".data", "assets");
  const metadata = JSON.parse(fs.readFileSync(path.join(assetDir, `${asset.id}.json`), "utf8")) as { mimeType?: string; extension?: string };
  const mimeType = metadata.mimeType || asset.mimeType || "image/png";
  const bytes = fs.readFileSync(path.join(assetDir, `${asset.id}.${metadata.extension || "png"}`));
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

function localUrlToDataUrl(url: string | undefined) {
  if (!url || url.startsWith("data:")) return url;
  const id = url.match(/^\/api\/assets\/([a-f0-9-]{36})$/i)?.[1];
  if (!id) throw new Error("Katman varlığı geçersiz.");
  return assetDataUrl({ id, url, mimeType: "image/png" });
}

export async function GET(request: Request) {
  const projectId = new URL(request.url).searchParams.get("projectId")?.trim();
  if (!projectId) return Response.json({ ok: false, message: "Proje gerekli." }, { status: 400 });
  const rows = getDatabase().prepare("SELECT id, type, model, status, request_json, response_json, created_at, completed_at FROM generation_jobs WHERE project_id=? AND type IN ('video', 'google-vids', 'flow-video') AND status='complete' ORDER BY created_at DESC LIMIT 50").all(projectId) as unknown as (VideoJobRow & { type?: string; model?: string; status?: string })[];
  const validRows = rows.filter((row) => {
    try {
      const req = JSON.parse(row.request_json || "{}");
      // Sinematik Stüdyo sahne kesitleri ve ara klipler bölüm videosuna dönüşmeden arşivde listelenmez
      if (req.isSceneClip || req.scope === "scene_clip") return false;
      // isDraftScene yalnızca iş henüz tamamlanmamışsa filtrelenir; tamamlanmış Flow videoları arşivde listelenir
      if (req.isDraftScene && row.status !== "complete") return false;
      if (req.isDraftScene && req.engine === "flow") {
        const resObj = JSON.parse(row.response_json || "{}");
        if (!resObj.masterVideoUrl && !(resObj.readyScenes > 0)) return false;
      }
    } catch { /* ignore */ }
    return true;
  });
  const videos = validRows.map((row) => {
    let idea: { id?: string; title?: string; concept?: string } | undefined;
    let sourceTopic: string | undefined;
    let sourceAssetId: string | undefined;
    let durationSeconds: number | undefined;
    let motionStyle: string | undefined;
    let isStockRender = false;
    let isRssVideo = row.model === "rss-video-composer";
    const isGoogleVids = row.type === "google-vids";
    const isFlowVideo = row.type === "flow-video";
    let googleVidsUrl: string | undefined;
    let metadata: Record<string, unknown> | undefined;
    let rssStoryboard: Record<string, unknown> | undefined;
    let rssEditingConfig: Record<string, unknown> | undefined;
    let narrativeStyle: string | undefined;

    try {
      const requestState = JSON.parse(row.request_json || "{}");
      sourceAssetId = requestState.sourceAssetId;
      durationSeconds = requestState.durationSeconds;
      motionStyle = requestState.motionStyle || (isGoogleVids ? requestState.visualMood : undefined);
      idea = requestState.idea;
      sourceTopic = requestState.sourceTopic || requestState.topic;
      metadata = requestState.metadata;
      if (requestState.isRssVideo || requestState.renderer === "rss-video-composer") {
        isRssVideo = true;
        rssStoryboard = requestState.storyboard;
        rssEditingConfig = requestState.videoEditingConfig;
        narrativeStyle = requestState.narrativeStyle;
      }
      isStockRender = Boolean(
        !isRssVideo &&
        (requestState.stockVideoId ||
          requestState.sourceStockVideoId ||
          requestState.renderer === "ffmpeg-frame-engine" ||
          row.model === "ffmpeg-frame-engine")
      );
    } catch { /* ignore */ }

    const responseState = JSON.parse(row.response_json || "{}");
    if (isGoogleVids || responseState.isGoogleVids) {
      googleVidsUrl = responseState.googleVidsUrl;
      if (!googleVidsUrl) {
        try {
          const req = JSON.parse(row.request_json || "{}");
          if (req.googleVidsUrl) googleVidsUrl = req.googleVidsUrl;
        } catch {}
      }
    }

    let storyboard: Record<string, unknown> | undefined;
    let vidsTopic: string | undefined;
    if (isGoogleVids) {
      try {
        const req = JSON.parse(row.request_json || "{}");
        vidsTopic = req.topic || req.title;
        if (req.scenes && Array.isArray(req.scenes)) {
          const visualAnchors: Record<string, unknown> = req.visualAnchors ? { ...req.visualAnchors } : {};
          if (req.characterAnchor && !visualAnchors.person) {
            visualAnchors.person = {
              name: req.characterAnchor.name,
              descriptionTr: req.characterAnchor.archetypeTr,
              visualPromptEn: req.characterAnchor.masterVisualPromptEn || req.characterAnchor.fixedTraitsEn,
              imageUrl: req.characterAnchor.referenceImageUrl,
            };
          } else if (req.characterAnchor?.referenceImageUrl && visualAnchors.person && !(visualAnchors.person as { imageUrl?: string }).imageUrl) {
            (visualAnchors.person as { imageUrl?: string }).imageUrl = req.characterAnchor.referenceImageUrl;
          }

          // Backfill any missing anchor images from referenceChips across scenes
          for (const sc of req.scenes) {
            const chips = (sc as { referenceChips?: Array<{ kind?: string; url?: string; name?: string }> }).referenceChips || [];
            for (const chip of chips) {
              if (!chip.url) continue;
              if (chip.kind === "person" && !(visualAnchors.person as { imageUrl?: string } | undefined)?.imageUrl) {
                visualAnchors.person = { ...(visualAnchors.person as object || {}), name: (visualAnchors.person as { name?: string } | undefined)?.name || chip.name, imageUrl: chip.url };
              } else if (chip.kind === "location" && !(visualAnchors.location as { imageUrl?: string } | undefined)?.imageUrl) {
                visualAnchors.location = { ...(visualAnchors.location as object || {}), name: (visualAnchors.location as { name?: string } | undefined)?.name || chip.name, imageUrl: chip.url };
              } else if (chip.kind === "object" && !(visualAnchors.object as { imageUrl?: string } | undefined)?.imageUrl) {
                visualAnchors.object = { ...(visualAnchors.object as object || {}), name: (visualAnchors.object as { name?: string } | undefined)?.name || chip.name, imageUrl: chip.url };
              }
            }
          }

          storyboard = {
            title: req.title || responseState.title || "Google Vids Video",
            narrativeTr: req.narrativeTr || "",
            narrativeMode: req.narrativeMode || "hybrid",
            totalDurationSeconds: req.durationSeconds || responseState.durationSeconds || 30,
            visualMood: req.visualMood || "cinematic_photoreal",
            aspectRatio: req.aspectRatio || "9:16",
            characterAnchor: req.characterAnchor,
            visualAnchors,
            musicSpec: req.musicSpec,
            scenes: req.scenes,
          };
        }
      } catch {}
    }

    const requestState = JSON.parse(row.request_json || "{}");
    const isFlowMaster = isGoogleVids && (requestState.engine === "flow" || row.model === "flow-omni" || responseState.engine === "flow");
    const resolvedUrl = responseState.url || responseState.masterVideoUrl || `/api/videos/${row.id}`;
    const resolvedTitle = responseState.title || requestState.title || (isFlowMaster ? "Google Flow Video" : isGoogleVids ? "Google Vids Video" : isFlowVideo ? "Flow Video (Veo)" : isRssVideo ? "RSS Video" : isStockRender ? "Stok Üretim Video" : undefined);

    return {
      id: row.id,
      url: resolvedUrl,
      title: resolvedTitle,
      isStockRender,
      isRssVideo: isRssVideo || Boolean(responseState.isRssVideo),
      isGoogleVids: isGoogleVids || Boolean(responseState.isGoogleVids),
      isFlowVideo,
      isStudioVideo: false,
      googleVidsUrl,
      sourceAssetId,
      durationSeconds: responseState.durationSeconds || durationSeconds,
      motionStyle,
      narrativeStyle: narrativeStyle || responseState.narrativeStyle,
      idea,
      sourceTopic: isGoogleVids ? (vidsTopic || sourceTopic) : sourceTopic,
      storyboard: isRssVideo ? rssStoryboard : storyboard,
      videoEditingConfig: isRssVideo ? (responseState.videoEditingConfig || rssEditingConfig) : undefined,
      metadata: responseState.metadata || metadata,
      createdAt: row.completed_at || row.created_at,
    };
  });

  // Sinematik Stüdyo Tam Film Birleştirmelerini de ekle
  try {
    const studioDbPath = "/opt/data/sinematik-studio/data/huobao.sqlite3";
    if (fs.existsSync(studioDbPath)) {
      const sdb = new DatabaseSync(studioDbPath, { readOnly: true });
      const merges = sdb.prepare(`
        SELECT m.id, m.title, m.merged_url, m.duration, m.created_at, e.episode_number, d.title as drama_title, d.aspect_ratio
        FROM video_merges m
        JOIN episodes e ON m.episode_id = e.id
        JOIN dramas d ON m.drama_id = d.id
        WHERE m.status = 'completed' AND m.merged_url IS NOT NULL
        ORDER BY m.id DESC
      `).all() as unknown as Array<{
        id: number;
        title: string | null;
        merged_url: string | null;
        duration: number | null;
        created_at: string | null;
        episode_number: number | null;
        drama_title: string | null;
        aspect_ratio: string | null;
      }>;
      sdb.close();

      for (const m of merges) {
        if (!m.merged_url) continue;
        const abs = path.join("/opt/data/sinematik-studio/data", m.merged_url);
        if (!fs.existsSync(abs)) continue;

        const ar = m.aspect_ratio || "9:16";
        const epNum = m.episode_number || 1;
        const dramaTitle = m.drama_title || "Sinematik Stüdyo";
        const displayName = `${dramaTitle} - Bölüm ${epNum} (Tam Film)`;

        videos.push({
          id: `studio_merge_${m.id}`,
          url: `/api/projects/${projectId}/studio-videos/${m.id}/stream`,
          title: displayName,
          isStockRender: false,
          isRssVideo: false,
          isGoogleVids: false,
          isFlowVideo: false,
          isStudioVideo: true,
          googleVidsUrl: undefined,
          sourceAssetId: undefined,
          durationSeconds: Number(m.duration || 0),
          motionStyle: "cinematic",
          narrativeStyle: "cinematic",
          idea: { title: displayName, concept: `${dramaTitle} Bölüm ${epNum}` },
          sourceTopic: displayName,
          storyboard: undefined,
          videoEditingConfig: undefined,
          metadata: {
            aspectRatio: ar,
            width: ar === "9:16" ? 720 : 1280,
            height: ar === "9:16" ? 1280 : 720,
            isStudioMerge: true,
            source: "studio"
          },
          createdAt: m.created_at || new Date().toISOString(),
        });
      }
    }
  } catch (studioErr) {
    console.warn("[VideosAPI] Could not append studio videos:", studioErr);
  }

  return Response.json({ ok: true, videos });
}

export async function POST(request: Request) {
  const input = await request.json().catch(() => null) as { projectId?: string; assetId?: string; packageId?: string; durationSeconds?: number; motionStyle?: MotionStyle } | null;
  if (!input?.projectId || !input.assetId || !input.packageId || !/^[a-f0-9-]{36}$/i.test(input.assetId) || !/^[a-f0-9-]{36}$/i.test(input.packageId)) return Response.json({ ok: false, message: "Proje, kreatif ve hazırlanmış katman paketi gerekli." }, { status: 400 });
  const durationSeconds = ([6, 8, 10] as const).find((value) => value === input.durationSeconds) || 8;
  const motionStyle: MotionStyle = ["minimal", "premium", "energetic"].includes(input.motionStyle || "") ? input.motionStyle! : "premium";
  const database = getDatabase();
  const asset = findAsset(input.projectId, input.assetId);
  const project = database.prepare("SELECT brand_json FROM projects WHERE id=?").get(input.projectId) as { brand_json: string } | undefined;
  const layerJob = database.prepare("SELECT response_json FROM generation_jobs WHERE id=? AND project_id=? AND type='video-layer' AND status='complete'").get(input.packageId, input.projectId) as { response_json: string } | undefined;
  if (!asset || !project || !layerJob) return Response.json({ ok: false, message: "Kreatif, proje veya katman paketi bulunamadı." }, { status: 404 });

  const brand = JSON.parse(project.brand_json || "{}") as { primaryColor?: string };
  const id = crypto.randomUUID(); const now = new Date().toISOString();

  // Inherit idea and sourceTopic from the source image generation job
  const imageJob = database.prepare("SELECT request_json FROM generation_jobs WHERE project_id=? AND type='image' AND response_json LIKE ?").get(input.projectId, `%"id":"${asset.id}"%`) as { request_json?: string } | undefined;
  let idea: { id?: string; title?: string; concept?: string } | undefined;
  let sourceTopic: string | undefined;
  if (imageJob?.request_json) {
    try {
      const req = JSON.parse(imageJob.request_json);
      idea = req.idea;
      sourceTopic = req.sourceTopic;
    } catch { /* ignore */ }
  }

  const requestState = { sourceAssetId: asset.id, packageId: input.packageId, durationSeconds, motionStyle, renderer: "local-remotion", composition: "AnimatedCreative", idea, sourceTopic };
  database.prepare("INSERT INTO generation_jobs (id, project_id, type, provider, model, status, prompt, request_json, created_at) VALUES (?, ?, 'video', 'local', 'remotion-4.0.484', 'queued', ?, ?, ?)").run(id, input.projectId, `Kreatifi ${durationSeconds} saniyelik ${motionStyle} motion postere dönüştür`, JSON.stringify(requestState), now);

  return await runInFifoQueue(id, async () => {
    database.prepare("UPDATE generation_jobs SET status='rendering' WHERE id=?").run(id);
    try {
      const savedSpec = (JSON.parse(layerJob.response_json) as { spec: AnimatedCreativeProps }).spec;
      const props: AnimatedCreativeProps = { ...savedSpec, imageSrc: assetDataUrl(asset), backgroundSrc: localUrlToDataUrl(savedSpec.backgroundSrc), logoSrc: localUrlToDataUrl(savedSpec.logoSrc), visualLayers: (savedSpec.visualLayers || []).map((layer) => ({ ...layer, src: localUrlToDataUrl(layer.src)! })), durationSeconds, motionStyle, accentColor: brand.primaryColor || savedSpec.accentColor || "#6d5dfc" };
      await renderAnimatedCreative(id, props);
      const url = `/api/videos/${id}`;
      database.prepare("UPDATE generation_jobs SET status='complete', response_json=?, completed_at=? WHERE id=?").run(JSON.stringify({ url }), new Date().toISOString(), id);
      return Response.json({ ok: true, video: { id, url, sourceAssetId: asset.id, durationSeconds, motionStyle, createdAt: new Date().toISOString() } });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Video render edilemedi.";
      database.prepare("UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=?").run(message.slice(0, 1000), new Date().toISOString(), id);
      return Response.json({ ok: false, message }, { status: 500 });
    }
  });
}
