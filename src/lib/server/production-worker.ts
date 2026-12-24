import "server-only";
import { randomUUID } from "node:crypto";
import { withHeavyJob, acquireHeavyJob, releaseHeavyJob } from "@/lib/server/heavy-job-coordinator";
import { getDatabase } from "@/lib/server/database";
import { renderFramedStockVideo } from "@/lib/server/stock-video-renderer";
import { getCanvaConfig, createJobCallbackToken } from "@/lib/server/canva-config";
import { buildHermesCanvaTaskPrompt } from "@/lib/server/hermes-canva-task";
import { dispatchHermesCanvaTask } from "@/lib/server/hermes-agent-client";
import { getCanvaHermesModel } from "@/lib/server/canva-hermes-model";
import { processGoogleVidsJob } from "@/lib/server/google-vids-service";
import { processFlowEngineJob } from "@/lib/server/flow-engine/flow-engine-job";
import { processRssVideoJob } from "@/lib/server/rss-video-composer";

/**
 * Process-local FIFO plus mandatory shared host coordinator admission.
 * This in-memory chain alone is NOT a cross-process/global lock.
 */
interface FifoQueueState {
  tail: Promise<unknown>;
  isDrainingDb: boolean;
}

const globalFifo = globalThis as unknown as {
  __fifoProductionQueue?: FifoQueueState;
};

if (!globalFifo.__fifoProductionQueue) {
  globalFifo.__fifoProductionQueue = {
    tail: Promise.resolve(),
    isDrainingDb: false,
  };
}

/**
 * Enqueues an async task into the global FIFO execution chain.
 * If another task is currently running, this waits until all earlier tasks finish,
 * then executes `fn()` and resolves with its result.
 */
function enqueueLocal<T>(fn: () => Promise<T>): Promise<T> {
  const state = globalFifo.__fifoProductionQueue!;
  const next = state.tail.then(fn);
  state.tail = next.catch(err => { console.error('[FIFO Queue] Task failed:', err); });
  return next;
}

export function runInFifoQueue<T>(jobId: string | undefined, fn: () => Promise<T>): Promise<T> {
  const id = jobId || randomUUID();
  return enqueueLocal(() => withHeavyJob(`production:${id}`, `dashboard:${randomUUID()}`, fn));
}

async function waitForCanvaCompletion(jobId: string): Promise<void> {
  const startedAt = Date.now();
  const MAX_EXECUTION_WAIT_MS = 15 * 60 * 1000; // Fiilen çalışmaya başladığı andan itibaren 15 dakika tavan bekleme süresi

  while (true) {
    const db = getDatabase();
    if (!db) return;

    const job = db
      .prepare('SELECT id, status, created_at FROM generation_jobs WHERE id=?')
      .get(jobId) as { id: string; status: string; created_at?: string } | undefined;

    // Görev silinmişse veya tamamlanmış/başarısızsa döngüyü derhal kır
    if (!job || ['complete', 'failed'].includes(job.status)) return;

    // Yalnızca işin fiilen işletim süresi (startedAt) 15 dakikayı geçerse zaman aşımına uğrat
    // Kuyrukta bekleme süresi (created_at) zaman aşımını tetiklemez!
    const executionElapsed = Date.now() - startedAt;

    if (executionElapsed > MAX_EXECUTION_WAIT_MS) {
      console.warn(`[Production Worker] Canva görevi (${jobId}) çalışma süresi zaman aşımına uğradı, kilit serbest bırakılıyor.`);
      const now = new Date().toISOString();
      db.prepare(`
        UPDATE generation_jobs
        SET status = 'failed', error = 'İşlem zaman aşımına uğradı (otomatik kurtarma).', completed_at = ?
        WHERE id = ?
      `).run(now, jobId);
      return;
    }

    await new Promise(resolve => setTimeout(resolve, 1000));
  }
}

export async function runCanvaLifetime(job: Parameters<typeof processCanvaJob>[0], resume = false): Promise<void> {
  // Canva operations execute concurrently via cloud API without blocking host heavy jobs
  if (!resume) {
    await processCanvaJob(job);
  }
}

/** Callback routes call this to trigger next cycles */
export async function finishCanvaCoordination(jobId: string): Promise<void> {
  triggerCanvaWorker();
  triggerProductionWorker();
}

/**
 * Triggers parallel dispatch for queued Canva jobs.
 * Canva jobs run concurrently via Canva Cloud API without FIFO blocking.
 */
export function triggerCanvaWorker(): void {
  try {
    const db = getDatabase();
    if (!db) return;

    const queuedCanvaJobs = db.prepare(`
      SELECT id, project_id, type, provider, model, prompt, request_json, created_at
      FROM generation_jobs
      WHERE status = 'queued' AND type = 'canva'
      ORDER BY created_at ASC
    `).all() as unknown as Parameters<typeof processCanvaJob>[0][];

    for (const cJob of queuedCanvaJobs) {
      void processCanvaJob(cJob).catch(err => {
        console.error(`[Canva Direct Worker] Error processing job ${cJob.id}:`, err);
      });
    }
  } catch (err) {
    console.error('[Canva Worker Error]:', err);
  }
}

/**
 * Triggers the database-backed FIFO worker for background jobs (Stock Video & Google Vids)
 * that are stored with status = 'queued' in `generation_jobs`.
 */
export function triggerProductionWorker(): void {
  // Always trigger Canva worker immediately for concurrent non-blocking execution
  triggerCanvaWorker();

  const state = globalFifo.__fifoProductionQueue!;
  if (state.isDrainingDb) return;
  state.isDrainingDb = true;

  void enqueueLocal(async () => {
    try {
      const db = getDatabase();
      if (!db) return;

      while (true) {
        // Fetch the oldest queued heavy background job (Stock Video or Google Vids)
        const nextJob = db.prepare(`
          SELECT id, project_id, type, provider, model, prompt, request_json, created_at
          FROM generation_jobs
          WHERE status = 'queued' AND type IN ('video', 'google-vids')
          ORDER BY created_at ASC, rowid ASC
          LIMIT 1
        `).get() as {
          id: string;
          project_id: string;
          type: string;
          provider: string;
          model: string;
          prompt: string;
          request_json: string;
          created_at: string;
        } | undefined;

        if (!nextJob) {
          break;
        }

        if (nextJob.type === "video") {
          let isRssVideo = nextJob.model === "rss-video-composer";
          if (!isRssVideo) {
            try {
              const req = JSON.parse(nextJob.request_json || "{}");
              isRssVideo = Boolean(req.isRssVideo || req.renderer === "rss-video-composer");
            } catch {}
          }
          if (isRssVideo) {
            await withHeavyJob(`production:${nextJob.id}`, `dashboard:${randomUUID()}`, () => processRssVideoJob(nextJob));
          } else {
            await withHeavyJob(`production:${nextJob.id}`, `dashboard:${randomUUID()}`, () => processStockVideoJob(nextJob));
          }
        } else if (nextJob.type === "google-vids") {
          let isFlow = false;
          try {
            const req = JSON.parse(nextJob.request_json || "{}");
            isFlow = req.engine === "flow";
          } catch {}
          try {
            if (isFlow) {
              await withHeavyJob(`google-vids:${nextJob.id}`, `dashboard:${randomUUID()}`, () => processFlowEngineJob(nextJob));
            } else {
              await withHeavyJob(`google-vids:${nextJob.id}`, `dashboard:${randomUUID()}`, () => processGoogleVidsJob(nextJob));
            }
          } catch (jobErr) {
            // Ör. havuzda oturumu açık hesap yok: iş kuyrukta sonsuza dek beklemesin, gerçek hata görünsün.
            const msg = jobErr instanceof Error ? jobErr.message : String(jobErr);
            console.error(`[Production Worker] google-vids ${nextJob.id} başarısız:`, msg);
            db.prepare(
              "UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=? AND status IN ('queued','running')"
            ).run(msg, new Date().toISOString(), nextJob.id);
          }
        }
      }
    } finally {
      state.isDrainingDb = false;
    }
  }).catch(err => { console.error('[Production Worker] Coordination unavailable; jobs remain queued:', err); });
}

interface StockJobRequest {
  sourceStockVideoId?: string;
  frameStyle?: "none" | "blur_padding" | "modern_card" | "split_screen" | "minimal_glow";
  headline?: string;
  subtitle?: string;
  headlineColor?: string;
  subtitleColor?: string;
  headlineFontSize?: number;
  subtitleFontSize?: number;
  headlineBgColor?: string;
  accentColor?: string;
  logoUrl?: string;
  logoPosition?: "top_left" | "top_right" | "bottom_left" | "bottom_right" | "bottom_center" | "none";
  logoSize?: number;
  showBrandName?: boolean;
  brandNameText?: string;
  brandNameLayout?: "row" | "stack";
  brandNameColor?: string;
  customOverlayId?: string;
  outroId?: string;
  musicTrack?: string;
  musicSelection?: Parameters<typeof renderFramedStockVideo>[0]["musicSelection"];
  originalVolume?: number;
  musicVolume?: number;
  maxDurationSeconds?: number;
  flipHorizontal?: boolean;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  voiceoverId?: string;
  voiceoverText?: string;
  ttsVoice?: Parameters<typeof renderFramedStockVideo>[0]["ttsVoice"];
  ttsVoiceUsed?: Parameters<typeof renderFramedStockVideo>[0]["ttsVoiceUsed"];
  ttsEmotion?: Parameters<typeof renderFramedStockVideo>[0]["ttsEmotion"];
  ttsSpeed?: Parameters<typeof renderFramedStockVideo>[0]["ttsSpeed"];
  voiceVolume?: number;
  voiceDelaySeconds?: number;
  voiceDurationPolicy?: Parameters<typeof renderFramedStockVideo>[0]["voiceDurationPolicy"];
  autoDucking?: boolean;
  patternInterruptZoom?: boolean;
  subtitleConfig?: Parameters<typeof renderFramedStockVideo>[0]["subtitleConfig"];
  socialCaption?: string;
  socialHashtags?: string[];
  autoAiScript?: boolean;
  autoHookHeadline?: boolean;
  autoSocialCaption?: boolean;
  includeBrandCta?: boolean;
  aiToneStyle?: Parameters<typeof renderFramedStockVideo>[0]["aiToneStyle"];
  engagementGoal?: Parameters<typeof renderFramedStockVideo>[0]["engagementGoal"];
  hookFormula?: Parameters<typeof renderFramedStockVideo>[0]["hookFormula"];
  commentTriggerEnabled?: boolean;
  useVisionAnalysis?: boolean;
  aiTopicHint?: string;
}

async function processStockVideoJob(job: {
  id: string;
  project_id: string;
  request_json: string;
}) {
  const db = getDatabase()!;
  let req: StockJobRequest = {};
  try {
    req = JSON.parse(job.request_json || "{}") as StockJobRequest;
  } catch {
    req = {};
  }

  const claimed = db.prepare(`
    UPDATE generation_jobs
    SET status = 'rendering',
        progress_json = ?
    WHERE id = ? AND status = 'queued'
  `).run(
    JSON.stringify({
      phase: "rendering",
      percent: 25,
      detail: "FFmpeg ile video çerçevesi ve efektler işleniyor...",
      updatedAt: new Date().toISOString(),
    }),
    job.id
  );

  if (!claimed.changes) return;

  try {
    await renderFramedStockVideo({
      jobId: job.id,
      projectId: job.project_id,
      stockVideoId: req.sourceStockVideoId || "",
      frameStyle: req.frameStyle || "blur_padding",
      headline: req.headline,
      subtitle: req.subtitle,
      headlineColor: req.headlineColor,
      subtitleColor: req.subtitleColor,
      headlineFontSize: req.headlineFontSize,
      subtitleFontSize: req.subtitleFontSize,
      headlineBgColor: req.headlineBgColor,
      accentColor: req.accentColor,
      logoUrl: req.logoUrl,
      logoPosition: req.logoPosition,
      logoSize: req.logoSize,
      showBrandName: req.showBrandName,
      brandNameText: req.brandNameText,
      brandNameLayout: req.brandNameLayout,
      brandNameColor: req.brandNameColor,
      customOverlayId: req.customOverlayId,
      outroId: req.outroId,
      musicTrack: req.musicTrack,
      musicSelection: req.musicSelection,
      originalVolume: req.originalVolume,
      musicVolume: req.musicVolume,
      maxDurationSeconds: req.maxDurationSeconds,
      flipHorizontal: req.flipHorizontal === true,
      trimStartSeconds: req.trimStartSeconds,
      trimEndSeconds: req.trimEndSeconds,
      voiceoverId: req.voiceoverId,
      voiceoverText: req.voiceoverText,
      ttsVoice: req.ttsVoice,
      ttsVoiceUsed: req.ttsVoiceUsed,
      ttsEmotion: req.ttsEmotion,
      ttsSpeed: req.ttsSpeed,
      voiceVolume: req.voiceVolume,
      voiceDelaySeconds: req.voiceDelaySeconds,
      voiceDurationPolicy: req.voiceDurationPolicy,
      autoDucking: req.autoDucking,
      patternInterruptZoom: req.patternInterruptZoom,
      subtitleConfig: req.subtitleConfig,
      socialCaption: req.socialCaption,
      socialHashtags: req.socialHashtags,
      autoAiScript: req.autoAiScript,
      autoHookHeadline: req.autoHookHeadline,
      autoSocialCaption: req.autoSocialCaption,
      includeBrandCta: req.includeBrandCta,
      aiToneStyle: req.aiToneStyle,
      engagementGoal: req.engagementGoal,
      hookFormula: req.hookFormula,
      commentTriggerEnabled: req.commentTriggerEnabled,
      useVisionAnalysis: req.useVisionAnalysis,
      aiTopicHint: req.aiTopicHint,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    db.prepare(`
      UPDATE generation_jobs
      SET status = 'failed', error = ?, completed_at = ?
      WHERE id = ?
    `).run(errorMsg.slice(0, 1000), new Date().toISOString(), job.id);
  }
}

interface CanvaJobRequest {
  prompt?: string;
  contentType: Parameters<typeof buildHermesCanvaTaskPrompt>[0]["contentType"];
  slideCount: number;
  style: Parameters<typeof buildHermesCanvaTaskPrompt>[0]["style"];
  brandSnapshot: Parameters<typeof buildHermesCanvaTaskPrompt>[0]["brandSnapshot"];
}

async function processCanvaJob(job: {
  id: string;
  project_id: string;
  prompt: string;
  request_json: string;
}) {
  const db = getDatabase()!;
  let req: any = {};
  try {
    req = JSON.parse(job.request_json || "{}");
  } catch {
    req = {};
  }

  // Handle Karoselden Videoya Dönüştürme modu
  if (req.mode === "canva_video_export") {
    db.prepare("UPDATE generation_jobs SET status='rendering', progress_json=? WHERE id=? AND status='queued'").run(
      JSON.stringify({
        phase: "rendering",
        percent: 30,
        detail: "Canva Cloud MP4 render ediliyor...",
        updatedAt: new Date().toISOString(),
      }),
      job.id
    );

    try {
      const { exportPackageVideoHelper } = await import("@/lib/server/canva-video-service");
      const res = await exportPackageVideoHelper({
        database: db,
        packageId: req.packageId,
        projectId: job.project_id,
        designId: req.designId,
        slideCount: req.slideCount,
        durationPerSlide: req.durationPerSlide,
        useMagicAnimate: req.useMagicAnimate,
        coordinationJobId: `production:${job.id}`,
      });

      if (res.ok) {
        const now = new Date().toISOString();
        db.prepare(
          "UPDATE generation_jobs SET status='complete', response_json=?, progress_json=?, completed_at=? WHERE id=?"
        ).run(
          JSON.stringify({ videoUrl: res.videoUrl, videoAssetId: res.videoAssetId, duration: res.duration }),
          JSON.stringify({ phase: "complete", percent: 100, detail: "Video hazır", updatedAt: now }),
          now,
          job.id
        );
      } else {
        throw new Error(res.message || "Video oluşturulamadı.");
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      db.prepare("UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=?").run(
        errMsg.slice(0, 1000),
        new Date().toISOString(),
        job.id
      );
    }
    return;
  }

  const canvaConfig = getCanvaConfig();
  const callbackBaseUrl = (process.env.CANVA_CALLBACK_BASE_URL || "").trim().replace(/\/+$/, "");

  if (!callbackBaseUrl) {
    db.prepare("UPDATE generation_jobs SET status='failed', error=? WHERE id=?").run(
      "CANVA_CALLBACK_BASE_URL yapılandırılmamış.",
      job.id
    );
    return;
  }

  const taskPrompt = buildHermesCanvaTaskPrompt({
    jobId: job.id,
    projectId: job.project_id,
    prompt: req.prompt || job.prompt,
    contentType: req.contentType || "instagram_carousel",
    slideCount: req.slideCount || 6,
    style: req.style || "clean_minimal",
    brandSnapshot: req.brandSnapshot || { name: "" },
    callbackBaseUrl,
    callbackToken: createJobCallbackToken(canvaConfig.callbackToken, job.id),
  });

  let model: string;
  try {
    model = getCanvaHermesModel();
  } catch (err) {
    db.prepare("UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=? AND status='queued'").run(
      err instanceof Error ? err.message : String(err), new Date().toISOString(), job.id
    );
    return;
  }

  const claimed = db.prepare("UPDATE generation_jobs SET status='dispatching', progress_json=?, model=? WHERE id=? AND status='queued'").run(
    JSON.stringify({
      phase: "dispatching",
      percent: 10,
      detail: "Hermes Agent'a görev gönderiliyor...",
      updatedAt: new Date().toISOString(),
    }),
    model,
    job.id
  );

  if (!claimed.changes) return;

  try {
    const dispatchResult = await dispatchHermesCanvaTask({
      baseUrl: canvaConfig.baseUrl,
      apiKey: canvaConfig.apiKey,
      taskPrompt,
      model,
      timeoutMs: 15000,
    });

    if (dispatchResult.dispatched) {
      db.prepare("UPDATE generation_jobs SET status='running', progress_json=? WHERE id=? AND status='dispatching'").run(
        JSON.stringify({
          phase: "running",
          percent: 20,
          detail: "Hermes üretimi başlattı",
          runId: dispatchResult.runId || null,
          updatedAt: new Date().toISOString(),
        }),
        job.id
      );
    } else {
      // No HTTP rejection means transport failure may hide an accepted asynchronous run.
      const uncertain = !dispatchResult.status;
      db.prepare(`UPDATE generation_jobs SET status='${uncertain ? 'coordination_uncertain' : 'failed'}', error=? WHERE id=?`).run(
        dispatchResult.error || "Hermes görev kabul etmedi",
        job.id
      );
    }
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    db.prepare("UPDATE generation_jobs SET status='coordination_uncertain', error=? WHERE id=?").run(
      errMsg.slice(0, 1000),
      job.id
    );
  }
}
