import { getDatabase } from "@/lib/server/database";
import { resolvePackageItemsForPublishing } from "@/lib/server/canva-package-service";
import type { YouTubePostSettings, TikTokPostSettings } from "@/lib/social/platform-settings";
import {
  createUnifiedSocialPost,
  uploadSocialMedia,
} from "@/lib/server/social-publisher";
import { convertImagesToYouTubeVideo } from "@/lib/server/image-slideshow-service";
import { appendMusicAttribution, resolveMusicAttribution } from "@/lib/music-attribution";
import { buildSourceMediaUrl } from "@/lib/server/post-media";
import { uploadVideoViaTikTokBrowser } from "@/lib/server/tiktok-browser-service";
import {
  scheduleExactTikTokPost,
  getTikTokQueueDir,
  ensureTikTokSchedulersRehydrated,
} from "@/lib/server/tiktok-exact-scheduler";
import {
  cleanYouTubeShortsTitle,
  cleanYouTubeLongTitle,
  sanitizeAndDeduplicateHashtags,
} from "@/lib/social/publishing-sanitizer";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const runtime = "nodejs";
export const maxDuration = 300;

type Context = { params: Promise<{ projectId: string }> };

type TargetSetting = {
  integrationId: string;
  title?: string;
  caption?: string;
  hashtags?: string;
  postType?: "post" | "reel" | "story";
  scheduleType?: "now" | "schedule" | "draft";
  scheduledAt?: string;
  youtubeSettings?: YouTubePostSettings;
  tiktokSettings?: TikTokPostSettings;
  tiktokMethod?: "browser";
  isAiGenerated?: boolean;
  relatedPostId?: string;
  /** Facebook Reel'i akışta da paylaş (varsayılan true). */
  facebookShareToFeed?: boolean;
  relatedVideoUrl?: string;
};

type BulkItemPayload = {
  title?: string;
  contentType?: "image" | "video";
  mediaUrl?: string;
  assetId?: string;
  mediaPackageId?: string;
  caption?: string;
  hashtags?: string;
  scheduleType?: "now" | "schedule" | "draft";
  scheduledAt?: string;
  isAiGenerated?: boolean;
  relatedPostId?: string;
  relatedVideoUrl?: string;
  targets: TargetSetting[];
};

export async function POST(request: Request, context: Context) {
  const { projectId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as {
    items?: BulkItemPayload[];
  };

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length === 0) {
    return Response.json({ ok: false, message: "En az bir içerik öğesi seçilmelidir." }, { status: 400 });
  }

  const database = getDatabase();
  ensureTikTokSchedulersRehydrated();
  const dataDir = path.join(process.cwd(), ".data");
  const assetDir = path.join(dataDir, "assets");
  const videoDir = path.join(dataDir, "videos");
  const videoRendersDir = path.join(dataDir, "video-renders");

  const results: Array<{
    success: boolean;
    title: string;
    postId?: string;
    error?: string;
  }> = [];

  for (const item of items) {
    const deliveryId = crypto.randomUUID();
    const itemTitle = item.title?.trim() || "Toplu Gönderi";
    try {
      if (!Array.isArray(item.targets) || item.targets.length === 0) {
        results.push({ success: false, title: itemTitle, error: "Hedef sosyal medya hesabı seçilmedi." });
        continue;
      }

      // 1. Canva Package Branch
      if (item.mediaPackageId?.trim()) {
        const mediaPackageId = item.mediaPackageId.trim();
        let packageItems;
        try {
          packageItems = resolvePackageItemsForPublishing({
            database,
            packageId: mediaPackageId,
            projectId,
            assetsDir: assetDir,
          });
        } catch (err) {
          results.push({
            success: false,
            title: itemTitle,
            error: err instanceof Error ? err.message : "Medya paketi çözümlenemedi.",
          });
          continue;
        }

        const postizMediaList: Array<{ id: string; path: string }> = [];
        for (const pItem of packageItems) {
          const uploaded = await uploadSocialMedia(pItem.buffer, pItem.filename, pItem.mimeType);
          postizMediaList.push({ id: uploaded.id, path: uploaded.path });
        }

        for (const target of item.targets) {
          const postId = crypto.randomUUID();
          const now = new Date().toISOString();
          const targetScheduleType = target.scheduleType || item.scheduleType || "now";
          const targetScheduledAt = target.scheduledAt || item.scheduledAt;
          const targetPostType = target.postType || "post";
          const targetCaption = target.caption !== undefined ? target.caption.trim() : item.caption || "";
          const targetHashtags = target.hashtags !== undefined ? target.hashtags.trim() : item.hashtags || "";

          const targetAccount = database
            .prepare("SELECT identifier FROM project_social_accounts WHERE project_id=? AND integration_id=?")
            .get(projectId, target.integrationId) as { identifier?: string } | undefined;
          const platformIdentifier = targetAccount?.identifier || "instagram";
          const isYt = platformIdentifier.includes("youtube");
          const isShortsYt = isYt && (targetPostType === "reel" || (packageItems && packageItems.length > 0));

          const sanitized = sanitizeAndDeduplicateHashtags({
            caption: targetCaption,
            hashtags: targetHashtags,
            platform: platformIdentifier,
            title: target.title || itemTitle,
            isShorts: isShortsYt,
          });

          const fullCaption = sanitized.combinedFullCaption;
          const cleanHashtags = sanitized.cleanHashtags;

          const finalTargetTitle = isYt
            ? (isShortsYt
                ? cleanYouTubeShortsTitle(target.title || target.youtubeSettings?.title || itemTitle, 65)
                : cleanYouTubeLongTitle(target.title || target.youtubeSettings?.title || itemTitle, 80))
            : (target.title || itemTitle);

          const effectiveYoutubeSettings: YouTubePostSettings | undefined = isYt
            ? {
                title: finalTargetTitle,
                type: target.youtubeSettings?.type || "public",
                selfDeclaredMadeForKids: target.youtubeSettings?.selfDeclaredMadeForKids || "no",
                tags: target.youtubeSettings?.tags && target.youtubeSettings.tags.length > 0
                  ? target.youtubeSettings.tags
                  : sanitized.tags,
              }
            : undefined;

          // YouTube için görsel paketini otomatik YouTube Shorts MP4 videosuna dönüştür
          let effectivePostizMediaList = postizMediaList;
          let effectivePostType = targetPostType;

          if (isYt && packageItems && packageItems.length > 0) {
            try {
              const videoRes = await convertImagesToYouTubeVideo({
                imageUrls: packageItems.map((_, i) => `/api/assets/${mediaPackageId}_${i}`),
              });
              if (videoRes.ok && videoRes.videoPath && fs.existsSync(videoRes.videoPath)) {
                const vBuf = fs.readFileSync(videoRes.videoPath);
                const vUploaded = await uploadSocialMedia(vBuf, path.basename(videoRes.videoPath), "video/mp4");
                effectivePostizMediaList = [{ id: vUploaded.id, path: vUploaded.path }];
                effectivePostType = "reel";
                try { fs.unlinkSync(videoRes.videoPath); } catch {}
              }
            } catch (ytConvErr) {
              console.warn("[Bulk Posts Route] YouTube Karosel-Shorts dönüşümü atlandı:", ytConvErr);
            }
          }

          try {
            const isAi = target.isAiGenerated !== undefined ? (target.isAiGenerated ? 1 : 0) : item.isAiGenerated !== undefined ? (item.isAiGenerated ? 1 : 0) : 1;
            const relPostId = target.relatedPostId || item.relatedPostId || null;
            const relVideoUrl = target.relatedVideoUrl || item.relatedVideoUrl || null;

            const postizResult = await createUnifiedSocialPost({
              title: finalTargetTitle,
              type: targetScheduleType,
              date: targetScheduledAt,
              integrationId: target.integrationId,
              platformIdentifier,
              caption: fullCaption,
              media: effectivePostizMediaList,
              postType: effectivePostType,
              youtubeSettings: effectiveYoutubeSettings,
              tiktokSettings: target.tiktokSettings,
              isAiGenerated: isAi === 1,
              facebookShareToFeed: target.facebookShareToFeed,
              relatedVideoUrl: relVideoUrl || undefined,
            });

            const createdPostId = postizResult[0]?.postId || "";
            const finalStatus =
              targetScheduleType === "draft"
                ? "draft"
                : targetScheduleType === "now"
                ? "published"
                : "scheduled";

            database
              .prepare(`
                INSERT INTO content_posts (
                  delivery_id, id, project_id, title, content_type, media_url,
                  caption, hashtags, status, schedule_type, scheduled_at,
                  integration_id, post_type, postiz_post_id, media_package_id,
                  media_json, is_ai_generated, related_post_id, related_video_url,
                  error_message, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'image', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
              `)
              .run(
                deliveryId, postId,
                projectId,
                finalTargetTitle,
                postizMediaList[0]?.path || "",
                targetCaption,
                cleanHashtags,
                finalStatus,
                targetScheduleType,
                targetScheduledAt || null,
                target.integrationId,
                targetPostType,
                createdPostId,
                mediaPackageId,
                JSON.stringify(postizMediaList.map((m) => ({ url: m.path }))),
                isAi,
                relPostId,
                relVideoUrl,
                now,
                now
              );

            results.push({ success: true, title: itemTitle, postId });
          } catch (tErr) {
            results.push({
              success: false,
              title: itemTitle,
              error: tErr instanceof Error ? tErr.message : "OpenPost paylaşım hatası",
            });
          }
        }
        continue;
      }

      // 2. Single Media (Image / Video / Stock) Branch
      let fileBuffer: Buffer | null = null;
      let filename = `asset-${Date.now()}`;
      let mimeType = item.contentType === "video" ? "video/mp4" : "image/png";
      const uuidRegex = /[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i;
      let candidateId = item.assetId?.trim() || "";
      // Önizleme kaynağı: media_url yayıncı adresine dönüşür, bu değer uygulama içi kaynağı korur.
      let previewSourceUrl = "";
      if (!candidateId && item.mediaUrl) {
        const match = item.mediaUrl.match(uuidRegex);
        if (match) candidateId = match[0];
      }

      if (candidateId) {
        // Try local asset first from .data/assets
        const metaPath = path.join(assetDir, `${candidateId}.json`);
        if (fs.existsSync(metaPath)) {
          try {
            const meta = JSON.parse(fs.readFileSync(metaPath, "utf8")) as { mimeType?: string; extension?: string };
            const ext = meta.extension || "png";
            const imgPath = path.join(assetDir, `${candidateId}.${ext}`);
            if (fs.existsSync(imgPath)) {
              fileBuffer = fs.readFileSync(imgPath);
              filename = `creative-${candidateId}.${ext}`;
              mimeType = meta.mimeType || (ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png");
              previewSourceUrl = buildSourceMediaUrl({ type: "asset", id: candidateId });
            }
          } catch {}
        }

        if (!fileBuffer) {
          const directImg = path.join(assetDir, `${candidateId}.png`);
          if (fs.existsSync(directImg)) {
            fileBuffer = fs.readFileSync(directImg);
            filename = `creative-${candidateId}.png`;
            mimeType = "image/png";
            previewSourceUrl = buildSourceMediaUrl({ type: "asset", id: candidateId });
          }
        }

        if (!fileBuffer) {
          const candExt = candidateId.endsWith(".mp4") ? candidateId : `${candidateId}.mp4`;
          for (const vPath of [
            path.join(videoRendersDir, candExt),
            path.join(videoDir, candExt),
            path.join(dataDir, candExt),
          ]) {
            if (fs.existsSync(vPath)) {
              fileBuffer = fs.readFileSync(vPath);
              filename = `video-${candidateId}.mp4`;
              mimeType = "video/mp4";
              if (vPath.startsWith(videoRendersDir)) {
                previewSourceUrl = buildSourceMediaUrl({ type: "video", id: candidateId.replace(/\.mp4$/, "") });
              }
              break;
            }
          }
        }

        if (!fileBuffer) {
          const stockRow = database
            .prepare("SELECT * FROM stock_videos WHERE project_id = ? AND (id = ? OR drive_file_id = ?)")
            .get(projectId, candidateId, candidateId) as { id: string; drive_file_id: string; name: string; mime_type?: string } | undefined;
          if (stockRow) {
            try {
              const { ensureCachedVideo } = await import("@/lib/server/google-drive");
              const { localPath } = await ensureCachedVideo(stockRow.drive_file_id, projectId);
              if (fs.existsSync(localPath)) {
                fileBuffer = fs.readFileSync(localPath);
                filename = `stock-${stockRow.name}`;
                mimeType = stockRow.mime_type || "video/mp4";
                previewSourceUrl = buildSourceMediaUrl({ type: "stock", projectId, id: stockRow.id });
              }
            } catch {
              // ignore
            }
          }
        }
      }

      // Fallback: download remote mediaUrl
      if (!fileBuffer && item.mediaUrl) {
        if (item.mediaUrl.startsWith("/")) {
          const directPublic = path.join(process.cwd(), "public", item.mediaUrl.replace(/^\//, ""));
          const dataDirPublic = path.join(dataDir, item.mediaUrl.replace(/^\//, ""));
          if (fs.existsSync(directPublic)) {
            fileBuffer = fs.readFileSync(directPublic);
          } else if (fs.existsSync(dataDirPublic)) {
            fileBuffer = fs.readFileSync(dataDirPublic);
          }
        } else if (item.mediaUrl.startsWith("http")) {
          const res = await fetch(item.mediaUrl);
          if (res.ok) {
            fileBuffer = Buffer.from(await res.arrayBuffer());
            const ct = res.headers.get("content-type");
            if (ct) mimeType = ct;
          }
        }
      }

      if (!fileBuffer) {
        results.push({ success: false, title: itemTitle, error: "Medya dosyası okunamadı veya bulunamadı." });
        continue;
      }

      const isVideo = mimeType.startsWith("video/") || filename.endsWith(".mp4");
      if (!previewSourceUrl) previewSourceUrl = buildSourceMediaUrl({ type: "url", url: item.mediaUrl });
      const musicAttribution = resolveMusicAttribution(database, projectId, {
        assetId: candidateId, mediaUrl: item.mediaUrl,
      });

      // Sadece TikTok (Tarayıcı modu) ise OpenPost'a gereksiz yüklemeyi atla
      const isOnlyTikTokBrowser = item.targets.every((t) => {
        const acc = database
          .prepare("SELECT identifier, tiktok_method FROM project_social_accounts WHERE project_id=? AND integration_id=?")
          .get(projectId, t.integrationId) as { identifier?: string; tiktok_method?: string } | undefined;
        const pId = acc?.identifier || "";
        const m = t.tiktokMethod || acc?.tiktok_method || "browser";
        return pId.includes("tiktok") && m === "browser" && isVideo;
      });

      let postizMedia: { id: string; path: string } | null = null;
      if (!isOnlyTikTokBrowser) {
        try {
          postizMedia = await uploadSocialMedia(fileBuffer, filename, mimeType);
        } catch (err) {
          results.push({
            success: false,
            title: itemTitle,
            error: `OpenPost yükleme hatası: ${err instanceof Error ? err.message : String(err)}`
          });
          continue;
        }
      }

      for (const target of item.targets) {
        const postId = crypto.randomUUID();
        const now = new Date().toISOString();
        const targetScheduleType = target.scheduleType || item.scheduleType || "now";
        const targetScheduledAt = target.scheduledAt || item.scheduledAt;
        const targetPostType = target.postType || (isVideo ? "reel" : "post");
        const targetTitle = target.title || itemTitle;

        // 24 Saatlik Mükerrer Kontrolü (Deduplication Guard)
        const existingRecent = database.prepare(`
          SELECT id, status, created_at FROM content_posts
          WHERE project_id = ? AND integration_id = ? AND (title = ? OR media_url = ?)
            AND created_at >= datetime('now', '-24 hours')
            AND status IN ('published', 'scheduled')
          LIMIT 1
        `).get(projectId, target.integrationId, targetTitle, item.mediaUrl || "") as { id: string; status: string } | undefined;

        if (existingRecent) {
          console.warn(`[Bulk Posts Deduplication] Aynı içerik son 24 saat içinde zaten paylaşıldı/zamanlandı: ${targetTitle}`);
          results.push({ success: true, title: itemTitle, postId: existingRecent.id });
          continue;
        }

        const targetCaption = appendMusicAttribution(
          target.caption !== undefined ? target.caption.trim() : item.caption || "",
          musicAttribution
        );
        const targetHashtags = target.hashtags !== undefined ? target.hashtags.trim() : item.hashtags || "";

        const targetAccount = database
          .prepare("SELECT identifier, tiktok_method FROM project_social_accounts WHERE project_id=? AND integration_id=?")
          .get(projectId, target.integrationId) as { identifier?: string; tiktok_method?: string } | undefined;
        const platformIdentifier = targetAccount?.identifier || "instagram";
        const effectiveTiktokMethod = target.tiktokMethod || targetAccount?.tiktok_method || "browser";
        const isAi = target.isAiGenerated !== undefined ? (target.isAiGenerated ? 1 : 0) : item.isAiGenerated !== undefined ? (item.isAiGenerated ? 1 : 0) : 1;
        const relPostId = target.relatedPostId || item.relatedPostId || null;
        const relVideoUrl = target.relatedVideoUrl || item.relatedVideoUrl || null;

        const isYt = platformIdentifier.includes("youtube");
        const isShortsYt = isYt && (targetPostType === "reel" || isVideo);

        const sanitized = sanitizeAndDeduplicateHashtags({
          caption: targetCaption,
          hashtags: targetHashtags,
          platform: platformIdentifier,
          title: targetTitle,
          isShorts: isShortsYt,
        });

        const fullCaption = sanitized.combinedFullCaption;
        const cleanHashtags = sanitized.cleanHashtags;

        const finalTargetTitle = isYt
          ? (isShortsYt
              ? cleanYouTubeShortsTitle(target.title || target.youtubeSettings?.title || itemTitle, 65)
              : cleanYouTubeLongTitle(target.title || target.youtubeSettings?.title || itemTitle, 80))
          : targetTitle;

        const effectiveYoutubeSettings: YouTubePostSettings | undefined = isYt
          ? {
              title: finalTargetTitle,
              type: target.youtubeSettings?.type || "public",
              selfDeclaredMadeForKids: target.youtubeSettings?.selfDeclaredMadeForKids || "no",
              tags: target.youtubeSettings?.tags && target.youtubeSettings.tags.length > 0
                ? target.youtubeSettings.tags
                : sanitized.tags,
            }
          : undefined;

        // TikTok Tarayıcı Yükleme Modu Kontrolü
        if (platformIdentifier.includes("tiktok") && effectiveTiktokMethod === "browser" && isVideo) {
          // 1. İLERİ TARİHLİ ZAMANLAMA (Kullanıcı Talebi: TikTok arayüzü yerine kuyrukta beklet, saati gelince 'Şimdi Paylaş' ile yükle)
          if (targetScheduleType === "schedule" && targetScheduledAt) {
            try {
              const queueDir = getTikTokQueueDir();
              const queueFilePath = path.join(queueDir, `${postId}.mp4`);
              fs.writeFileSync(queueFilePath, fileBuffer);

              database
                .prepare(`
                  INSERT INTO content_posts (
                    delivery_id, id, project_id, title, content_type, media_url,
                    caption, hashtags, status, schedule_type, scheduled_at,
                    integration_id, post_type, postiz_post_id, postiz_media_id,
                    local_path, source_media_url, is_ai_generated, related_post_id, related_video_url,
                    error_message, created_at, updated_at
                  ) VALUES (?, ?, ?, ?, 'video', ?, ?, ?, 'scheduled', 'schedule', ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, NULL, ?, ?)
                `)
                .run(
                  deliveryId, postId,
                  projectId,
                  targetTitle,
                  item.mediaUrl || "",
                  targetCaption,
                  cleanHashtags,
                  targetScheduledAt,
                  target.integrationId,
                  targetPostType,
                  queueFilePath,
                  previewSourceUrl,
                  isAi,
                  relPostId,
                  relVideoUrl,
                  now,
                  now
                );

              // Saati geldiğinde otomatik uyanacak tam-zamanlı alarmı kur
              scheduleExactTikTokPost(postId, targetScheduledAt);

              results.push({ success: true, title: itemTitle, postId });
              continue;
            } catch (qErr) {
              results.push({
                success: false,
                title: itemTitle,
                error: qErr instanceof Error ? qErr.message : "TikTok zamanlama kuyruğuna eklenemedi",
              });
              continue;
            }
          }

          // 2. HEMEN PAYLAŞ ("now") VEYA TASLAK ("draft")
          const tmpVideoPath = path.join("/tmp", `tiktok_upload_${postId}.mp4`);
          try {
            fs.writeFileSync(tmpVideoPath, fileBuffer);
            const effectiveTikTokCaption = targetTitle && !fullCaption.startsWith(targetTitle)
              ? `${targetTitle}\n\n${fullCaption}`
              : fullCaption;
            const browserRes = await uploadVideoViaTikTokBrowser({
              videoPath: tmpVideoPath,
              caption: effectiveTikTokCaption,
              visibility: targetScheduleType === "draft" ? "SELF_ONLY" : "PUBLIC",
              isAiGenerated: isAi === 1,
            });
            try { fs.unlinkSync(tmpVideoPath); } catch {}

            if (!browserRes.ok) {
              if (browserRes.need_login) {
                throw new Error("TikTok tarayıcı oturumu kapalı! Lütfen Hesaplar sayfasından TikTok girişini tamamlayın.");
              }
              throw new Error(browserRes.error || "TikTok tarayıcı yüklemesi başarısız oldu.");
            }

            const finalStatus = targetScheduleType === "draft" ? "draft" : "published";
            const finalSchedType = targetScheduleType === "draft" ? "draft" : "now";

            database
              .prepare(`
                INSERT INTO content_posts (
                  delivery_id, id, project_id, title, content_type, media_url,
                  caption, hashtags, status, schedule_type, scheduled_at,
                  integration_id, post_type, postiz_post_id, postiz_media_id, source_media_url,
                  is_ai_generated, related_post_id, related_video_url,
                  error_message, created_at, updated_at
                ) VALUES (?, ?, ?, ?, 'video', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
              `)
              .run(
                deliveryId, postId,
                projectId,
                targetTitle,
                postizMedia?.path || item.mediaUrl || "",
                targetCaption,
                cleanHashtags,
                finalStatus,
                finalSchedType,
                null,
                target.integrationId,
                targetPostType,
                `tiktok_browser_${postId.slice(0, 8)}`,
                postizMedia?.id || "",
                previewSourceUrl,
                isAi,
                relPostId,
                relVideoUrl,
                now,
                now
              );

            results.push({ success: true, title: itemTitle, postId });
            continue;
          } catch (bErr) {
            try { if (fs.existsSync(tmpVideoPath)) fs.unlinkSync(tmpVideoPath); } catch {}
            results.push({
              success: false,
              title: itemTitle,
              error: bErr instanceof Error ? bErr.message : "TikTok tarayıcı hatası",
            });
            continue;
          }
        }

        try {
          if (!postizMedia) {
            postizMedia = await uploadSocialMedia(fileBuffer, filename, mimeType);
          }
          const postizResult = await createUnifiedSocialPost({
            title: finalTargetTitle,
            type: targetScheduleType,
            date: targetScheduledAt,
            integrationId: target.integrationId,
            platformIdentifier,
            caption: fullCaption,
            media: postizMedia ? [{ id: postizMedia.id, path: postizMedia.path }] : [],
            postType: targetPostType,
            youtubeSettings: effectiveYoutubeSettings,
            tiktokSettings: target.tiktokSettings,
            isAiGenerated: isAi === 1,
            facebookShareToFeed: target.facebookShareToFeed,
            relatedVideoUrl: relVideoUrl || undefined,
          });

          const createdPostId = postizResult[0]?.postId || "";
          const finalStatus =
            targetScheduleType === "draft"
              ? "draft"
              : targetScheduleType === "now"
              ? "published"
              : "scheduled";

          database
            .prepare(`
              INSERT INTO content_posts (
                delivery_id, id, project_id, title, content_type, media_url,
                caption, hashtags, status, schedule_type, scheduled_at,
                integration_id, post_type, postiz_post_id, postiz_media_id, source_media_url,
                is_ai_generated, related_post_id, related_video_url,
                error_message, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
            `)
            .run(
              deliveryId, postId,
              projectId,
              finalTargetTitle,
              isVideo ? "video" : "image",
              postizMedia ? postizMedia.path : item.mediaUrl || "",
              targetCaption,
              cleanHashtags,
              finalStatus,
              targetScheduleType,
              targetScheduledAt || null,
              target.integrationId,
              targetPostType,
              createdPostId,
              postizMedia ? postizMedia.id : null,
              previewSourceUrl,
              isAi,
              relPostId,
              relVideoUrl,
              now,
              now
            );

          results.push({ success: true, title: itemTitle, postId });
        } catch (tErr) {
          results.push({
            success: false,
            title: itemTitle,
            error: tErr instanceof Error ? tErr.message : "OpenPost paylaşım hatası",
          });
        }
      }
    } catch (itemErr) {
      results.push({
        success: false,
        title: itemTitle,
        error: itemErr instanceof Error ? itemErr.message : "İçerik işlenemedi",
      });
    }
  }

  const successCount = results.filter((r) => r.success).length;
  const failCount = results.filter((r) => !r.success).length;

  return Response.json({
    ok: successCount > 0,
    successCount,
    failCount,
    total: results.length,
    results,
    message: `${successCount} içerik başarıyla yayınlandı/planlandı${failCount > 0 ? `, ${failCount} içerik başarısız oldu.` : "."}`,
  });
}
