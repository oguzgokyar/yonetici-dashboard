import "server-only";

import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { getDatabase } from "@/lib/server/database";
import { decryptSecret } from "@/lib/server/secrets";
import { renderCreative } from "@/lib/server/cliproxy-creative";
import { probeAudioDurationSeconds } from "@/lib/server/rss-tts-service";
import { getOrCreateStockVoiceover } from "@/lib/server/stock-voiceover-cache";
import { writeStockAssFile } from "@/lib/server/stock-ass-subtitles";
import {
  renderBrandLogoBadgePng,
  renderHeadlineCardPng,
  resolveLogoOverlayExpr,
} from "@/lib/server/video-composer/branding-overlays";
import { appendOutroToVideo } from "@/lib/server/video-composer/outro-concat";
import {
  buildVoiceAndLocalMusicFilters,
  resolveLocalMusicTrackPath,
} from "@/lib/server/video-composer/audio-mixer";
import { resolveVideoEditingWithPinnedSettings } from "@/lib/server/stock-pinned-settings";
import { resolveEmbeddableMusic } from "@/lib/server/music-discovery";
import { mixMusicIntoVideo, withTransientMusic } from "@/lib/server/transient-music";
import {
  normalizeLegacyRssEditingConfig,
  resolveVideoDimensions,
} from "@/lib/video-editing/normalizer";
import { resolveEffectiveGeminiVoice } from "@/lib/subtitle-timing";
import type {
  LegacyRssAudioSettingsInput,
  SharedTtsEmotion,
  SharedVideoEditingConfig,
  VideoLogoPosition,
} from "@/lib/video-editing/types";
import type {
  RssAspectRatio,
  RssAudioSettings,
  RssCameraEffect,
  RssScenePlan,
  RssStoryboard,
  RssTransitionType,
} from "@/features/generation/rss-video/types";

const execFileAsync = promisify(execFile);

function resolveFfmpegBin(): string {
  for (const p of ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg"]) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return "ffmpeg";
}

function resolveFfprobeBin(): string {
  for (const p of ["/usr/bin/ffprobe", "/usr/local/bin/ffprobe"]) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  return "ffprobe";
}

export { resolveVideoDimensions as resolveDimensions };

export function buildSceneMotionFilter(options: {
  effect: RssCameraEffect;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
}): string {
  const { effect, durationSeconds, width, height, fps } = options;
  const frames = Math.max(1, Math.round(durationSeconds * fps));
  const lastFrame = Math.max(1, frames - 1);
  const progress = `(on/${lastFrame})`;
  const durStr = Math.max(0.1, durationSeconds).toFixed(4);

  // Oversampled buffer prevents sub-pixel jitter in FFmpeg zoompan
  const bufW = Math.ceil((width * 1.36) / 2) * 2;
  const bufH = Math.ceil((height * 1.36) / 2) * 2;

  const makeZoompan = (
    zExpr: string,
    xExpr = "iw/2-(iw/zoom/2)",
    yExpr = "ih/2-(ih/zoom/2)"
  ) =>
    `scale=${bufW}:${bufH}:force_original_aspect_ratio=increase,` +
    `crop=${bufW}:${bufH},` +
    `zoompan=z='${zExpr}':x='${xExpr}':y='${yExpr}':d=1:s=${width}x${height}:fps=${fps},` +
    `setsar=1,trim=end_frame=${frames},setpts=PTS-STARTPTS,format=yuv420p`;

  switch (effect) {
    case "cinematic_push":
      return makeZoompan(`1.02+0.18*${progress}`);
    case "ken_burns_zoom_out":
      return makeZoompan(`1.18-0.16*${progress}`);
    case "zoom_in_fast":
      return makeZoompan(`1.0+0.26*${progress}`);
    case "pulse":
      return makeZoompan(`1.06+0.06*sin(2*PI*2*${progress})`);
    case "pan_right":
    case "pan_left":
    case "drift_left_right":
    case "tilt_pan": {
      const xExpr =
        effect === "pan_right"
          ? `(in_w-out_w)*min(t/${durStr},1)`
          : effect === "pan_left"
          ? `(in_w-out_w)*(1-min(t/${durStr},1))`
          : effect === "drift_left_right"
          ? `(in_w-out_w)*(0.5+0.35*sin(2*PI*t/${durStr}))`
          : `(in_w-out_w)*0.8*min(t/${durStr},1)`;
      const yExpr =
        effect === "tilt_pan"
          ? `(in_h-out_h)*(0.5+0.2*sin(2*PI*t/${durStr}))`
          : "(in_h-out_h)/2";
      return (
        `scale=${bufW}:${bufH}:force_original_aspect_ratio=increase,` +
        `crop=${bufW}:${bufH},` +
        `crop=${width}:${height}:x='${xExpr}':y='${yExpr}',` +
        `setsar=1,fps=${fps},trim=end_frame=${frames},setpts=PTS-STARTPTS,format=yuv420p`
      );
    }
    case "ken_burns_zoom_in":
    default:
      return makeZoompan(`1.0+0.15*${progress}`);
  }
}

function escapeFfmpegFilterPath(filePath: string): string {
  return path
    .resolve(filePath)
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/**
 * Sahne görsellerini, xfade geçişlerini, başlık/logo katmanlarını, ortak Montserrat ASS altyazıyı,
 * Gemini TTS seslendirmesini ve arka plan fon müziğini tek FFmpeg encode geçişinde birleştirir.
 */
export async function composeRssVideo(options: {
  scenes: Array<{
    imagePath: string;
    overlayPngPath?: string;
    durationSeconds: number;
    cameraEffect: RssCameraEffect;
    transition: RssTransitionType;
  }>;
  voiceAudioPath: string;
  totalAudioDuration: number;
  assSubtitlePath?: string;
  headlineOverlayPath?: string;
  logoOverlayPath?: string;
  logoPosition?: VideoLogoPosition;
  bgmPath?: string;
  bgmDuckingDb?: number;
  voiceVolume?: number;
  voiceDelaySeconds?: number;
  musicVolume?: number;
  autoDucking?: boolean;
  width: number;
  height: number;
  fps?: number;
  outputPath: string;
}): Promise<void> {
  const fps = options.fps || 30;
  const transitionDur = options.scenes.length > 1 ? 0.35 : 0;
  const voiceDelay = Math.max(0, options.voiceDelaySeconds ?? 0);
  const totalTimelineDuration = Math.max(1, options.totalAudioDuration + voiceDelay);
  const args: string[] = ["-hide_banner", "-loglevel", "error", "-y", "-nostdin"];

  // 1. Her sahne görselini geçiş örtüşmesi (+transitionDur) kadar uzun besle
  for (let i = 0; i < options.scenes.length; i++) {
    const sc = options.scenes[i];
    const isLast = i === options.scenes.length - 1;
    const clipDur = sc.durationSeconds + (isLast ? voiceDelay + 0.2 : transitionDur);
    args.push(
      "-loop",
      "1",
      "-framerate",
      String(fps),
      "-t",
      clipDur.toFixed(4),
      "-i",
      sc.imagePath
    );
  }

  let nextInputIdx = options.scenes.length;

  // Opsiyonel sahne bazlı başlık PNG'leri
  const sceneOverlayIdxMap = new Map<number, number>();
  for (let i = 0; i < options.scenes.length; i++) {
    const ovPath = options.scenes[i].overlayPngPath;
    if (ovPath && fs.existsSync(/*turbopackIgnore: true*/ ovPath)) {
      args.push("-i", ovPath);
      sceneOverlayIdxMap.set(i, nextInputIdx++);
    }
  }

  // 2. Seslendirme girdisi
  const voiceInputIdx = nextInputIdx++;
  args.push("-i", options.voiceAudioPath);

  // 3. Arka plan müziği girdisi (varsa)
  const hasBgm = Boolean(options.bgmPath && fs.existsSync(/*turbopackIgnore: true*/ options.bgmPath));
  const bgmInputIdx = hasBgm ? nextInputIdx++ : null;
  if (hasBgm && options.bgmPath) {
    args.push("-i", options.bgmPath);
  }

  // 4. Ortak Video geneli Başlık Kartı & Logo/Marka PNG girdileri
  const hasHeadlineOverlay = Boolean(
    options.headlineOverlayPath && fs.existsSync(/*turbopackIgnore: true*/ options.headlineOverlayPath)
  );
  const headlineOverlayIdx = hasHeadlineOverlay ? nextInputIdx++ : null;
  if (hasHeadlineOverlay && options.headlineOverlayPath) {
    args.push("-i", options.headlineOverlayPath);
  }

  const hasLogoOverlay = Boolean(
    options.logoOverlayPath && fs.existsSync(/*turbopackIgnore: true*/ options.logoOverlayPath)
  );
  const logoOverlayIdx = hasLogoOverlay ? nextInputIdx++ : null;
  if (hasLogoOverlay && options.logoOverlayPath) {
    args.push("-i", options.logoOverlayPath);
  }

  // 5. Filter Complex inşası
  const filterLines: string[] = [];
  for (let i = 0; i < options.scenes.length; i++) {
    const sc = options.scenes[i];
    const isLast = i === options.scenes.length - 1;
    const clipDur = sc.durationSeconds + (isLast ? voiceDelay + 0.2 : transitionDur);
    const motionFilter = buildSceneMotionFilter({
      effect: sc.cameraEffect,
      durationSeconds: clipDur,
      width: options.width,
      height: options.height,
      fps,
    });
    const ovIdx = sceneOverlayIdxMap.get(i);
    if (ovIdx !== undefined) {
      filterLines.push(`[${i}:v]${motionFilter}[v_base_${i}]`);
      filterLines.push(`[v_base_${i}][${ovIdx}:v]overlay=0:0[v${i}]`);
    } else {
      filterLines.push(`[${i}:v]${motionFilter}[v${i}]`);
    }
  }

  let currentVideoLabel = "v0";
  if (options.scenes.length > 1) {
    let accumulatedOffset = 0;
    for (let i = 1; i < options.scenes.length; i++) {
      accumulatedOffset += options.scenes[i - 1].durationSeconds + (i === 1 ? voiceDelay : 0);
      const nextLabel = `vx${i}`;
      const tr = options.scenes[i - 1].transition || "dissolve";
      const safeOffset = Math.max(0.1, accumulatedOffset - transitionDur * 0.5);
      filterLines.push(
        `[${currentVideoLabel}][v${i}]xfade=transition=${tr}:duration=${transitionDur.toFixed(2)}:offset=${safeOffset.toFixed(3)}[${nextLabel}]`
      );
      currentVideoLabel = nextLabel;
    }
  }

  if (headlineOverlayIdx !== null) {
    filterLines.push(`[${currentVideoLabel}][${headlineOverlayIdx}:v]overlay=0:0[v_card]`);
    currentVideoLabel = "v_card";
  }

  if (logoOverlayIdx !== null) {
    const { x: logoX, y: logoY } = resolveLogoOverlayExpr(options.logoPosition || "top_right");
    filterLines.push(`[${currentVideoLabel}][${logoOverlayIdx}:v]overlay=${logoX}:${logoY}[v_logo]`);
    currentVideoLabel = "v_logo";
  }

  if (options.assSubtitlePath && fs.existsSync(/*turbopackIgnore: true*/ options.assSubtitlePath)) {
    const subLabel = "vsub";
    const fontsDir = path.join(process.cwd(), "public", "fonts");
    const fontsArg = fs.existsSync(/*turbopackIgnore: true*/ fontsDir)
      ? `:fontsdir='${escapeFfmpegFilterPath(fontsDir)}'`
      : "";
    filterLines.push(
      `[${currentVideoLabel}]ass=filename='${escapeFfmpegFilterPath(options.assSubtitlePath)}'${fontsArg}[${subLabel}]`
    );
    currentVideoLabel = subLabel;
  }

  const finalVideoLabel = "vout";
  const totDur = totalTimelineDuration.toFixed(3);
  filterLines.push(
    `[${currentVideoLabel}]trim=duration=${totDur},setpts=PTS-STARTPTS,format=yuv420p[${finalVideoLabel}]`
  );

  // Audio mix (Voice + optional local BGM via shared sidechain auto-ducking mixer)
  const resolvedMusicVolume =
    typeof options.musicVolume === "number"
      ? options.musicVolume
      : typeof options.bgmDuckingDb === "number"
        ? Math.max(0.05, Math.min(1, Math.pow(10, options.bgmDuckingDb / 20) * 2.5))
        : 0.35;

  const { filterLines: audioFilterLines, finalAudioLabel } = buildVoiceAndLocalMusicFilters({
    voiceInputIdx,
    bgmInputIdx,
    totalDurationSeconds: totalTimelineDuration,
    voiceVolume: options.voiceVolume ?? 1.0,
    voiceDelaySeconds: voiceDelay,
    musicVolume: bgmInputIdx !== null ? resolvedMusicVolume : 0,
    autoDucking: options.autoDucking !== false,
  });
  filterLines.push(...audioFilterLines);

  const filterComplexStr = filterLines.join(";");
  const partOutputPath = `${options.outputPath}.part.mp4`;

  try {
    args.push(
      "-filter_complex",
      filterComplexStr,
      "-map",
      `[${finalVideoLabel}]`,
      "-map",
      `[${finalAudioLabel}]`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "21",
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(fps),
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-movflags",
      "+faststart",
      partOutputPath
    );

    await execFileAsync(resolveFfmpegBin(), args, {
      timeout: 300_000,
      maxBuffer: 16 * 1024 * 1024,
    });

    if (!fs.existsSync(partOutputPath) || fs.statSync(partOutputPath).size < 1024) {
      throw new Error("FFmpeg video çıktısı oluşturulamadı veya dosya boş.");
    }
    fs.renameSync(partOutputPath, options.outputPath);
  } finally {
    fs.rmSync(partOutputPath, { force: true });
  }
}

async function concatAudioSegments(segmentPaths: string[], outputPath: string): Promise<void> {
  if (segmentPaths.length === 1) {
    fs.copyFileSync(segmentPaths[0], outputPath);
    return;
  }
  const listPath = `${outputPath}.concat.txt`;
  const listContent = segmentPaths
    .map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`)
    .join("\n");
  fs.writeFileSync(listPath, listContent, "utf-8");
  try {
    await execFileAsync(
      resolveFfmpegBin(),
      ["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", outputPath],
      { timeout: 30_000 }
    );
  } finally {
    fs.rmSync(listPath, { force: true });
  }
}

export interface RssVideoJobRequest {
  isRssVideo: true;
  origin: "marka_motoru";
  title: string;
  topic: string;
  sourceMode: "rss" | "url" | "prompt";
  sourceUrl?: string;
  narrativeStyle: RssStoryboard["narrativeStyle"];
  visualMood: RssStoryboard["visualMood"];
  aspectRatio: RssAspectRatio;
  durationSeconds: number;
  storyboard: RssStoryboard;
  audioSettings?: RssAudioSettings;
  videoEditingConfig?: SharedVideoEditingConfig;
}

async function probeOutroHasAudioAndDuration(
  outroPath: string
): Promise<{ durationSeconds: number; hasAudio: boolean }> {
  const { stdout } = await execFileAsync(resolveFfprobeBin(), [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type:format=duration",
    "-of",
    "json",
    outroPath,
  ]);
  const parsed = JSON.parse(stdout || "{}") as {
    streams?: Array<{ codec_type?: string }>;
    format?: { duration?: string };
  };
  const durationSeconds = Math.max(0.5, Number(parsed.format?.duration || 3));
  const hasAudio = Boolean(parsed.streams?.some((s) => s.codec_type === "audio"));
  return { durationSeconds, hasAudio };
}

export async function processRssVideoJob(job: {
  id: string;
  project_id: string;
  prompt: string;
  request_json: string;
}): Promise<void> {
  const db = getDatabase();
  const updateProgress = (phase: string, percent: number, detail: string, extra?: Record<string, unknown>) => {
    db.prepare(
      "UPDATE generation_jobs SET status = 'rendering', progress_json = ? WHERE id = ?"
    ).run(
      JSON.stringify({
        phase,
        percent,
        detail,
        updatedAt: new Date().toISOString(),
        ...(extra || {}),
      }),
      job.id
    );
  };

  const claimed = db
    .prepare(
      "UPDATE generation_jobs SET status = 'rendering', progress_json = ? WHERE id = ? AND status = 'queued'"
    )
    .run(
      JSON.stringify({
        phase: "starting",
        percent: 8,
        detail: "RSS Video üretim hattı başlatılıyor...",
        updatedAt: new Date().toISOString(),
      }),
      job.id
    );

  if (!claimed.changes) return;

  const tempDir = path.join(process.cwd(), ".data", "temp-renders", `rss-${job.id}`);
  const outputDir = path.join(process.cwd(), ".data", "video-renders");
  fs.mkdirSync(tempDir, { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });

  try {
    const req = JSON.parse(job.request_json || "{}") as Partial<RssVideoJobRequest>;
    const storyboard = req.storyboard;
    const scenes: RssScenePlan[] = storyboard?.scenes || [];
    if (!scenes.length) {
      throw new Error("Senaryoda işlenecek sahne bulunamadı.");
    }

    const providerRow = db
      .prepare(
        "SELECT base_url, encrypted_api_key, image_model FROM ai_provider_configs WHERE provider = 'cliproxy' AND enabled = 1"
      )
      .get() as { base_url: string; encrypted_api_key: string; image_model: string } | undefined;

    if (!providerRow?.base_url || !providerRow.encrypted_api_key) {
      throw new Error("Sahne görselleri için Sistem Ayarları > CliProxyAPI bağlantısı aktif olmalıdır.");
    }

    const cliproxyApiKey = decryptSecret(providerRow.encrypted_api_key);
    const cliproxyBaseUrl = providerRow.base_url.replace(/\/+$/, "");
    const imageModel = providerRow.image_model || "gemini-3.1-flash-image";
    const aspectRatio: RssAspectRatio = req.aspectRatio || storyboard?.aspectRatio || "9:16";

    // Ortak video kurgu ayarlarını (legacy veya yeni format + firma sabit ayarları) çözümle
    const normalizedInput = normalizeLegacyRssEditingConfig(
      req.audioSettings as LegacyRssAudioSettingsInput | undefined,
      req.videoEditingConfig
    );
    const editingConfig = resolveVideoEditingWithPinnedSettings(db, job.project_id, {
      editingConfig: normalizedInput,
      usePinnedSettings: !req.videoEditingConfig && !req.audioSettings,
    });

    // 1. ADIM: Sahne Görsellerini CLIProxyAPI ile Üret
    const assetsDir = path.join(process.cwd(), ".data", "assets");
    fs.mkdirSync(assetsDir, { recursive: true });
    const imagePaths: string[] = [];

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const imgOutPath = path.join(tempDir, `scene_${i + 1}.png`);

      let foundExisting = false;
      const existingAssetId = sc.previewImageUrl?.match(/\/api\/assets\/([a-f0-9-]{36})/i)?.[1];
      if (existingAssetId) {
        for (const ext of [".png", ".jpg", ".jpeg", ".webp"]) {
          const candPath = path.join(/*turbopackIgnore: true*/ assetsDir, `${existingAssetId}${ext}`);
          if (fs.existsSync(/*turbopackIgnore: true*/ candPath) && fs.statSync(candPath).size > 1000) {
            fs.copyFileSync(/*turbopackIgnore: true*/ candPath, imgOutPath);
            imagePaths.push(imgOutPath);
            foundExisting = true;
            break;
          }
        }
      }

      if (!foundExisting && sc.previewImageUrl && sc.previewImageUrl.startsWith("http")) {
        try {
          const resp = await fetch(sc.previewImageUrl, { signal: AbortSignal.timeout(15_000) });
          if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            if (buf.length > 1000) {
              const converted = await sharp(buf).png().toBuffer();
              fs.writeFileSync(imgOutPath, converted);
              imagePaths.push(imgOutPath);
              foundExisting = true;
            }
          }
        } catch {}
      }

      if (foundExisting) {
        continue;
      }

      const pct = Math.round(12 + ((i + 0.5) / scenes.length) * 38);
      updateProgress(
        "imaging",
        pct,
        `Sahne ${i + 1}/${scenes.length} görseli CliProxy (${imageModel}) ile üretiliyor...`,
        { currentScene: i + 1, totalScenes: scenes.length }
      );

      const rendered = await renderCreative({
        baseUrl: cliproxyBaseUrl,
        apiKey: cliproxyApiKey,
        model: imageModel,
        prompt: sc.promptEn,
        ratio: aspectRatio,
      });

      const pngBytes = await sharp(rendered.bytes).png().toBuffer();
      fs.writeFileSync(imgOutPath, pngBytes);
      imagePaths.push(imgOutPath);

      try {
        const assetId = crypto.randomUUID();
        const assetPngPath = path.join(assetsDir, `${assetId}.png`);
        const assetThumbPath = path.join(assetsDir, `${assetId}_thumb.webp`);
        const assetMetaPath = path.join(assetsDir, `${assetId}.json`);
        fs.writeFileSync(assetPngPath, pngBytes);
        await sharp(pngBytes)
          .resize({ width: 360, withoutEnlargement: true })
          .webp({ quality: 78 })
          .toFile(assetThumbPath);
        fs.writeFileSync(
          assetMetaPath,
          JSON.stringify({
            id: assetId,
            projectId: job.project_id,
            mimeType: "image/png",
            extension: "png",
            isRssSceneImage: true,
            sceneIndex: i + 1,
            createdAt: new Date().toISOString(),
          }),
          "utf-8"
        );
        sc.previewImageUrl = `/api/assets/${assetId}`;
        if (storyboard) {
          storyboard.scenes = scenes;
          req.storyboard = storyboard;
          db.prepare("UPDATE generation_jobs SET request_json = ? WHERE id = ?").run(
            JSON.stringify(req),
            job.id
          );
        }
      } catch {}
    }

    // 2. ADIM: Ortak Gemini TTS Önbellekli Seslendirme (Rastgele ses desteği + SHA-256 cache)
    const effectiveVoice = resolveEffectiveGeminiVoice(editingConfig.audioMix.ttsVoice);
    const audioSegmentPaths: string[] = [];
    const actualDurations: number[] = [];

    for (let i = 0; i < scenes.length; i++) {
      const sc = scenes[i];
      const pct = Math.round(52 + ((i + 0.5) / scenes.length) * 24);
      updateProgress(
        "tts",
        pct,
        `Sahne ${i + 1}/${scenes.length} Gemini TTS (${effectiveVoice}) ile seslendiriliyor...`,
        { currentScene: i + 1, totalScenes: scenes.length }
      );

      const segPath = path.join(tempDir, `tts_${i + 1}.mp3`);
      const emotion: SharedTtsEmotion =
        editingConfig.audioMix.ttsEmotion === "auto"
          ? ((sc.voiceEmotion || "calm") as SharedTtsEmotion)
          : editingConfig.audioMix.ttsEmotion;

      const voRes = await getOrCreateStockVoiceover({
        projectId: job.project_id,
        text: sc.voiceoverTr,
        voice: effectiveVoice,
        emotion,
        speed: editingConfig.audioMix.ttsSpeed,
      });

      fs.copyFileSync(/*turbopackIgnore: true*/ voRes.audioPath, segPath);
      audioSegmentPaths.push(segPath);
      actualDurations.push(Math.max(2.0, voRes.durationSeconds));
    }

    const masterVoicePath = path.join(tempDir, "voice_master.mp3");
    await concatAudioSegments(audioSegmentPaths, masterVoicePath);
    const totalAudioDuration = await probeAudioDurationSeconds(masterVoicePath);

    // 3. ADIM: Ortak Metin/Renkler & Logo/Marka Rozeti PNG Katmanları
    const { width, height } = resolveVideoDimensions(aspectRatio);
    const { textStyle, brandBadge, subtitles, audioMix, outroId } = editingConfig;
    const hasTopBrand =
      (brandBadge.logoPosition === "top_left" || brandBadge.logoPosition === "top_right") &&
      Boolean(brandBadge.logoUrl || (brandBadge.showBrandName && brandBadge.brandNameText));

    const fixedHeadline = (textStyle.headline || "").trim();
    const fixedSubtitle = (textStyle.subtitle || "").trim();
    const rssHeadlineMode = textStyle.rssHeadlineMode || "auto";

    let headlineOverlayPath: string | undefined;
    const useVideoCard =
      rssHeadlineMode === "video_card" ||
      (rssHeadlineMode === "auto" && Boolean(fixedHeadline || fixedSubtitle));
    const useSceneBadges =
      rssHeadlineMode === "scene_badges" ||
      (rssHeadlineMode === "auto" && !fixedHeadline && !fixedSubtitle);

    if (useVideoCard && (fixedHeadline || fixedSubtitle || storyboard?.title)) {
      const cardOut = path.join(tempDir, "headline_card.png");
      const renderedCard = await renderHeadlineCardPng({
        outputPath: cardOut,
        width,
        height,
        headline: fixedHeadline || storyboard?.title || "",
        subtitle: fixedSubtitle,
        headlineColor: textStyle.headlineColor,
        subtitleColor: textStyle.subtitleColor,
        headlineFontSize: textStyle.headlineFontSize,
        subtitleFontSize: textStyle.subtitleFontSize,
        headlineBgColor: textStyle.headlineBgColor,
        accentColor: textStyle.accentColor,
        hasTopBrand,
      });
      if (renderedCard) headlineOverlayPath = cardOut;
    }

    const sceneOverlayPaths: Array<string | undefined> = [];
    if (useSceneBadges) {
      for (let i = 0; i < scenes.length; i++) {
        const badgeText = (scenes[i].onScreenTextTr || "").trim();
        if (!badgeText) {
          sceneOverlayPaths.push(undefined);
          continue;
        }
        const badgeOut = path.join(tempDir, `scene_badge_${i + 1}.png`);
        const ok = await renderHeadlineCardPng({
          outputPath: badgeOut,
          width,
          height,
          headline: badgeText,
          subtitle: "",
          headlineColor: textStyle.headlineColor,
          subtitleColor: textStyle.subtitleColor,
          headlineFontSize: Math.max(20, Math.min(textStyle.headlineFontSize, 42)),
          subtitleFontSize: textStyle.subtitleFontSize,
          headlineBgColor: textStyle.headlineBgColor,
          accentColor: textStyle.accentColor,
          hasTopBrand,
        });
        sceneOverlayPaths.push(ok ? badgeOut : undefined);
      }
    }

    let logoOverlayPath: string | undefined;
    if (brandBadge.logoPosition !== "none") {
      const logoOut = path.join(tempDir, "brand_badge.png");
      const ok = await renderBrandLogoBadgePng({
        outputPath: logoOut,
        logoUrl: brandBadge.logoUrl,
        logoPosition: brandBadge.logoPosition,
        logoSize: brandBadge.logoSize,
        showBrandName: brandBadge.showBrandName,
        brandNameText: brandBadge.brandNameText,
        brandNameLayout: brandBadge.brandNameLayout,
        brandNameColor: brandBadge.brandNameColor,
      });
      if (ok) logoOverlayPath = logoOut;
    }

    // 4. ADIM: Ortak Montserrat Çok-Segmentli ASS Altyazı
    let assPath: string | undefined;
    if (subtitles.enabled !== false && subtitles.style !== "off") {
      assPath = path.join(tempDir, "captions.ass");
      let cursor = 0;
      const assSegments = scenes.map((sc, idx) => {
        const dur = actualDurations[idx];
        const seg = {
          text: sc.voiceoverTr,
          startSeconds: cursor,
          durationSeconds: dur,
        };
        cursor += dur;
        return seg;
      });
      const written = writeStockAssFile(assPath, {
        text: subtitles.text?.trim() || "",
        spokenDurationSeconds: totalAudioDuration,
        delaySeconds: audioMix.voiceDelaySeconds,
        segments: subtitles.text?.trim() ? undefined : assSegments,
        style: subtitles.style,
        color: subtitles.color,
        brandColor: textStyle.accentColor,
        position: subtitles.position,
        fontSize: subtitles.fontSize,
        wordsPerLine: subtitles.wordsPerLine,
        uppercase: subtitles.uppercase,
        logoPosition: brandBadge.logoPosition,
        logoSize: brandBadge.logoSize,
        width,
        height,
      });
      if (!written) assPath = undefined;
    }

    // 5. ADIM: Outro Kontrolü
    const outroRow = outroId
      ? (db
          .prepare("SELECT id, local_path FROM project_outro_videos WHERE id = ? AND project_id = ?")
          .get(outroId, job.project_id) as { id: string; local_path?: string } | undefined)
      : undefined;
    const hasOutro = Boolean(outroRow?.local_path && fs.existsSync(/*turbopackIgnore: true*/ outroRow.local_path));

    // 6. ADIM: FFmpeg Kompozisyon + Müzik Miksajı + Outro
    updateProgress(
      "composing",
      82,
      "FFmpeg xfade, marka katmanları, Montserrat altyazı ve ses miksajı uygulanıyor..."
    );

    const hasTransientMusic = Boolean(audioMix.musicSelection);
    const localBgmPath = !hasTransientMusic ? resolveLocalMusicTrackPath(audioMix.musicTrack) : "";
    const finalMp4Path = path.join(outputDir, `${job.id}.mp4`);
    const mainStagePath = hasOutro ? path.join(tempDir, "main_stage.mp4") : finalMp4Path;

    await composeRssVideo({
      scenes: scenes.map((sc, idx) => ({
        imagePath: imagePaths[idx],
        overlayPngPath: sceneOverlayPaths[idx],
        durationSeconds: actualDurations[idx],
        cameraEffect: sc.cameraEffect || "ken_burns_zoom_in",
        transition: sc.transition || "dissolve",
      })),
      voiceAudioPath: masterVoicePath,
      totalAudioDuration,
      assSubtitlePath: assPath,
      headlineOverlayPath,
      logoOverlayPath,
      logoPosition: brandBadge.logoPosition,
      bgmPath: localBgmPath || undefined,
      voiceVolume: audioMix.voiceVolume,
      voiceDelaySeconds: audioMix.voiceDelaySeconds,
      musicVolume: localBgmPath ? audioMix.musicVolume : 0,
      autoDucking: audioMix.autoDucking,
      width,
      height,
      fps: 30,
      outputPath: mainStagePath,
    });

    let totalRenderedDuration = totalAudioDuration + (audioMix.voiceDelaySeconds || 0);
    if (hasOutro && outroRow?.local_path) {
      updateProgress("outro", 90, "Seçili outro videosu ekleniyor...");
      const outroMeta = await probeOutroHasAudioAndDuration(outroRow.local_path);
      await appendOutroToVideo({
        mainVideoPath: mainStagePath,
        mainDurationSeconds: totalRenderedDuration,
        outroPath: outroRow.local_path,
        outroDurationSeconds: outroMeta.durationSeconds,
        outroHasAudio: outroMeta.hasAudio,
        outputPath: finalMp4Path,
        width,
        height,
        fps: 30,
      });
      totalRenderedDuration += outroMeta.durationSeconds;
    }

    if (hasTransientMusic && audioMix.musicSelection && audioMix.musicVolume > 0) {
      updateProgress("music_mixing", 94, "Keşfedilen müzik arka plana geçici olarak miksleniyor...");
      const verified = await resolveEmbeddableMusic(job.project_id, audioMix.musicSelection);
      await withTransientMusic(verified.downloadUrl, async (localMusicPath) => {
        await mixMusicIntoVideo({
          videoPath: finalMp4Path,
          musicPath: localMusicPath,
          offsetSeconds: audioMix.musicSelection!.offsetSeconds,
          musicVolume: audioMix.musicVolume,
          originalVolume: 1,
          outroIncluded: hasOutro,
          duckUnderSpeech: audioMix.autoDucking,
        });
      });
    }

    const finalDuration = await probeAudioDurationSeconds(finalMp4Path).catch(() => totalRenderedDuration);
    const now = new Date().toISOString();
    const roundedDuration = Math.round(finalDuration);
    db.prepare(
      `UPDATE generation_jobs
       SET status = 'complete',
           response_json = ?,
           progress_json = ?,
           completed_at = ?
       WHERE id = ?`
    ).run(
      JSON.stringify({
        url: `/api/videos/${job.id}`,
        title: storyboard?.title || req.title || "RSS Video",
        durationSeconds: roundedDuration,
        isRssVideo: true,
        narrativeStyle: storyboard?.narrativeStyle || req.narrativeStyle,
        visualMood: storyboard?.visualMood || req.visualMood,
        ttsVoiceUsed: effectiveVoice,
        videoEditingConfig: editingConfig,
      }),
      JSON.stringify({
        phase: "complete",
        percent: 100,
        detail: `RSS Video hazır (${roundedDuration} sn • ${scenes.length} sahne).`,
        updatedAt: now,
      }),
      now,
      job.id
    );
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE generation_jobs
       SET status = 'failed',
           error = ?,
           progress_json = ?,
           completed_at = ?
       WHERE id = ?`
    ).run(
      errorMsg.slice(0, 1200),
      JSON.stringify({
        phase: "failed",
        percent: 100,
        detail: errorMsg.slice(0, 300),
        updatedAt: now,
      }),
      now,
      job.id
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
