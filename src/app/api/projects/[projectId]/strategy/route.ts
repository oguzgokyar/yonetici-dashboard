import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDatabase } from "@/lib/server/database";
import { GrowthStore } from "@/lib/server/platform-growth-store";
import {
  generateFullStrategyAndIdeas,
  checkAndFinalizeHermesRun,
  ColumnType,
  StrategyIdea,
} from "@/lib/server/strategy-generator";
import type { GrowthNativeFormat } from "@/lib/strategy-types";
import {
  approveState,
  documentStatus,
  formatBrandContext,
  prefillState,
  validateState,
  type BrandWorkspacePayload,
} from "@/lib/strategy-brand-brief";
import {
  computeStrategyStale,
  readBrief,
  resolveServerStateWithProvenance,
  strategyContextHash,
  writeBrief,
  type SavedBrief,
} from "@/lib/server/strategy-brand-store";
import {
  bindHermesRunId,
  finalizeStrategyResult,
  markStrategyGenerationFailed,
} from "@/lib/server/strategy-result-store";

export const runtime = "nodejs";
export const maxDuration = 300;

const SUPPORTED_CHANNELS = ["Instagram", "TikTok", "YouTube"] as const;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function inTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    try {
      db.exec("ROLLBACK");
    } catch {}
    throw err;
  }
}

function mapErrorResponse(err: unknown, fallbackStatus = 400) {
  if (err instanceof HttpError) {
    return NextResponse.json({ success: false, error: err.message }, { status: err.status });
  }
  const msg = err instanceof Error ? err.message : "İşlem tamamlanamadı.";
  const match = msg.match(/^(400|404|409)\s+(.+)$/);
  if (match) {
    return NextResponse.json({ success: false, error: match[2] }, { status: Number(match[1]) });
  }
  return NextResponse.json({ success: false, error: msg }, { status: fallbackStatus });
}

function parseProjectBrand(brandJson: string | null | undefined): Record<string, unknown> {
  if (!brandJson) return {};
  const parsed = JSON.parse(brandJson);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

type StrategyRow = {
  project_id: string;
  brand_name: string;
  brand_description: string;
  social_channels_json: string;
  competitors_json: string;
  brand_identity_json: string;
  competitor_analysis_json: string;
  audience_voc_json: string;
  growth_strategy_json: string;
  generation_status: string;
  current_run_id: string;
  engine_type: string;
  skills_used_json: string;
  created_at: string;
  updated_at: string;
};

type StrategyIdeaRow = {
  id: string;
  column_type: string;
  title: string;
  hook: string;
  description: string;
  structure_json: string;
  target_channel: string;
  native_format?: GrowthNativeFormat | null;
  idea_type?: string | null;
  skill_source?: string | null;
  status: "suggested" | "hidden";
  created_at: string;
};

function buildWorkspacePayload(
  proj: { name?: string; brand_json?: string | null },
  strategyRow: StrategyRow | undefined,
  savedBrief: SavedBrief | null,
): BrandWorkspacePayload {
  if (savedBrief) {
    const brandName = (strategyRow?.brand_name as string) || proj.name || "";
    const channels = strategyRow
      ? (JSON.parse(strategyRow.social_channels_json || "[]") as string[])
      : [...SUPPORTED_CHANNELS];
    const competitors = strategyRow
      ? (JSON.parse(strategyRow.competitors_json || "[]") as string[])
      : [];
    return {
      mode: "structured",
      state: savedBrief.state,
      revision: savedBrief.revision,
      documentStatus: documentStatus(brandName, savedBrief.state),
      strategyStale: computeStrategyStale(strategyRow, savedBrief, brandName, channels, competitors),
    };
  }

  const brandObj = parseProjectBrand(proj.brand_json);
  return {
    mode: "legacy",
    state: prefillState(brandObj, (strategyRow?.brand_description as string) || ""),
    revision: 0,
    documentStatus: "draft",
    strategyStale: false,
  };
}

function validateChannelAndCompetitorInputs(body: Record<string, unknown>) {
  if (typeof body.brandName !== "string" || !body.brandName.trim()) {
    throw new HttpError(400, "Marka adı zorunludur.");
  }
  const brandName = body.brandName.trim();

  if (
    !Array.isArray(body.socialChannels) ||
    body.socialChannels.length === 0 ||
    body.socialChannels.some(
      (c) => typeof c !== "string" || !(SUPPORTED_CHANNELS as readonly string[]).includes(c),
    )
  ) {
    throw new HttpError(400, "En az bir geçerli sosyal medya kanalı seçilmelidir.");
  }
  const socialChannels = Array.from(new Set(body.socialChannels as string[]));

  if (!Array.isArray(body.competitors) || body.competitors.some((c) => typeof c !== "string")) {
    throw new HttpError(400, "Rakip listesi geçerli metin dizisi olmalıdır.");
  }
  const competitors = (body.competitors as string[]).map((c) => c.trim()).filter(Boolean);

  return { brandName, socialChannels, competitors };
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const db = getDatabase()!;

  const proj = db
    .prepare("SELECT id, name, brand_json FROM projects WHERE id = ?")
    .get(projectId) as { id: string; name: string; brand_json: string } | undefined;
  if (!proj) {
    return NextResponse.json({ success: false, error: "Proje bulunamadı." }, { status: 404 });
  }

  let savedBrief = readBrief(db, projectId);
  let strategyRow = db
    .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
    .get(projectId) as StrategyRow | undefined;

  // If in-flight generation exists, attempt background check/finalization for real Hermes runs only
  if (strategyRow?.generation_status === "generating" && strategyRow?.current_run_id) {
    const runId = String(strategyRow.current_run_id);
    const isRealHermesRun = !runId.startsWith("pending:") && !runId.startsWith("local_");
    if (isRealHermesRun) {
      try {
        const checkRes = await checkAndFinalizeHermesRun(
          runId,
          JSON.parse(strategyRow.competitors_json || "[]"),
        );
        if (checkRes.status === "completed" && checkRes.result) {
          finalizeStrategyResult(db, projectId, runId, checkRes.result);
          strategyRow = db
            .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
            .get(projectId) as StrategyRow | undefined;
          savedBrief = readBrief(db, projectId);
        } else {
          const updatedTime = new Date(
            strategyRow.updated_at || strategyRow.created_at || 0,
          ).getTime();
          if (Date.now() - updatedTime > 10 * 60 * 1000) {
            markStrategyGenerationFailed(db, projectId, runId);
            strategyRow = db
              .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
              .get(projectId) as StrategyRow | undefined;
          }
        }
      } catch (e) {
        console.warn("[Strategy GET Hermes Sync Warning]", e);
      }
    } else {
      const updatedTime = new Date(
        strategyRow.updated_at || strategyRow.created_at || 0,
      ).getTime();
      if (Date.now() - updatedTime > 10 * 60 * 1000) {
        markStrategyGenerationFailed(db, projectId, runId);
        strategyRow = db
          .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
          .get(projectId) as StrategyRow | undefined;
      }
    }
  }

  const ideasRows = db
    .prepare("SELECT * FROM project_strategy_ideas WHERE project_id = ? ORDER BY created_at DESC")
    .all(projectId) as unknown as StrategyIdeaRow[];

  const columns: Record<ColumnType, { suggested: StrategyIdea[]; hidden: StrategyIdea[] }> = {
    vertical_video: { suggested: [], hidden: [] },
    carousel: { suggested: [], hidden: [] },
    single_post: { suggested: [], hidden: [] },
    engagement: { suggested: [], hidden: [] },
  };

  for (const row of ideasRows) {
    const colType = row.column_type as ColumnType;
    if (columns[colType]) {
      const idea: StrategyIdea = {
        id: row.id,
        columnType: colType,
        title: row.title,
        hook: row.hook,
        description: row.description,
        structure: JSON.parse(row.structure_json || "[]"),
        targetChannel: row.target_channel,
        nativeFormat: row.native_format || undefined,
        ideaType: row.idea_type || "problem_solution",
        skillSource: row.skill_source || "outlier-post-finder",
        status: row.status,
        createdAt: row.created_at,
      };
      if (row.status === "hidden") {
        columns[colType].hidden.push(idea);
      } else {
        columns[colType].suggested.push(idea);
      }
    }
  }

  const brandWorkspace = buildWorkspacePayload(proj, strategyRow, savedBrief);

  if (!strategyRow) {
    const b = parseProjectBrand(proj.brand_json);
    const brandDesc =
      (typeof b.description === "string" && b.description) ||
      (typeof b.concept === "string" && b.concept) ||
      "";
    return NextResponse.json({
      success: true,
      hasStrategy: false,
      initialData: {
        brandName: proj.name || "",
        brandDescription: brandDesc,
        socialChannels: ["Instagram", "TikTok", "YouTube"],
        competitors: [],
      },
      columns,
      brandWorkspace,
    });
  }

  return NextResponse.json({
    success: true,
    hasStrategy: true,
    strategy: {
      brandName: strategyRow.brand_name,
      brandDescription: strategyRow.brand_description,
      socialChannels: JSON.parse(strategyRow.social_channels_json || "[]"),
      competitors: JSON.parse(strategyRow.competitors_json || "[]"),
      brandIdentity: JSON.parse(strategyRow.brand_identity_json || "{}"),
      competitorAnalysis: JSON.parse(strategyRow.competitor_analysis_json || "{}"),
      audienceVoc: JSON.parse(strategyRow.audience_voc_json || "{}"),
      growthStrategy: JSON.parse(strategyRow.growth_strategy_json || "{}"),
      generationStatus: strategyRow.generation_status || "idle",
      currentRunId: strategyRow.current_run_id || "",
      engineType: strategyRow.engine_type || "Hermes Agent",
      skillsUsed: JSON.parse(strategyRow.skills_used_json || "[]"),
      updatedAt: strategyRow.updated_at,
    },
    columns,
    brandWorkspace,
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ success: false, error: "Geçersiz istek gövdesi." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Geçersiz JSON gövdesi." }, { status: 400 });
  }

  const db = getDatabase()!;

  try {
    const { brandName, socialChannels, competitors } = validateChannelAndCompetitorInputs(body);

    // Legacy PUT path (no brandWorkspace provided)
    if (body.brandWorkspace === undefined) {
      if (body.brandDescription !== undefined && typeof body.brandDescription !== "string") {
        throw new HttpError(400, "Marka açıklaması metin olmalıdır.");
      }
      const brandDescription =
        typeof body.brandDescription === "string" ? body.brandDescription.trim() : "";

      const brandWorkspace = inTransaction(db, () => {
        const proj = db
          .prepare("SELECT id, name, brand_json FROM projects WHERE id = ?")
          .get(projectId) as { id: string; name: string; brand_json: string } | undefined;
        if (!proj) throw new HttpError(404, "Proje bulunamadı.");

        if (readBrief(db, projectId)) {
          throw new HttpError(
            409,
            "Bu projede yapılandırılmış marka belgesi kullanılıyor; eski kayıt isteğiyle üzerine yazılamaz.",
          );
        }

        const existingStrat = db
          .prepare("SELECT generation_status FROM project_brand_strategies WHERE project_id = ?")
          .get(projectId) as { generation_status?: string } | undefined;
        if (existingStrat?.generation_status === "generating") {
          throw new HttpError(
            409,
            "Strateji üretimi devam ederken marka bilgileri değiştirilemez.",
          );
        }

        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO project_brand_strategies (
            project_id, brand_name, brand_description, social_channels_json, competitors_json,
            brand_identity_json, competitor_analysis_json, audience_voc_json, growth_strategy_json,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, '{}', '{}', '{}', '{}', ?, ?)
          ON CONFLICT(project_id) DO UPDATE SET
            brand_name = excluded.brand_name,
            brand_description = excluded.brand_description,
            social_channels_json = excluded.social_channels_json,
            competitors_json = excluded.competitors_json,
            updated_at = excluded.updated_at`,
        ).run(
          projectId,
          brandName,
          brandDescription,
          JSON.stringify(socialChannels),
          JSON.stringify(competitors),
          now,
          now,
        );

        if (proj.brand_json) {
          const brandObj = parseProjectBrand(proj.brand_json);
          brandObj.brandName = brandName;
          brandObj.description = brandDescription;
          db.prepare("UPDATE projects SET brand_json = ? WHERE id = ?").run(
            JSON.stringify(brandObj),
            projectId,
          );
          proj.brand_json = JSON.stringify(brandObj);
        }

        const updatedStrat = db
          .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
          .get(projectId) as StrategyRow | undefined;
        return buildWorkspacePayload(proj, updatedStrat, null);
      });

      return NextResponse.json({
        success: true,
        message: "Marka ve niş bilgileri başarıyla kaydedildi.",
        brandWorkspace,
      });
    }

    // Structured PUT path
    if (
      !body.brandWorkspace ||
      typeof body.brandWorkspace !== "object" ||
      Array.isArray(body.brandWorkspace)
    ) {
      throw new HttpError(400, "Geçersiz marka çalışma alanı verisi.");
    }
    const bw = body.brandWorkspace as Record<string, unknown>;
    if (bw.action !== "save" && bw.action !== "approve") {
      throw new HttpError(400, "Geçersiz işlem türü.");
    }
    if (typeof bw.revision !== "number" || !Number.isSafeInteger(bw.revision) || bw.revision < 0) {
      throw new HttpError(400, "Geçersiz revision değeri.");
    }

    const brandWorkspace = inTransaction(db, () => {
      const proj = db
        .prepare("SELECT id, name, brand_json FROM projects WHERE id = ?")
        .get(projectId) as { id: string; name: string; brand_json: string } | undefined;
      if (!proj) throw new HttpError(404, "Proje bulunamadı.");

      const existingStrat = db
        .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
        .get(projectId) as StrategyRow | undefined;
      if (existingStrat?.generation_status === "generating") {
        throw new HttpError(
          409,
          "Strateji üretimi devam ederken marka bilgileri değiştirilemez.",
        );
      }

      const previous = readBrief(db, projectId);
      const next = resolveServerStateWithProvenance(db, projectId, {
        brief: bw.brief,
        document: bw.document,
        previous,
        provenanceReceipt: bw.provenanceReceipt,
      });
      validateState(next);
      const state = bw.action === "approve" ? approveState(brandName, next) : next;

      const saved = writeBrief(db, projectId, state, bw.revision as number);
      const now = new Date().toISOString();
      const nextBrandDescription =
        bw.action === "approve"
          ? formatBrandContext(state)
          : ((existingStrat?.brand_description as string) ?? "");

      db.prepare(
        `INSERT INTO project_brand_strategies (
          project_id, brand_name, brand_description, social_channels_json, competitors_json,
          brand_identity_json, competitor_analysis_json, audience_voc_json, growth_strategy_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '{}', '{}', '{}', '{}', ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET
          brand_name = excluded.brand_name,
          brand_description = excluded.brand_description,
          social_channels_json = excluded.social_channels_json,
          competitors_json = excluded.competitors_json,
          updated_at = excluded.updated_at`,
      ).run(
        projectId,
        brandName,
        nextBrandDescription,
        JSON.stringify(socialChannels),
        JSON.stringify(competitors),
        now,
        now,
      );

      const updatedStrat = db
        .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
        .get(projectId) as StrategyRow | undefined;
      return buildWorkspacePayload(proj, updatedStrat, saved);
    });

    return NextResponse.json({
      success: true,
      message:
        bw.action === "approve"
          ? "Marka belgesi onaylandı."
          : "Marka ve niş bilgileri başarıyla kaydedildi.",
      brandWorkspace,
    });
  } catch (err) {
    return mapErrorResponse(err);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ success: false, error: "Geçersiz istek gövdesi." }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: false, error: "Geçersiz JSON gövdesi." }, { status: 400 });
  }

  const db = getDatabase()!;
  let generationToken = "";
  let runBrandName = "";
  let runBrandDescription = "";
  let runSocialChannels: string[] = [];
  let runCompetitors: string[] = [];
  let isStructuredMode = false;

  try {
    inTransaction(db, () => {
      const proj = db
        .prepare("SELECT id, name FROM projects WHERE id = ?")
        .get(projectId) as { id: string; name: string } | undefined;
      if (!proj) throw new HttpError(404, "Proje bulunamadı.");

      const existing = db
        .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
        .get(projectId) as StrategyRow | undefined;
      if (existing?.generation_status === "generating") {
        throw new HttpError(
          409,
          "Strateji üretimi şu anda devam ediyor. Lütfen tamamlanmasını bekleyin.",
        );
      }

      const savedBrief = readBrief(db, projectId);
      generationToken = `pending:${randomUUID()}`;
      const lockTime = new Date().toISOString();

      if (savedBrief) {
        isStructuredMode = true;
        if (
          typeof body.brandRevision !== "number" ||
          !Number.isSafeInteger(body.brandRevision)
        ) {
          throw new HttpError(
            409,
            "Yapılandırılmış marka belgesi için güncel revizyon gereklidir.",
          );
        }
        if (body.brandRevision !== savedBrief.revision) {
          throw new HttpError(
            409,
            "Marka bilgileri değişti; güncel sürümü yükleyip tekrar deneyin.",
          );
        }

        runBrandName = ((existing?.brand_name as string) || proj.name || "").trim();
        runSocialChannels = existing
          ? (JSON.parse(existing.social_channels_json || "[]") as string[])
          : [...SUPPORTED_CHANNELS];
        runCompetitors = existing
          ? (JSON.parse(existing.competitors_json || "[]") as string[])
          : [];

        if (documentStatus(runBrandName, savedBrief.state) !== "approved") {
          throw new HttpError(409, "Strateji üretmeden önce marka belgesini onaylayın.");
        }

        runBrandDescription = formatBrandContext(savedBrief.state);
        const pendingHash = strategyContextHash(
          runBrandName,
          savedBrief.state,
          runSocialChannels,
          runCompetitors,
        );

        db.prepare(
          `INSERT INTO project_brand_strategies (
            project_id, brand_name, brand_description, social_channels_json, competitors_json,
            generation_status, current_run_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'generating', ?, ?, ?)
          ON CONFLICT(project_id) DO UPDATE SET
            brand_name = excluded.brand_name,
            brand_description = excluded.brand_description,
            social_channels_json = excluded.social_channels_json,
            competitors_json = excluded.competitors_json,
            generation_status = 'generating',
            current_run_id = excluded.current_run_id,
            updated_at = excluded.updated_at`,
        ).run(
          projectId,
          runBrandName,
          runBrandDescription,
          JSON.stringify(runSocialChannels),
          JSON.stringify(runCompetitors),
          generationToken,
          lockTime,
          lockTime,
        );

        db.prepare(
          `UPDATE project_brand_briefs
           SET pending_context_hash = ?, pending_run_id = ?, updated_at = ?
           WHERE project_id = ?`,
        ).run(pendingHash, generationToken, lockTime, projectId);
      } else {
        // Legacy mode
        if (typeof body.brandName !== "string" || !body.brandName.trim()) {
          throw new HttpError(400, "Marka adı zorunludur.");
        }
        runBrandName = body.brandName.trim();
        runBrandDescription =
          typeof body.brandDescription === "string" ? body.brandDescription.trim() : "";
        runSocialChannels = Array.isArray(body.socialChannels)
          ? body.socialChannels.filter((c): c is string => typeof c === "string")
          : ["Instagram", "TikTok", "YouTube"];
        runCompetitors = Array.isArray(body.competitors)
          ? body.competitors.filter((c): c is string => typeof c === "string").map((c) => c.trim()).filter(Boolean)
          : [];

        db.prepare(
          `INSERT INTO project_brand_strategies (
            project_id, brand_name, brand_description, social_channels_json, competitors_json,
            generation_status, current_run_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'generating', ?, ?, ?)
          ON CONFLICT(project_id) DO UPDATE SET
            brand_name = excluded.brand_name,
            brand_description = excluded.brand_description,
            social_channels_json = excluded.social_channels_json,
            competitors_json = excluded.competitors_json,
            generation_status = 'generating',
            current_run_id = excluded.current_run_id,
            updated_at = excluded.updated_at`,
        ).run(
          projectId,
          runBrandName,
          runBrandDescription,
          JSON.stringify(runSocialChannels),
          JSON.stringify(runCompetitors),
          generationToken,
          lockTime,
          lockTime,
        );
      }
    });
  } catch (err) {
    return mapErrorResponse(err);
  }

  let expectedRunId = generationToken;

  try {
    const fullResult = await generateFullStrategyAndIdeas({
      brandName: runBrandName,
      brandDescription: runBrandDescription,
      socialChannels: runSocialChannels,
      competitors: runCompetitors,
      onDispatched: (runId) => {
        try {
          if (bindHermesRunId(db, projectId, generationToken, runId)) {
            expectedRunId = runId;
          }
        } catch (err) {
          console.warn("[Strategy onDispatched Error]", err);
        }
      },
    });

    const finalized = finalizeStrategyResult(db, projectId, expectedRunId, fullResult);
    if (!finalized) {
      const isHermesRescueRun =
        Boolean(expectedRunId) &&
        expectedRunId !== generationToken &&
        !expectedRunId.startsWith("pending:") &&
        !expectedRunId.startsWith("local_");
      const currentRow = isHermesRescueRun
        ? (db
            .prepare("SELECT * FROM project_brand_strategies WHERE project_id = ?")
            .get(projectId) as StrategyRow | undefined)
        : undefined;
      if (
        currentRow?.generation_status === "completed" &&
        currentRow.current_run_id === expectedRunId
      ) {
        return NextResponse.json({
          success: true,
          message: "Strateji ve içerik fikirleri başarıyla oluşturuldu.",
          overview: {
            brandIdentity: JSON.parse(currentRow.brand_identity_json || "{}"),
            competitorAnalysis: JSON.parse(currentRow.competitor_analysis_json || "{}"),
            audienceVoc: JSON.parse(currentRow.audience_voc_json || "{}"),
            growthStrategy: JSON.parse(currentRow.growth_strategy_json || "{}"),
          },
          engineType: currentRow.engine_type || fullResult.engineType,
          runId: currentRow.current_run_id,
          skillsUsed: JSON.parse(currentRow.skills_used_json || "[]"),
        });
      }

      return NextResponse.json(
        {
          success: false,
          error: "Strateji üretimi sıfırlandığı veya başka bir koşu ile değiştiği için sonuç kaydedilmedi.",
        },
        { status: 409 },
      );
    }

    if (isStructuredMode) {
      // Ensure brand_json was untouched in structured mode (handled by finalizeStrategyResult)
    }

    return NextResponse.json({
      success: true,
      message: "Strateji ve içerik fikirleri başarıyla oluşturuldu.",
      overview: fullResult.overview,
      engineType: fullResult.engineType,
      runId: fullResult.runId,
      skillsUsed: fullResult.skillsUsed,
    });
  } catch (error: unknown) {
    console.error("[Generate Strategy Error]", error);
    markStrategyGenerationFailed(db, projectId, expectedRunId);
    const message = error instanceof Error ? error.message : "Strateji üretilemedi.";
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 },
    );
  }
}

// DELETE: Stratejiyi ve fikirleri tamamen sıfırla
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params;
  const db = getDatabase()!;

  try {
    new GrowthStore(db).reset(projectId);
  } catch (err) {
    return mapErrorResponse(err, 500);
  }

  db.prepare("DELETE FROM project_strategy_ideas WHERE project_id = ?").run(projectId);

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE project_brand_strategies SET
      brand_identity_json = '{}',
      competitor_analysis_json = '{}',
      audience_voc_json = '{}',
      growth_strategy_json = '{}',
      generation_status = 'idle',
      current_run_id = '',
      skills_used_json = '[]',
      updated_at = ?
    WHERE project_id = ?`,
  ).run(now, projectId);

  if (
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_brand_briefs'")
      .get()
  ) {
    db.prepare(
      `UPDATE project_brand_briefs
       SET strategy_context_hash = '',
           pending_context_hash = '',
           pending_run_id = '',
           updated_at = ?
       WHERE project_id = ?`,
    ).run(now, projectId);
  }

  return NextResponse.json({
    success: true,
    message: "Strateji ve içerik fikirleri başarıyla sıfırlandı.",
  });
}
