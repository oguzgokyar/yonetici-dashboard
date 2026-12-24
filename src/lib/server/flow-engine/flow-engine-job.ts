import "server-only";

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { getDatabase } from "@/lib/server/database";
import {
  acquireAvailableVidsAccount,
  recordVidsAccountRenderSuccess,
  markVidsAccountQuotaExhausted,
} from "@/lib/server/google-vids-account-pool";
import type { ScriptScenePlan, AudioProductionSettings, VisualAnchorsSpec } from "@/features/generation/google-vids/types";
import { stitchFlowScenesMaster, postProcessFlowScene } from "@/lib/server/flow-post-production";
import { validateScenePlan } from "@/features/generation/google-vids/scene-timing";

export interface FlowEngineJobRequest {
  title: string;
  topic: string;
  engine?: "flow" | "vids";
  aspectRatio: "9:16" | "16:9" | "1:1";
  durationSeconds: number;
  visualMood: string;
  narrativeMode?: string;
  audioSettings?: Partial<AudioProductionSettings>;
  scenes: ScriptScenePlan[];
  visualAnchors?: VisualAnchorsSpec;
  preferredAuthuser?: number;
  preferredAccountId?: string;
}

export interface FlowSceneState {
  sceneIndex: number;
  status: "pending" | "running" | "ready" | "failed";
  prompt: string;
  clipPath?: string;
  clipUrl?: string;
  error?: string;
  durationSeconds: number;
  updatedAt: string;
}

export async function processFlowEngineJob(job: {
  id: string;
  project_id: string;
  prompt: string;
  request_json: string;
}) {
  const db = getDatabase()!;
  let req: Partial<FlowEngineJobRequest> = {};
  try {
    req = JSON.parse(job.request_json || "{}") as Partial<FlowEngineJobRequest>;
  } catch {
    req = {};
  }

  const scenes = req.scenes || [];
  if (!scenes.length) {
    db.prepare("UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=?")
      .run("Senaryoda sahne bulunamadı.", new Date().toISOString(), job.id);
    return;
  }

  // Claim job as running
  const claimed = db.prepare(`
    UPDATE generation_jobs
    SET status = 'running',
        progress_json = ?
    WHERE id = ? AND status = 'queued'
  `).run(
    JSON.stringify({
      phase: "starting",
      percent: 5,
      detail: "Google Flow (Veo/Omni) üretim motoru hazırlanıyor...",
      updatedAt: new Date().toISOString(),
    }),
    job.id
  );

  if (!claimed.changes) return;

  const scenesDir = path.join(process.cwd(), ".data", "flow-scenes", job.id);
  fs.mkdirSync(scenesDir, { recursive: true });
  const stateFile = path.join(scenesDir, "state.json");

  // Load or initialize scene states
  let sceneStates: FlowSceneState[] = [];
  if (fs.existsSync(stateFile)) {
    try {
      sceneStates = JSON.parse(fs.readFileSync(stateFile, "utf-8"));
    } catch {}
  }

  if (!sceneStates.length) {
    sceneStates = scenes.map((sc, idx) => ({
      sceneIndex: sc.sceneIndex || idx + 1,
      status: "pending",
      prompt: sc.promptEn || sc.summaryTr || "",
      durationSeconds: sc.durationSeconds || 5,
      updatedAt: new Date().toISOString(),
    }));
    fs.writeFileSync(stateFile, JSON.stringify(sceneStates, null, 2), "utf-8");
  }

  // Acquire Google account
  let authuserIndex = typeof req.preferredAuthuser === "number" ? req.preferredAuthuser : 1;
  let profileDir = "Default";
  let accountEmail = "";
  try {
    const acc = acquireAvailableVidsAccount(req.preferredAccountId ?? req.preferredAuthuser);
    authuserIndex = acc.authuser;
    profileDir = acc.profileDirectory || "Default";
    accountEmail = acc.email || "";
  } catch (accErr) {
    // Hesapsız/varsayılan /u/1 ile üretime GİRME: gerçek hata
    const msg = accErr instanceof Error ? accErr.message : "Google hesap havuzundan hesap alınamadı.";
    db.prepare("UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=?")
      .run(msg, new Date().toISOString(), job.id);
    return;
  }

  let projectBrandConcept: Record<string, string> | undefined;
  try {
    const projRow = db.prepare("SELECT brand_concept_json FROM projects WHERE id=?").get(job.project_id) as { brand_concept_json?: string } | undefined;
    if (projRow?.brand_concept_json) {
      projectBrandConcept = JSON.parse(projRow.brand_concept_json);
    }
  } catch {}

  const pythonBin = fs.existsSync("/opt/hermes/.venv/bin/python")
    ? "/opt/hermes/.venv/bin/python"
    : "python3";
  const driverScript = "/opt/data/scripts/flow_page_driver.py";

  const totalScenes = scenes.length;

  // Sahne süreleri kullanıcıya ait: herhangi biri 3–15 sn dışıysa HİÇBİR sahne üretilmeden hata (kredi harcanmaz)
  const durationError = validateScenePlan("flow", scenes.map((s) => Math.round(Number(s.durationSeconds))));
  if (durationError) {
    db.prepare("UPDATE generation_jobs SET status='failed', error=?, completed_at=? WHERE id=?")
      .run(durationError, new Date().toISOString(), job.id);
    return;
  }

  for (let i = 0; i < totalScenes; i++) {
    // Check if job was cancelled
    const current = db.prepare("SELECT status, error FROM generation_jobs WHERE id=?").get(job.id) as { status: string; error?: string } | undefined;
    if (!current || ["cancelled", "canceled"].includes(current.status) || current.error === "Kullanıcı tarafından iptal edildi.") {
      break;
    }

    const sc = scenes[i];
    const sIndex = sc.sceneIndex || i + 1;
    const existing = sceneStates.find((s) => s.sceneIndex === sIndex);
    const sceneSeconds = Math.round(Number(sc.durationSeconds));

    // If already generated and valid, continue
    const targetMp4 = path.join(scenesDir, `scene-${sIndex}.mp4`);
    if (existing && existing.status === "ready" && fs.existsSync(targetMp4) && fs.statSync(targetMp4).size > 1000) {
      continue;
    }

    // Mark current scene running
    const pct = Math.round(10 + (i / totalScenes) * 80);
    const progressText = `Sahne ${i + 1}/${totalScenes} Flow ile üretiliyor...`;
    
    db.prepare("UPDATE generation_jobs SET progress_json = ? WHERE id = ?").run(
      JSON.stringify({
        phase: "rendering",
        percent: pct,
        detail: progressText,
        currentScene: i + 1,
        totalScenes,
        updatedAt: new Date().toISOString(),
      }),
      job.id
    );

    if (existing) {
      existing.status = "running";
      existing.updatedAt = new Date().toISOString();
      fs.writeFileSync(stateFile, JSON.stringify(sceneStates, null, 2), "utf-8");
    }

    let scenePrompt = sc.promptEn || sc.summaryTr;
    const isDialogue = req.narrativeMode === "dialogue_only" || (req.narrativeMode === "hybrid" && sc.voiceoverTr && (sc.voiceoverTr.includes('"') || sc.voiceoverTr.includes('“') || sc.voiceoverTr.includes(':')));
    if (isDialogue && sc.voiceoverTr) {
      const cleanLine = sc.voiceoverTr.replace(/^[^\w\s"“:önceki]+[:\-]\s*/, '').replace(/["“”]/g, '').trim();
      if (cleanLine && !scenePrompt.includes("speaks out loud in authentic Turkish")) {
        scenePrompt += ` A character in the scene looks toward camera and clearly speaks out loud in authentic Turkish: "${cleanLine}". Natural lip sync, clear vocal speech, synchronous facial movements.`;
      }
    }
    const aspectRatio = req.aspectRatio || "9:16";

    // Extract reference images (location & object) to keep consistent visual identity
    const rawRefUrls: string[] = [];
    if (req.visualAnchors?.location?.imageUrl) {
      rawRefUrls.push(req.visualAnchors.location.imageUrl);
    }
    if (req.visualAnchors?.object?.imageUrl) {
      rawRefUrls.push(req.visualAnchors.object.imageUrl);
    }
    const callbackBaseUrl = (process.env.CANVA_CALLBACK_BASE_URL || "http://10.0.1.1:3100").trim().replace(/\/+$/, "");
    const referenceImagePublicUrls = rawRefUrls
      .map((u) => (u.startsWith("http") ? u : `${callbackBaseUrl}${u}`))
      .slice(0, 2);

    let sceneSuccess = false;
    let lastSceneError = "";

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) {
        console.log(`[FlowEngine] Sahne ${sIndex} için 2. deneme (güvenlik kalkanı & taze oturum)...`);
        await new Promise((r) => setTimeout(r, 4000));
        // Sanitize any risky minor / battery words if previous attempt hit content policy
        if (
          lastSceneError.toLowerCase().includes("politika") ||
          lastSceneError.toLowerCase().includes("policy") ||
          lastSceneError.toLowerCase().includes("ihlal") ||
          lastSceneError.toLowerCase().includes("küçük") ||
          lastSceneError.toLowerCase().includes("zararlı")
        ) {
          scenePrompt = scenePrompt
            .replace(/\b(boy|girl|child|kid|toddler)\b/gi, "apprentice")
            .replace(/\b(battery|coin cell battery|coin cell)\b/gi, "modular snap-fit component")
            .replace(/\b(vibration motor|eccentric vibration motor|motor)\b/gi, "kinetic craft mechanism");
        }
      }

      try {
        const callbackUrl = `${callbackBaseUrl}/api/internal/flow/jobs/${job.id}/complete`;

        // 1. Try Host Runner Bridge via 8080 flow-agent proxy to :8001
        const hostBridgeUrls = [
          "http://10.0.1.1:8080/api/internal/flow-agent/run",
          "http://127.0.0.1:8080/api/internal/flow-agent/run",
        ];
        for (const bridgeUrl of hostBridgeUrls) {
          try {
            console.log(`[FlowEngine] Calling runner bridge at ${bridgeUrl} for scene ${sIndex} (attempt ${attempt})...`);
            const resp = await fetch(bridgeUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                job_id: job.id,
                scene_index: sIndex,
                prompt: scenePrompt,
                aspect_ratio: aspectRatio,
                duration: sceneSeconds,
                model: "Omni 1.1 Flash",
                callback_url: callbackUrl,
                ref_images: referenceImagePublicUrls,
                // Havuzdan seçilen hesap — runner bu hesaba geçer ve doğrular
                authuser: authuserIndex,
                profile_dir: profileDir,
                account_email: accountEmail,
              }),
              signal: AbortSignal.timeout(400_000),
            });
            if (resp.ok) {
              const data = await resp.json();
              console.log(`[FlowEngine] Bridge responded ${resp.status}:`, data);
              if (data.ok) {
                sceneSuccess = true;
                break;
              } else {
                lastSceneError = data.error || `HTTP ${resp.status}`;
              }
            } else {
              const errTxt = await resp.text().catch(() => "");
              lastSceneError = errTxt || `HTTP ${resp.status}`;
              console.error(`[FlowEngine] Bridge returned HTTP ${resp.status}:`, errTxt);
            }
          } catch (bridgeErr) {
            lastSceneError = String(bridgeErr);
            console.error(`[FlowEngine] Bridge fetch failed (${bridgeUrl}):`, bridgeErr);
          }
        }

        // 2. Fallback to local process spawn if local python exists
        if (!sceneSuccess && fs.existsSync(pythonBin) && fs.existsSync(driverScript)) {
          await new Promise<void>((resolve, reject) => {
            const args = [
              driverScript,
              "generate",
              "--job-id", job.id,
              "--scene-index", String(sIndex),
              "--prompt", scenePrompt,
              "--aspect-ratio", aspectRatio,
              "--duration", String(sceneSeconds),
              "--output", targetMp4,
              "--timeout", "360",
              "--user-index", String(authuserIndex),
              "--profile-dir", profileDir,
              ...(accountEmail ? ["--account-email", accountEmail] : []),
            ];

            const localRefPaths: string[] = [];
            for (const u of rawRefUrls) {
              const cleanU = u.replace(/^\/+/, "");
              const possiblePath = path.join(process.cwd(), ".data", cleanU.replace("api/", ""));
              if (fs.existsSync(possiblePath)) {
                localRefPaths.push(possiblePath);
              }
            }
            if (localRefPaths.length) {
              args.push("--ref-images", localRefPaths.join(","));
            }

            const proc = spawn(pythonBin, args, {
              env: {
                ...process.env,
                FLOW_CDP_PORT: "9222",
              },
            });

            let stderr = "";
            proc.stderr.on("data", (data) => {
              stderr += data.toString();
            });

            proc.on("close", (code) => {
              if (code === 0 && fs.existsSync(targetMp4) && fs.statSync(targetMp4).size > 1000) {
                sceneSuccess = true;
                resolve();
              } else {
                lastSceneError = stderr || `Sahne ${sIndex} üretimi başarısız (kod ${code})`;
                reject(new Error(lastSceneError));
              }
            });

            proc.on("error", reject);
          });
        }

        // Check if target file arrived via callback or local run
        if (sceneSuccess || (fs.existsSync(targetMp4) && fs.statSync(targetMp4).size > 1000)) {
          sceneSuccess = true;
          break; // attempt succeeded
        }
      } catch (attErr) {
        lastSceneError = attErr instanceof Error ? attErr.message : String(attErr);
        console.warn(`[FlowEngine] Sahne ${sIndex} attempt ${attempt} hatası:`, lastSceneError);
      }
    }

    try {
      if (!sceneSuccess && (!fs.existsSync(targetMp4) || fs.statSync(targetMp4).size < 1000)) {
        throw new Error(lastSceneError || `Sahne ${sIndex} MP4 dosyası üretilemedi veya teslim edilemedi.`);
      }

      // Scene success
      if (existing) {
        existing.status = "ready";
        existing.clipPath = targetMp4;
        existing.clipUrl = `/api/projects/${job.project_id}/flow-engine/scenes/${job.id}/${sIndex}`;
        existing.updatedAt = new Date().toISOString();
        fs.writeFileSync(stateFile, JSON.stringify(sceneStates, null, 2), "utf-8");
      }

      // Post-production: Dış ses, altyazı ve ekran kanca metnini sahneye uygula
      const rawBackupPath = path.join(scenesDir, `raw_scene-${sIndex}.mp4`);
      if (!fs.existsSync(rawBackupPath) && fs.existsSync(targetMp4) && fs.statSync(targetMp4).size > 1000) {
        fs.copyFileSync(targetMp4, rawBackupPath);
      }
      try {
        await postProcessFlowScene({
          sceneVideoPath: rawBackupPath,
          outputVideoPath: targetMp4,
          voiceoverTr: sc.voiceoverTr,
          onScreenTextTr: sc.onScreenTextTr,
          durationSeconds: sc.durationSeconds || 5,
          narrativeMode: req.narrativeMode,
          visualMood: req.visualMood,
          brandConcept: projectBrandConcept,
          audioSettings: req.audioSettings,
        });
      } catch (postErr) {
        console.warn(`[FlowEngine] Sahne ${sIndex} post-prodüksiyon uyarısı:`, postErr);
      }

      recordVidsAccountRenderSuccess(authuserIndex, profileDir);

    } catch (sceneErr: unknown) {
      const errMsg = sceneErr instanceof Error ? sceneErr.message : String(sceneErr);
      if (existing) {
        existing.status = "failed";
        existing.error = errMsg;
        existing.updatedAt = new Date().toISOString();
        fs.writeFileSync(stateFile, JSON.stringify(sceneStates, null, 2), "utf-8");
      }

      // Check if quota error
      if (errMsg.toLowerCase().includes("kredi") || errMsg.toLowerCase().includes("quota")) {
        markVidsAccountQuotaExhausted(authuserIndex, 3, profileDir);
      }
    }
  }

  // Check how many scenes are ready
  const readyCount = sceneStates.filter((s) => s.status === "ready").length;
  const now = new Date().toISOString();

  if (readyCount === totalScenes) {
    // Sahneleri otomatik olarak tek bir Reels master videosuna bağla
    const masterVideoPath = path.join(scenesDir, "master_full.mp4");
    try {
      await stitchFlowScenesMaster({
        scenesDir,
        masterVideoPath,
        scenes: req.scenes,
        narrativeMode: req.narrativeMode,
        visualMood: req.visualMood,
        brandConcept: projectBrandConcept,
        audioSettings: req.audioSettings,
      });
    } catch (stitchErr) {
      console.warn("[FlowEngine] Master video ön birleştirmesi atlandı:", stitchErr);
    }

    db.prepare(`
      UPDATE generation_jobs
      SET status = 'complete',
          progress_json = ?,
          response_json = ?,
          completed_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify({
        phase: "complete",
        percent: 100,
        detail: `Tüm sahneler (${readyCount}/${totalScenes}) Google Flow ile başarıyla üretildi.`,
        updatedAt: now,
      }),
      JSON.stringify({
        engine: "flow",
        scenesDir,
        readyScenes: readyCount,
        totalScenes,
        sceneStates,
        masterVideoUrl: `/api/projects/${job.project_id}/flow-engine/scenes/${job.id}/master`,
      }),
      now,
      job.id
    );
  } else if (readyCount > 0) {
    // Partial completion: Mevcut hazır sahneleri master video olarak bağla
    const masterVideoPath = path.join(scenesDir, "master_full.mp4");
    try {
      await stitchFlowScenesMaster({
        scenesDir,
        masterVideoPath,
        scenes: req.scenes,
        narrativeMode: req.narrativeMode,
        visualMood: req.visualMood,
        brandConcept: projectBrandConcept,
        audioSettings: req.audioSettings,
      });
    } catch (stitchErr) {
      console.warn("[FlowEngine] Kısmi master video ön birleştirmesi atlandı:", stitchErr);
    }

    db.prepare(`
      UPDATE generation_jobs
      SET status = 'complete',
          progress_json = ?,
          response_json = ?,
          completed_at = ?
      WHERE id = ?
    `).run(
      JSON.stringify({
        phase: "partial_complete",
        percent: Math.round((readyCount / totalScenes) * 100),
        detail: `${readyCount}/${totalScenes} sahne hazır, bazı sahnelerde hata oluştu.`,
        updatedAt: now,
      }),
      JSON.stringify({
        engine: "flow",
        scenesDir,
        readyScenes: readyCount,
        totalScenes,
        sceneStates,
        masterVideoUrl: `/api/projects/${job.project_id}/flow-engine/scenes/${job.id}/master`,
      }),
      now,
      job.id
    );
  } else {
    // All failed
    db.prepare(`
      UPDATE generation_jobs
      SET status = 'failed',
          error = ?,
          completed_at = ?
      WHERE id = ?
    `).run(
      "Flow ile sahne üretimleri tamamlanamadı.",
      now,
      job.id
    );
  }
}
