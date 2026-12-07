import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  extractLegacyDescriptionText,
  validateDescription,
  type BrandDescriptionRunMode,
  type BrandDescriptionRunStatus,
  type SiteSource,
} from '@/lib/brand-description';
import type { BrandDescriptionContext } from './brand-description-context';
import type { BrandDescriptionGenerationResult } from './strategy-brand-generator';
import {
  normalizeProvenance,
  type BrandDocumentProvenance,
} from '@/lib/strategy-brand-brief';

export const DESCRIPTION_LEASE_MS = 240_000;
const DEFAULT_SOCIAL_CHANNELS = ['Instagram', 'TikTok', 'YouTube'];

export type SavedBrandDescription = {
  projectId: string;
  description: string;
  revision: number;
  source: 'manual' | 'ai_generated' | 'ai_edited';
  provenance: BrandDocumentProvenance | null;
  generatedTextHash: string;
  sources: SiteSource[];
  warnings: string[];
  strategyContextHash: string;
  pendingContextHash: string;
  pendingRunId: string;
  createdAt: string;
  updatedAt: string;
};

export type BrandDescriptionRun = {
  id: string;
  projectId: string;
  mode: BrandDescriptionRunMode;
  status: BrandDescriptionRunStatus;
  baseRevision: number;
  inputJson: string;
  inputHash: string;
  owner: string | null;
  leaseExpiresAt: number | null;
  resultJson: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BrandDescriptionRunArtifact = {
  description: string;
  provenance: BrandDocumentProvenance;
  sources: SiteSource[];
  warnings: string[];
  generatedTextHash: string;
};

export type SaveBrandDescriptionInput = {
  description: string;
  expectedRevision: number;
  generationRunId?: string | null;
};

export type BrandDescriptionMetadata = {
  brandName: string;
  socialChannels: string[];
  competitors: string[];
};

export type EnqueueBrandDescriptionOptions = {
  mode: BrandDescriptionRunMode;
  expectedRevision: number;
  retry?: boolean;
};

export type EnqueueBrandDescriptionResult = {
  run: BrandDescriptionRun | null;
  created: boolean;
  reason: 'enqueued' | 'active' | 'already_exists' | 'failed_dedupe';
};

export type FinishBrandDescriptionResult = {
  ok: boolean;
  applied: boolean;
  status: BrandDescriptionRunStatus | 'missing';
  revision?: number;
};

type RawDescriptionRow = {
  project_id: string;
  description: string;
  revision: number;
  source: string;
  provenance_json: string;
  generated_text_hash: string;
  sources_json: string;
  warnings_json: string;
  strategy_context_hash: string;
  pending_context_hash: string;
  pending_run_id: string;
  created_at: string;
  updated_at: string;
};

type RawRunRow = {
  id: string;
  project_id: string;
  mode: BrandDescriptionRunMode;
  status: BrandDescriptionRunStatus;
  base_revision: number;
  input_json: string;
  input_hash: string;
  owner: string | null;
  lease_expires_at: number | null;
  result_json: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
};

export function migrateBrandDescriptions(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_brand_descriptions (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      description TEXT NOT NULL DEFAULT '',
      revision INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'manual',
      provenance_json TEXT NOT NULL DEFAULT 'null',
      generated_text_hash TEXT NOT NULL DEFAULT '',
      sources_json TEXT NOT NULL DEFAULT '[]',
      warnings_json TEXT NOT NULL DEFAULT '[]',
      strategy_context_hash TEXT NOT NULL DEFAULT '',
      pending_context_hash TEXT NOT NULL DEFAULT '',
      pending_run_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_brand_description_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      mode TEXT NOT NULL CHECK(mode IN ('ensure','refresh')),
      status TEXT NOT NULL CHECK(status IN ('queued','running','completed','failed','cancelled')),
      base_revision INTEGER NOT NULL,
      input_json TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      owner TEXT,
      lease_expires_at INTEGER,
      result_json TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_brand_description_active
      ON project_brand_description_runs(project_id) WHERE status IN ('queued','running');
  `);
}

function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw err;
  }
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  return Boolean(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
      .get(tableName),
  );
}

function assertProjectExists(db: DatabaseSync, projectId: string): void {
  if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId)) {
    throw new Error('404 Proje bulunamadı');
  }
}

function assertNoActiveFullStrategy(db: DatabaseSync, projectId: string): void {
  if (!tableExists(db, 'project_brand_strategies')) return;
  const row = db
    .prepare('SELECT generation_status FROM project_brand_strategies WHERE project_id = ?')
    .get(projectId) as { generation_status?: string } | undefined;
  if (row?.generation_status === 'generating') {
    throw new Error('409 Tam strateji üretimi devam ederken marka açıklaması güncellenemez');
  }
}

function parseSources(raw: unknown): SiteSource[] {
  if (!Array.isArray(raw)) {
    throw new Error('500 Kayıtlı kaynak listesi geçersiz');
  }
  return raw.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('500 Kayıtlı kaynak öğesi geçersiz');
    }
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.url !== 'string' ||
      typeof rec.title !== 'string' ||
      typeof rec.fetchedAt !== 'string'
    ) {
      throw new Error('500 Kayıtlı kaynak alanları geçersiz');
    }
    return {
      url: rec.url,
      title: rec.title,
      fetchedAt: rec.fetchedAt,
    };
  });
}

function parseWarnings(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.some((w) => typeof w !== 'string')) {
    throw new Error('500 Kayıtlı uyarı listesi geçersiz');
  }
  return raw as string[];
}

function mapRunRow(row: RawRunRow): BrandDescriptionRun {
  return {
    id: row.id,
    projectId: row.project_id,
    mode: row.mode,
    status: row.status,
    baseRevision: row.base_revision,
    inputJson: row.input_json,
    inputHash: row.input_hash,
    owner: row.owner ?? null,
    leaseExpiresAt: row.lease_expires_at ?? null,
    resultJson: row.result_json ?? null,
    error: row.error ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function descriptionTextHash(description: string): string {
  return createHash('sha256')
    .update(validateDescription(description))
    .digest('hex');
}

export function descriptionContextHash(
  brandName: string,
  description: string,
  channels: string[],
  competitors: string[],
): string {
  return createHash('sha256')
    .update(JSON.stringify([brandName.trim(), description.trim(), channels, competitors]))
    .digest('hex');
}

export function sanitizeContextSnapshot(
  context: BrandDescriptionContext,
): BrandDescriptionContext {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const strArr = (v: unknown) =>
    Array.isArray(v)
      ? v.filter((item): item is string => typeof item === 'string').map((s) => s.trim()).filter(Boolean)
      : [];

  return {
    brandName: str(context?.brandName),
    profile: {
      source: 'project_profile',
      website: str(context?.profile?.website),
      industry: str(context?.profile?.industry),
      description: str(context?.profile?.description),
      audience: str(context?.profile?.audience),
      tone: str(context?.profile?.tone),
      defaultCta: str(context?.profile?.defaultCta),
    },
    concept: {
      source: 'brand_concept',
      summary: str(context?.concept?.summary),
      personality: str(context?.concept?.personality),
    },
    userDirection: str(context?.userDirection),
    userDirectionSource: context?.userDirectionSource || 'none',
    socialChannels: strArr(context?.socialChannels),
    competitors: strArr(context?.competitors),
  };
}

export function contextSnapshotHash(snapshot: BrandDescriptionContext): string {
  return createHash('sha256')
    .update(JSON.stringify(sanitizeContextSnapshot(snapshot)))
    .digest('hex');
}

export function readDescription(
  db: DatabaseSync,
  projectId: string,
): SavedBrandDescription | null {
  if (!tableExists(db, 'project_brand_descriptions')) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT project_id, description, revision, source, provenance_json, generated_text_hash,
              sources_json, warnings_json, strategy_context_hash, pending_context_hash,
              pending_run_id, created_at, updated_at
       FROM project_brand_descriptions
       WHERE project_id = ?`,
    )
    .get(projectId) as RawDescriptionRow | undefined;

  if (!row) return null;

  let parsedProvenanceRaw: unknown;
  let parsedSourcesRaw: unknown;
  let parsedWarningsRaw: unknown;
  try {
    parsedProvenanceRaw = JSON.parse(row.provenance_json || 'null');
    parsedSourcesRaw = JSON.parse(row.sources_json || '[]');
    parsedWarningsRaw = JSON.parse(row.warnings_json || '[]');
  } catch {
    throw new Error('500 Kayıtlı marka açıklaması JSON verisi bozuk');
  }

  let provenance: BrandDocumentProvenance | null = null;
  if (parsedProvenanceRaw !== null) {
    provenance = normalizeProvenance(parsedProvenanceRaw);
    if (!provenance) {
      throw new Error('500 Kayıtlı marka açıklaması üretim kaynağı geçersiz');
    }
  }

  const sources = parseSources(parsedSourcesRaw);
  const warnings = parseWarnings(parsedWarningsRaw);
  const source =
    row.source === 'ai_generated' || row.source === 'ai_edited' ? row.source : 'manual';

  return {
    projectId: row.project_id,
    description: row.description,
    revision: row.revision,
    source,
    provenance,
    generatedTextHash: row.generated_text_hash,
    sources,
    warnings,
    strategyContextHash: row.strategy_context_hash,
    pendingContextHash: row.pending_context_hash,
    pendingRunId: row.pending_run_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getDescriptionRun(
  db: DatabaseSync,
  projectId: string,
  runId: string,
): BrandDescriptionRun | null {
  if (!tableExists(db, 'project_brand_description_runs')) return null;
  const row = db
    .prepare('SELECT * FROM project_brand_description_runs WHERE id = ? AND project_id = ?')
    .get(runId, projectId) as RawRunRow | undefined;
  return row ? mapRunRow(row) : null;
}

export function getActiveDescriptionRun(
  db: DatabaseSync,
  projectId: string,
): BrandDescriptionRun | null {
  if (!tableExists(db, 'project_brand_description_runs')) return null;
  const row = db
    .prepare(
      "SELECT * FROM project_brand_description_runs WHERE project_id = ? AND status IN ('queued','running') LIMIT 1",
    )
    .get(projectId) as RawRunRow | undefined;
  return row ? mapRunRow(row) : null;
}

export function getLatestTerminalDescriptionRun(
  db: DatabaseSync,
  projectId: string,
): BrandDescriptionRun | null {
  if (!tableExists(db, 'project_brand_description_runs')) return null;
  const row = db
    .prepare(
      "SELECT * FROM project_brand_description_runs WHERE project_id = ? AND status IN ('completed','failed','cancelled') ORDER BY updated_at DESC, rowid DESC LIMIT 1",
    )
    .get(projectId) as RawRunRow | undefined;
  return row ? mapRunRow(row) : null;
}

export function parseRunArtifact(run: BrandDescriptionRun): BrandDescriptionRunArtifact | null {
  if (!run.resultJson) return null;
  const parsed = JSON.parse(run.resultJson) as Record<string, unknown>;
  const description = validateDescription(parsed.description);
  const provenance = normalizeProvenance(parsed.provenance);
  if (!provenance) {
    throw new Error('500 Üretim kaydı provenance verisi geçersiz');
  }
  const sources = parseSources(parsed.sources ?? []);
  const warnings = parseWarnings(parsed.warnings ?? []);
  const generatedTextHash =
    typeof parsed.generatedTextHash === 'string' && parsed.generatedTextHash
      ? parsed.generatedTextHash
      : descriptionTextHash(description);
  return {
    description,
    provenance,
    sources,
    warnings,
    generatedTextHash,
  };
}

function mirrorCompatStrategy(
  db: DatabaseSync,
  projectId: string,
  description: string,
  metadata: BrandDescriptionMetadata,
  now: string,
): void {
  if (!tableExists(db, 'project_brand_strategies')) return;
  db.prepare(
    `INSERT INTO project_brand_strategies(
       project_id, brand_name, brand_description, social_channels_json, competitors_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET
       brand_name = excluded.brand_name,
       brand_description = excluded.brand_description,
       social_channels_json = excluded.social_channels_json,
       competitors_json = excluded.competitors_json,
       updated_at = excluded.updated_at`,
  ).run(
    projectId,
    metadata.brandName,
    description,
    JSON.stringify(metadata.socialChannels),
    JSON.stringify(metadata.competitors),
    now,
    now,
  );
}

function validateMetadata(metadata: BrandDescriptionMetadata): BrandDescriptionMetadata {
  const brandName = typeof metadata?.brandName === 'string' ? metadata.brandName.trim() : '';
  if (!brandName) {
    throw new Error('400 Marka adı zorunludur');
  }
  if (!Array.isArray(metadata.socialChannels) || metadata.socialChannels.some((c) => typeof c !== 'string')) {
    throw new Error('400 Sosyal medya kanalları geçersiz');
  }
  if (!Array.isArray(metadata.competitors) || metadata.competitors.some((c) => typeof c !== 'string')) {
    throw new Error('400 Rakip listesi geçersiz');
  }
  return {
    brandName,
    socialChannels: metadata.socialChannels.map((c) => c.trim()).filter(Boolean),
    competitors: metadata.competitors.map((c) => c.trim()).filter(Boolean),
  };
}

export function saveDescription(
  db: DatabaseSync,
  projectId: string,
  input: SaveBrandDescriptionInput,
  metadata: BrandDescriptionMetadata,
): SavedBrandDescription {
  migrateBrandDescriptions(db);
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) {
    throw new Error('400 Geçersiz revision');
  }
  if (
    input.generationRunId !== undefined &&
    input.generationRunId !== null &&
    typeof input.generationRunId !== 'string'
  ) {
    throw new Error('400 Geçersiz üretim kaydı kimliği');
  }

  const description = validateDescription(input.description);
  const cleanMeta = validateMetadata(metadata);
  const runId = typeof input.generationRunId === 'string' ? input.generationRunId.trim() : '';
  const now = new Date().toISOString();

  return runInTransaction(db, () => {
    assertProjectExists(db, projectId);
    assertNoActiveFullStrategy(db, projectId);

    const existing = readDescription(db, projectId);
    const currentRevision = existing ? existing.revision : 0;
    if (currentRevision !== input.expectedRevision) {
      throw new Error('409 Bilgiler değişti; güncel kaydı yeniden yükleyin');
    }

    let source: SavedBrandDescription['source'] = 'manual';
    let provenance: BrandDocumentProvenance | null = null;
    let generatedTextHash = '';
    let sources: SiteSource[] = [];
    let warnings: string[] = [];

    if (runId) {
      const run = getDescriptionRun(db, projectId, runId);
      if (!run) {
        throw new Error('404 Üretim kaydı bulunamadı');
      }
      if (run.status !== 'completed') {
        throw new Error('409 Seçilen üretim kaydı tamamlanmamış');
      }
      if (run.baseRevision !== input.expectedRevision) {
        throw new Error('409 Üretim kaydı güncel revizyona ait değil');
      }
      const artifact = parseRunArtifact(run);
      if (!artifact) {
        throw new Error('500 Üretim sonucu bulunamadı');
      }
      provenance = artifact.provenance;
      generatedTextHash = artifact.generatedTextHash;
      sources = artifact.sources;
      warnings = artifact.warnings;
      source =
        descriptionTextHash(description) === generatedTextHash ? 'ai_generated' : 'ai_edited';
    } else if (description.length > 0 && existing?.provenance && existing.generatedTextHash) {
      provenance = existing.provenance;
      generatedTextHash = existing.generatedTextHash;
      sources = existing.sources;
      warnings = existing.warnings;
      source =
        descriptionTextHash(description) === existing.generatedTextHash
          ? 'ai_generated'
          : 'ai_edited';
    }

    if (input.expectedRevision === 0) {
      const insertRes = db
        .prepare(
          `INSERT INTO project_brand_descriptions(
             project_id, description, revision, source, provenance_json, generated_text_hash,
             sources_json, warnings_json, strategy_context_hash, pending_context_hash, pending_run_id,
             created_at, updated_at
           ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, '', '', '', ?, ?)
           ON CONFLICT(project_id) DO NOTHING`,
        )
        .run(
          projectId,
          description,
          source,
          JSON.stringify(provenance),
          generatedTextHash,
          JSON.stringify(sources),
          JSON.stringify(warnings),
          now,
          now,
        );
      if (Number(insertRes.changes) !== 1) {
        throw new Error('409 Bilgiler değişti; güncel kaydı yeniden yükleyin');
      }
    } else {
      const updateRes = db
        .prepare(
          `UPDATE project_brand_descriptions SET
             description = ?,
             revision = revision + 1,
             source = ?,
             provenance_json = ?,
             generated_text_hash = ?,
             sources_json = ?,
             warnings_json = ?,
             updated_at = ?
           WHERE project_id = ? AND revision = ?`,
        )
        .run(
          description,
          source,
          JSON.stringify(provenance),
          generatedTextHash,
          JSON.stringify(sources),
          JSON.stringify(warnings),
          now,
          projectId,
          input.expectedRevision,
        );
      if (Number(updateRes.changes) !== 1) {
        throw new Error('409 Bilgiler değişti; güncel kaydı yeniden yükleyin');
      }
    }

    // Cancel any active generation run because user saved a newer manual revision
    db.prepare(
      `UPDATE project_brand_description_runs
       SET status = 'cancelled',
           owner = NULL,
           lease_expires_at = NULL,
           error = 'Kullanıcı tarafından kaydedilen metin nedeniyle iptal edildi',
           updated_at = ?
       WHERE project_id = ? AND status IN ('queued','running')`,
    ).run(now, projectId);

    mirrorCompatStrategy(db, projectId, description, cleanMeta, now);

    return readDescription(db, projectId)!;
  });
}

function hasLegacyTextInDb(db: DatabaseSync, projectId: string): boolean {
  if (tableExists(db, 'project_brand_briefs')) {
    const briefRow = db
      .prepare('SELECT state_json FROM project_brand_briefs WHERE project_id = ?')
      .get(projectId) as { state_json: string } | undefined;
    if (briefRow) {
      const parsed = JSON.parse(briefRow.state_json);
      if (extractLegacyDescriptionText(parsed) !== null) return true;
    }
  }
  if (tableExists(db, 'project_brand_strategies')) {
    const stratRow = db
      .prepare('SELECT brand_description FROM project_brand_strategies WHERE project_id = ?')
      .get(projectId) as { brand_description?: string } | undefined;
    if (stratRow?.brand_description && stratRow.brand_description.trim().length > 0) {
      return true;
    }
  }
  return false;
}

export function enqueueDescription(
  db: DatabaseSync,
  projectId: string,
  options: EnqueueBrandDescriptionOptions,
  contextSnapshot: BrandDescriptionContext,
  now = Date.now(),
): EnqueueBrandDescriptionResult {
  migrateBrandDescriptions(db);
  if (options.mode !== 'ensure' && options.mode !== 'refresh') {
    throw new Error('400 Geçersiz üretim modu');
  }
  if (!Number.isSafeInteger(options.expectedRevision) || options.expectedRevision < 0) {
    throw new Error('400 Geçersiz revision');
  }

  const sanitized = sanitizeContextSnapshot(contextSnapshot);
  const inputJson = JSON.stringify(sanitized);
  const inputHash = contextSnapshotHash(sanitized);
  const nowIso = new Date(now).toISOString();

  return runInTransaction(db, () => {
    assertProjectExists(db, projectId);
    assertNoActiveFullStrategy(db, projectId);
    expireStaleDescriptionRuns(db, now);

    const existing = readDescription(db, projectId);
    const currentRevision = existing ? existing.revision : 0;

    const active = getActiveDescriptionRun(db, projectId);
    if (active) {
      if (
        active.mode === options.mode &&
        active.baseRevision === options.expectedRevision &&
        active.inputHash === inputHash
      ) {
        return { run: active, created: false, reason: 'active' };
      }
      throw new Error('409 Aktif marka açıklaması üretimi zaten sürüyor');
    }

    if (options.mode === 'ensure') {
      if (
        existing !== null ||
        sanitized.userDirection.trim().length > 0 ||
        hasLegacyTextInDb(db, projectId)
      ) {
        return { run: null, created: false, reason: 'already_exists' };
      }
      if (options.expectedRevision !== 0) {
        throw new Error('409 Bilgiler değişti; güncel kaydı yeniden yükleyin');
      }

      if (options.retry) {
        const latestTerminal = getLatestTerminalDescriptionRun(db, projectId);
        if (
          !latestTerminal ||
          latestTerminal.status !== 'failed' ||
          latestTerminal.mode !== 'ensure'
        ) {
          throw new Error('409 Yeniden denenecek başarısız işlem bulunamadı');
        }
      } else {
        const latestEnsureForHash = db
          .prepare(
            `SELECT * FROM project_brand_description_runs
             WHERE project_id = ? AND mode = 'ensure' AND input_hash = ?
             ORDER BY created_at DESC, rowid DESC LIMIT 1`,
          )
          .get(projectId, inputHash) as RawRunRow | undefined;

        if (latestEnsureForHash?.status === 'failed') {
          return {
            run: mapRunRow(latestEnsureForHash),
            created: false,
            reason: 'failed_dedupe',
          };
        }
      }
    } else {
      if (options.expectedRevision !== currentRevision) {
        throw new Error('409 Bilgiler değişti; güncel kaydı yeniden yükleyin');
      }
      if (options.retry) {
        const latestTerminal = getLatestTerminalDescriptionRun(db, projectId);
        if (!latestTerminal || latestTerminal.status !== 'failed') {
          throw new Error('409 Yeniden denenecek başarısız işlem bulunamadı');
        }
      }
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO project_brand_description_runs(
         id, project_id, mode, status, base_revision, input_json, input_hash,
         owner, lease_expires_at, result_json, error, created_at, updated_at
       ) VALUES (?, ?, ?, 'queued', ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?)`,
    ).run(
      id,
      projectId,
      options.mode,
      options.expectedRevision,
      inputJson,
      inputHash,
      nowIso,
      nowIso,
    );

    const run = getDescriptionRun(db, projectId, id)!;
    return { run, created: true, reason: 'enqueued' };
  });
}

export function expireStaleDescriptionRuns(db: DatabaseSync, now = Date.now()): number {
  if (!tableExists(db, 'project_brand_description_runs')) return 0;
  const nowIso = new Date(now).toISOString();
  const res = db
    .prepare(
      `UPDATE project_brand_description_runs
       SET status = 'failed',
           owner = NULL,
           lease_expires_at = NULL,
           error = 'İşlem kesildi; yeniden deneyin',
           updated_at = ?
       WHERE status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`,
    )
    .run(nowIso, now);
  return Number(res.changes);
}

export function claimDescription(
  db: DatabaseSync,
  owner: string,
  now = Date.now(),
): BrandDescriptionRun | null {
  migrateBrandDescriptions(db);
  if (!owner || typeof owner !== 'string') {
    throw new Error('400 Geçersiz worker sahibi');
  }
  const nowIso = new Date(now).toISOString();

  return runInTransaction(db, () => {
    expireStaleDescriptionRuns(db, now);

    const row = db
      .prepare(
        `SELECT * FROM project_brand_description_runs
         WHERE status = 'queued'
         ORDER BY created_at ASC, rowid ASC
         LIMIT 1`,
      )
      .get() as RawRunRow | undefined;

    if (!row) return null;

    const upd = db
      .prepare(
        `UPDATE project_brand_description_runs
         SET status = 'running',
             owner = ?,
             lease_expires_at = ?,
             updated_at = ?
         WHERE id = ? AND status = 'queued'`,
      )
      .run(owner, now + DESCRIPTION_LEASE_MS, nowIso, row.id);

    if (Number(upd.changes) !== 1) return null;
    return getDescriptionRun(db, row.project_id, row.id);
  });
}

export function heartbeatDescription(
  db: DatabaseSync,
  runId: string,
  owner: string,
  now = Date.now(),
): boolean {
  if (!tableExists(db, 'project_brand_description_runs')) return false;
  const nowIso = new Date(now).toISOString();
  const res = db
    .prepare(
      `UPDATE project_brand_description_runs
       SET lease_expires_at = ?,
           updated_at = ?
       WHERE id = ? AND status = 'running' AND owner = ? AND lease_expires_at > ?`,
    )
    .run(now + DESCRIPTION_LEASE_MS, nowIso, runId, owner, now);
  return Number(res.changes) === 1;
}

export function finishDescription(
  db: DatabaseSync,
  runId: string,
  owner: string,
  result: BrandDescriptionGenerationResult,
  now = Date.now(),
): FinishBrandDescriptionResult {
  migrateBrandDescriptions(db);
  const nowIso = new Date(now).toISOString();

  return runInTransaction(db, () => {
    const row = db
      .prepare('SELECT * FROM project_brand_description_runs WHERE id = ?')
      .get(runId) as RawRunRow | undefined;

    if (!row) {
      return { ok: false, applied: false, status: 'missing' };
    }
    if (
      row.status !== 'running' ||
      row.owner !== owner ||
      row.lease_expires_at === null ||
      row.lease_expires_at <= now
    ) {
      return { ok: false, applied: false, status: row.status };
    }

    const description = validateDescription(result.description);
    if (!description) {
      throw new Error('AI marka açıklaması boş olamaz');
    }
    const provenance = normalizeProvenance(result.provenance);
    if (!provenance) {
      throw new Error('Geçersiz AI üretim kaynağı');
    }
    const sources = parseSources(result.sources ?? []);
    const warnings = parseWarnings(result.warnings ?? []);
    const generatedTextHash = descriptionTextHash(description);

    const artifact: BrandDescriptionRunArtifact = {
      description,
      provenance,
      sources,
      warnings,
      generatedTextHash,
    };
    const artifactJson = JSON.stringify(artifact);

    const existing = readDescription(db, row.project_id);

    if (row.mode === 'ensure') {
      if (existing !== null) {
        db.prepare(
          `UPDATE project_brand_description_runs
           SET status = 'cancelled',
               owner = NULL,
               lease_expires_at = NULL,
               error = 'Kullanıcı tarafından kaydedilen metin nedeniyle iptal edildi',
               updated_at = ?
           WHERE id = ? AND status = 'running' AND owner = ?`,
        ).run(nowIso, runId, owner);
        return { ok: false, applied: false, status: 'cancelled' };
      }

      const insertRes = db
        .prepare(
          `INSERT INTO project_brand_descriptions(
             project_id, description, revision, source, provenance_json, generated_text_hash,
             sources_json, warnings_json, strategy_context_hash, pending_context_hash, pending_run_id,
             created_at, updated_at
           ) VALUES (?, ?, 1, 'ai_generated', ?, ?, ?, ?, '', '', '', ?, ?)
           ON CONFLICT(project_id) DO NOTHING`,
        )
        .run(
          row.project_id,
          description,
          JSON.stringify(provenance),
          generatedTextHash,
          JSON.stringify(sources),
          JSON.stringify(warnings),
          nowIso,
          nowIso,
        );

      if (Number(insertRes.changes) !== 1) {
        db.prepare(
          `UPDATE project_brand_description_runs
           SET status = 'cancelled',
               owner = NULL,
               lease_expires_at = NULL,
               error = 'Kullanıcı tarafından kaydedilen metin nedeniyle iptal edildi',
               updated_at = ?
           WHERE id = ? AND status = 'running' AND owner = ?`,
        ).run(nowIso, runId, owner);
        return { ok: false, applied: false, status: 'cancelled' };
      }

      const snapshot = JSON.parse(row.input_json) as Partial<BrandDescriptionContext>;
      const snapshotChannels = Array.isArray(snapshot.socialChannels)
        ? snapshot.socialChannels.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        : [];
      const snapshotCompetitors = Array.isArray(snapshot.competitors)
        ? snapshot.competitors.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        : [];

      const existingStrategy = tableExists(db, 'project_brand_strategies')
        ? (db
            .prepare(
              'SELECT brand_name, social_channels_json, competitors_json FROM project_brand_strategies WHERE project_id = ?',
            )
            .get(row.project_id) as
            | {
                brand_name?: string;
                social_channels_json?: string;
                competitors_json?: string;
              }
            | undefined)
        : undefined;

      let resolvedBrandName =
        (typeof snapshot.brandName === 'string' && snapshot.brandName.trim()) || 'Marka';
      let resolvedChannels =
        snapshotChannels.length > 0 ? snapshotChannels : [...DEFAULT_SOCIAL_CHANNELS];
      let resolvedCompetitors = snapshotCompetitors;

      if (existingStrategy) {
        if (typeof existingStrategy.brand_name === 'string' && existingStrategy.brand_name.trim()) {
          resolvedBrandName = existingStrategy.brand_name.trim();
        }
        if (typeof existingStrategy.social_channels_json === 'string') {
          try {
            const parsed = JSON.parse(existingStrategy.social_channels_json);
            if (Array.isArray(parsed)) {
              resolvedChannels = parsed.filter((c): c is string => typeof c === 'string');
            }
          } catch {}
        }
        if (typeof existingStrategy.competitors_json === 'string') {
          try {
            const parsed = JSON.parse(existingStrategy.competitors_json);
            if (Array.isArray(parsed)) {
              resolvedCompetitors = parsed.filter((c): c is string => typeof c === 'string');
            }
          } catch {}
        }
      }

      mirrorCompatStrategy(
        db,
        row.project_id,
        description,
        {
          brandName: resolvedBrandName,
          socialChannels: resolvedChannels,
          competitors: resolvedCompetitors,
        },
        nowIso,
      );

      db.prepare(
        `UPDATE project_brand_description_runs
         SET status = 'completed',
             owner = NULL,
             lease_expires_at = NULL,
             result_json = ?,
             error = NULL,
             updated_at = ?
         WHERE id = ? AND status = 'running' AND owner = ?`,
      ).run(artifactJson, nowIso, runId, owner);

      return { ok: true, applied: true, status: 'completed', revision: 1 };
    }

    // refresh mode: never overwrite current description; store artifact only if base_revision matches
    const currentRevision = existing ? existing.revision : 0;
    if (currentRevision !== row.base_revision) {
      db.prepare(
        `UPDATE project_brand_description_runs
         SET status = 'cancelled',
             owner = NULL,
             lease_expires_at = NULL,
             error = 'Kullanıcı tarafından kaydedilen metin nedeniyle iptal edildi',
             updated_at = ?
         WHERE id = ? AND status = 'running' AND owner = ?`,
      ).run(nowIso, runId, owner);
      return { ok: false, applied: false, status: 'cancelled' };
    }

    db.prepare(
      `UPDATE project_brand_description_runs
       SET status = 'completed',
           owner = NULL,
           lease_expires_at = NULL,
           result_json = ?,
           error = NULL,
           updated_at = ?
       WHERE id = ? AND status = 'running' AND owner = ?`,
    ).run(artifactJson, nowIso, runId, owner);

    return { ok: true, applied: false, status: 'completed', revision: currentRevision };
  });
}

export function failDescription(
  db: DatabaseSync,
  runId: string,
  owner: string,
  error: string,
  now = Date.now(),
): boolean {
  if (!tableExists(db, 'project_brand_description_runs')) return false;
  const nowIso = new Date(now).toISOString();
  const message = (typeof error === 'string' && error.trim()) || 'Marka açıklaması üretilemedi';

  return runInTransaction(db, () => {
    const res = db
      .prepare(
        `UPDATE project_brand_description_runs
         SET status = 'failed',
             owner = NULL,
             lease_expires_at = NULL,
             error = ?,
             updated_at = ?
         WHERE id = ? AND status = 'running' AND owner = ? AND lease_expires_at > ?`,
      )
      .run(message, nowIso, runId, owner, now);
    return Number(res.changes) === 1;
  });
}

export class BrandDescriptionStore {
  constructor(public readonly db: DatabaseSync) {
    migrateBrandDescriptions(db);
  }

  read(projectId: string): SavedBrandDescription | null {
    return readDescription(this.db, projectId);
  }

  save(
    projectId: string,
    input: SaveBrandDescriptionInput,
    metadata: BrandDescriptionMetadata,
  ): SavedBrandDescription {
    return saveDescription(this.db, projectId, input, metadata);
  }

  enqueue(
    projectId: string,
    options: EnqueueBrandDescriptionOptions,
    contextSnapshot: BrandDescriptionContext,
    now = Date.now(),
  ): EnqueueBrandDescriptionResult {
    return enqueueDescription(this.db, projectId, options, contextSnapshot, now);
  }

  expireStale(now = Date.now()): number {
    return expireStaleDescriptionRuns(this.db, now);
  }

  claim(owner: string, now = Date.now()): BrandDescriptionRun | null {
    return claimDescription(this.db, owner, now);
  }

  heartbeat(runId: string, owner: string, now = Date.now()): boolean {
    return heartbeatDescription(this.db, runId, owner, now);
  }

  finish(
    runId: string,
    owner: string,
    result: BrandDescriptionGenerationResult,
    now = Date.now(),
  ): FinishBrandDescriptionResult {
    return finishDescription(this.db, runId, owner, result, now);
  }

  fail(runId: string, owner: string, error: string, now = Date.now()): boolean {
    return failDescription(this.db, runId, owner, error, now);
  }

  getRun(projectId: string, runId: string): BrandDescriptionRun | null {
    return getDescriptionRun(this.db, projectId, runId);
  }

  getActiveRun(projectId: string): BrandDescriptionRun | null {
    return getActiveDescriptionRun(this.db, projectId);
  }

  getLatestTerminalRun(projectId: string): BrandDescriptionRun | null {
    return getLatestTerminalDescriptionRun(this.db, projectId);
  }
}
