import 'server-only';
import { NextResponse } from 'next/server';
import type { DatabaseSync } from 'node:sqlite';
import {
  resolveDescription,
  type BrandDescriptionWorkspace,
  type BrandDescriptionRunMode,
  type BrandDescriptionRunStatus,
} from '@/lib/brand-description';
import type { BrandDocumentProvenance } from '@/lib/strategy-brand-brief';
import {
  descriptionContextHash,
  getActiveDescriptionRun,
  getLatestTerminalDescriptionRun,
  parseRunArtifact,
  readDescription,
  type BrandDescriptionRun,
  type BrandDescriptionRunArtifact,
  type SavedBrandDescription,
} from '@/lib/server/brand-description-store';
import {
  computeStrategyStale,
  hasCompletedStrategyOutput,
  readBrief,
  type SavedBrief,
} from '@/lib/server/strategy-brand-store';

export const SUPPORTED_CHANNELS = ['Instagram', 'TikTok', 'YouTube'] as const;
export const MAX_REQUEST_BODY_BYTES = 65_536;
export const MAX_BRAND_NAME_CHARS = 200;
export const MAX_COMPETITORS_COUNT = 50;
export const MAX_COMPETITOR_CHARS = 300;

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type PublicBrandDescriptionRun = {
  id: string;
  projectId: string;
  mode: BrandDescriptionRunMode;
  status: BrandDescriptionRunStatus;
  baseRevision: number;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  artifact: BrandDescriptionRunArtifact | null;
};

export type StrategyRowLike = {
  project_id?: string;
  brand_name?: string;
  brand_description?: string;
  social_channels_json?: string;
  competitors_json?: string;
  brand_identity_json?: string;
  competitor_analysis_json?: string;
  audience_voc_json?: string;
  growth_strategy_json?: string;
  generation_status?: string;
  current_run_id?: string;
  engine_type?: string;
  skills_used_json?: string;
  created_at?: string;
  updated_at?: string;
};

export type ProjectRowLike = {
  id: string;
  name?: string | null;
  brand_json?: string | null;
};

export function safeErrorMessage(error: unknown, fallback = 'İşlem tamamlanamadı.'): string {
  const raw = error instanceof Error ? error.message : fallback;
  return raw.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 400);
}

export function mapHttpErrorResponse(err: unknown, fallbackStatus = 400) {
  if (err instanceof HttpError) {
    return NextResponse.json(
      { success: false, error: safeErrorMessage(err) },
      { status: err.status },
    );
  }
  const msg = safeErrorMessage(err);
  const match = msg.match(/^(400|404|409|500)\s+(.+)$/);
  if (match) {
    return NextResponse.json(
      { success: false, error: match[2] },
      { status: Number(match[1]) },
    );
  }
  return NextResponse.json({ success: false, error: msg }, { status: fallbackStatus });
}

export async function readJsonBody(
  request: Request,
  maxBytes = MAX_REQUEST_BODY_BYTES,
): Promise<Record<string, unknown>> {
  let parsed: unknown;
  if (typeof request.text === 'function') {
    const raw = await request.text();
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
      throw new HttpError(400, 'İstek gövdesi 64 KiB sınırını aşıyor.');
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'Geçersiz JSON gövdesi.');
    }
  } else {
    try {
      parsed = await request.json();
    } catch {
      throw new HttpError(400, 'Geçersiz JSON gövdesi.');
    }
    if (Buffer.byteLength(JSON.stringify(parsed ?? null), 'utf8') > maxBytes) {
      throw new HttpError(400, 'İstek gövdesi 64 KiB sınırını aşıyor.');
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Geçersiz istek gövdesi.');
  }
  return parsed as Record<string, unknown>;
}

export function validateStrategyMetadata(body: Record<string, unknown>) {
  if (typeof body.brandName !== 'string' || !body.brandName.trim()) {
    throw new HttpError(400, 'Marka adı zorunludur.');
  }
  const brandName = body.brandName.trim();
  if (brandName.length > MAX_BRAND_NAME_CHARS) {
    throw new HttpError(400, `Marka adı en fazla ${MAX_BRAND_NAME_CHARS} karakter olabilir.`);
  }

  if (
    !Array.isArray(body.socialChannels) ||
    body.socialChannels.length === 0 ||
    body.socialChannels.some(
      (c) => typeof c !== 'string' || !(SUPPORTED_CHANNELS as readonly string[]).includes(c),
    )
  ) {
    throw new HttpError(400, 'En az bir geçerli sosyal medya kanalı seçilmelidir.');
  }
  const socialChannels = Array.from(new Set(body.socialChannels as string[]));

  if (!Array.isArray(body.competitors) || body.competitors.some((c) => typeof c !== 'string')) {
    throw new HttpError(400, 'Rakip listesi geçerli metin dizisi olmalıdır.');
  }
  if (body.competitors.length > MAX_COMPETITORS_COUNT) {
    throw new HttpError(400, `En fazla ${MAX_COMPETITORS_COUNT} rakip girilebilir.`);
  }
  const competitors = (body.competitors as string[])
    .map((c) => {
      const trimmed = c.trim();
      if (trimmed.length > MAX_COMPETITOR_CHARS) {
        throw new HttpError(400, `Her rakip en fazla ${MAX_COMPETITOR_CHARS} karakter olabilir.`);
      }
      return trimmed;
    })
    .filter(Boolean);

  return { brandName, socialChannels, competitors };
}

export function parseProjectBrand(brandJson: string | null | undefined): Record<string, unknown> {
  if (!brandJson) return {};
  const parsed = JSON.parse(brandJson);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {};
}

export function parseStringArrayJson(
  raw: string | null | undefined,
  fallback: string[],
): string[] {
  if (!raw) return fallback;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? (parsed as string[]) : fallback;
}

export function toPublicDescriptionRun(run: BrandDescriptionRun): PublicBrandDescriptionRun {
  return {
    id: run.id,
    projectId: run.projectId,
    mode: run.mode,
    status: run.status,
    baseRevision: run.baseRevision,
    error: run.error,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    artifact: run.status === 'completed' ? parseRunArtifact(run) : null,
  };
}

export function computeDescriptionStrategyStale(
  strategyRow: StrategyRowLike | undefined,
  savedDesc: SavedBrandDescription | null,
  brandName: string,
  channels: string[],
  competitors: string[],
): boolean {
  if (!savedDesc) return false;
  if (!hasCompletedStrategyOutput(strategyRow)) return false;
  if (!savedDesc.strategyContextHash) return true;
  return (
    savedDesc.strategyContextHash !==
    descriptionContextHash(brandName, savedDesc.description, channels, competitors)
  );
}

export function deriveBrandDescriptionWorkspace(
  db: DatabaseSync,
  projectId: string,
  preloaded?: {
    proj?: ProjectRowLike;
    strategyRow?: StrategyRowLike | undefined;
    savedBrief?: SavedBrief | null;
    savedDesc?: SavedBrandDescription | null;
  },
): BrandDescriptionWorkspace {
  const proj =
    preloaded?.proj ??
    (db
      .prepare('SELECT id, name, brand_json FROM projects WHERE id = ?')
      .get(projectId) as ProjectRowLike | undefined);
  if (!proj) {
    throw new HttpError(404, 'Proje bulunamadı.');
  }

  let strategyRow = preloaded?.strategyRow;
  if (strategyRow === undefined && !(preloaded && 'strategyRow' in preloaded)) {
    const hasStratTable = Boolean(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_brand_strategies'")
        .get(),
    );
    strategyRow = hasStratTable
      ? (db
          .prepare('SELECT * FROM project_brand_strategies WHERE project_id = ?')
          .get(projectId) as StrategyRowLike | undefined)
      : undefined;
  }

  const savedDesc =
    preloaded && 'savedDesc' in preloaded
      ? preloaded.savedDesc ?? null
      : readDescription(db, projectId);

  const activeRunRaw = getActiveDescriptionRun(db, projectId);
  const activeRun =
    activeRunRaw && (activeRunRaw.status === 'queued' || activeRunRaw.status === 'running')
      ? {
          id: activeRunRaw.id,
          mode: activeRunRaw.mode,
          status: activeRunRaw.status,
        }
      : null;

  const latestRaw = getLatestTerminalDescriptionRun(db, projectId);
  const latestRun =
    latestRaw &&
    (latestRaw.status === 'completed' ||
      latestRaw.status === 'failed' ||
      latestRaw.status === 'cancelled')
      ? {
          id: latestRaw.id,
          status: latestRaw.status,
          error: latestRaw.error,
        }
      : null;

  const brandName = (
    (typeof strategyRow?.brand_name === 'string' && strategyRow.brand_name) ||
    (typeof proj.name === 'string' && proj.name) ||
    ''
  ).trim();
  const channels = strategyRow
    ? parseStringArrayJson(strategyRow.social_channels_json, [])
    : [...SUPPORTED_CHANNELS];
  const competitors = strategyRow
    ? parseStringArrayJson(strategyRow.competitors_json, [])
    : [];

  if (savedDesc) {
    return {
      description: savedDesc.description,
      revision: savedDesc.revision,
      source: savedDesc.source,
      provenance: savedDesc.provenance,
      sources: savedDesc.sources,
      warnings: savedDesc.warnings,
      strategyStale: computeDescriptionStrategyStale(
        strategyRow,
        savedDesc,
        brandName,
        channels,
        competitors,
      ),
      activeRun,
      latestRun,
    };
  }

  const savedBrief =
    preloaded && 'savedBrief' in preloaded
      ? preloaded.savedBrief ?? null
      : readBrief(db, projectId);
  const fallback =
    strategyRow && typeof strategyRow.brand_description === 'string'
      ? strategyRow.brand_description
      : '';

  const description = resolveDescription(null, savedBrief?.state ?? null, fallback);
  const hasContent = description.length > 0;

  return {
    description,
    revision: 0,
    source: hasContent ? 'legacy' : 'none',
    provenance: hasContent ? (savedBrief?.state.provenance ?? null) : null,
    sources: [],
    warnings: [],
    strategyStale: savedBrief
      ? computeStrategyStale(strategyRow, savedBrief, brandName, channels, competitors)
      : false,
    activeRun,
    latestRun,
  };
}

export function migrateLegacyDescriptionForStrategyStartTx(
  db: DatabaseSync,
  projectId: string,
  params: {
    description: string;
    provenance: BrandDocumentProvenance | null;
    pendingHash: string;
    pendingRunId: string;
    now: string;
  },
): void {
  const res = db
    .prepare(
      `INSERT INTO project_brand_descriptions(
         project_id, description, revision, source, provenance_json, generated_text_hash,
         sources_json, warnings_json, strategy_context_hash, pending_context_hash, pending_run_id,
         created_at, updated_at
       ) VALUES (?, ?, 1, 'manual', ?, '', '[]', '[]', '', ?, ?, ?, ?)
       ON CONFLICT(project_id) DO NOTHING`,
    )
    .run(
      projectId,
      params.description,
      JSON.stringify(params.provenance),
      params.pendingHash,
      params.pendingRunId,
      params.now,
      params.now,
    );

  if (Number(res.changes) !== 1) {
    throw new HttpError(409, 'Marka açıklaması değişti; güncel sürümü yükleyip tekrar deneyin.');
  }
}
