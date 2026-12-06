import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  DOCUMENT_FIELDS,
  hasDocumentContent,
  normalizeProvenance,
  normalizeState,
  sourceKey,
  validateState,
  type BrandBriefState,
  type BrandDocument,
  type BrandDocumentProvenance,
  type BrandDocumentSource,
} from '@/lib/strategy-brand-brief';

export type SavedBrief = {
  state: BrandBriefState;
  revision: number;
  strategyContextHash: string;
  pendingContextHash: string;
  pendingRunId: string;
};

export type SavedDocumentReceipt = {
  receiptId: string;
  documentHash: string;
  provenance: BrandDocumentProvenance;
};

export function migrateBrandBriefs(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_brand_briefs (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL DEFAULT 0,
      state_json TEXT NOT NULL DEFAULT '{}',
      strategy_context_hash TEXT NOT NULL DEFAULT '',
      pending_context_hash TEXT NOT NULL DEFAULT '',
      pending_run_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_brand_document_receipts (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      document_hash TEXT NOT NULL,
      provenance_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_brand_doc_receipts_project_created
      ON project_brand_document_receipts(project_id, created_at DESC);
  `);
}

export function documentHash(doc: BrandDocument): string {
  return createHash('sha256')
    .update(JSON.stringify(DOCUMENT_FIELDS.map(([key]) => doc[key].trim())))
    .digest('hex');
}

export function strategyContextHash(
  brandName: string,
  state: BrandBriefState,
  channels: string[],
  competitors: string[],
): string {
  return createHash('sha256')
    .update(JSON.stringify([sourceKey(brandName, state), channels, competitors]))
    .digest('hex');
}

export function readBrief(db: DatabaseSync, projectId: string): SavedBrief | null {
  const hasTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_brand_briefs'")
    .get();
  if (!hasTable) return null;

  const row = db
    .prepare(
      'SELECT state_json, revision, strategy_context_hash, pending_context_hash, pending_run_id FROM project_brand_briefs WHERE project_id=?',
    )
    .get(projectId) as
    | {
        state_json: string;
        revision: number;
        strategy_context_hash: string;
        pending_context_hash: string;
        pending_run_id: string;
      }
    | undefined;
  if (!row) return null;
  return {
    state: normalizeState(JSON.parse(row.state_json)),
    revision: row.revision,
    strategyContextHash: row.strategy_context_hash,
    pendingContextHash: row.pending_context_hash,
    pendingRunId: row.pending_run_id,
  };
}

export function writeBrief(
  db: DatabaseSync,
  projectId: string,
  state: BrandBriefState,
  expectedRevision: number,
): SavedBrief {
  validateState(state);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new Error('400 Geçersiz revision');
  }
  if (!db.prepare('SELECT id FROM projects WHERE id=?').get(projectId)) {
    throw new Error('404 Proje bulunamadı');
  }
  const now = new Date().toISOString();
  const serialized = JSON.stringify(state);
  const result =
    expectedRevision === 0
      ? db
          .prepare(
            `INSERT INTO project_brand_briefs(project_id,revision,state_json,created_at,updated_at)
             VALUES (?,1,?,?,?) ON CONFLICT(project_id) DO NOTHING`,
          )
          .run(projectId, serialized, now, now)
      : db
          .prepare(
            `UPDATE project_brand_briefs SET state_json=?,revision=revision+1,updated_at=?
             WHERE project_id=? AND revision=?`,
          )
          .run(serialized, now, projectId, expectedRevision);
  if (Number(result.changes) !== 1) {
    throw new Error('409 Bilgiler değişti; güncel kaydı yeniden yükleyin');
  }
  return readBrief(db, projectId)!;
}

export function saveDocumentReceipt(
  db: DatabaseSync,
  projectId: string,
  doc: BrandDocument,
  provenance: BrandDocumentProvenance,
): SavedDocumentReceipt {
  if (!db.prepare('SELECT id FROM projects WHERE id=?').get(projectId)) {
    throw new Error('404 Proje bulunamadı');
  }
  const validProvenance = normalizeProvenance(provenance);
  if (!validProvenance) {
    throw new Error('400 Geçersiz belge üretim kaynağı');
  }
  const receiptId = randomUUID();
  const hash = documentHash(doc);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO project_brand_document_receipts(id, project_id, document_hash, provenance_json, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(receiptId, projectId, hash, JSON.stringify(validProvenance), now);

  db.prepare(
    `DELETE FROM project_brand_document_receipts
     WHERE project_id = ?
       AND id NOT IN (
         SELECT id FROM project_brand_document_receipts
         WHERE project_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT 20
       )`,
  ).run(projectId, projectId);

  return { receiptId, documentHash: hash, provenance: validProvenance };
}

export function readDocumentReceipt(
  db: DatabaseSync,
  projectId: string,
  receiptId: string,
): SavedDocumentReceipt | null {
  const row = db
    .prepare(
      'SELECT id, document_hash, provenance_json FROM project_brand_document_receipts WHERE id=? AND project_id=?',
    )
    .get(receiptId, projectId) as
    | { id: string; document_hash: string; provenance_json: string }
    | undefined;
  if (!row) return null;
  const provenance = normalizeProvenance(JSON.parse(row.provenance_json));
  if (!provenance) {
    throw new Error('500 Kayıtlı belge üretim kaynağı geçersiz');
  }
  return {
    receiptId: row.id,
    documentHash: row.document_hash,
    provenance,
  };
}

export function resolveServerStateWithProvenance(
  db: DatabaseSync,
  projectId: string,
  input: {
    brief: unknown;
    document: unknown;
    previous: SavedBrief | null;
    provenanceReceipt?: unknown;
  },
): BrandBriefState {
  if (
    input.provenanceReceipt !== undefined &&
    input.provenanceReceipt !== null &&
    typeof input.provenanceReceipt !== 'string'
  ) {
    throw new Error('400 Geçersiz belge üretim makbuzu');
  }

  const base = normalizeState({
    brief: input.brief,
    document: input.document,
    approvedDocument: input.previous?.state.approvedDocument ?? null,
    approvedSourceKey: input.previous?.state.approvedSourceKey ?? '',
  });

  if (!hasDocumentContent(base.document)) {
    return {
      ...base,
      provenance: null,
      documentSource: 'none',
      generatedDocumentHash: '',
    };
  }

  const receiptId = typeof input.provenanceReceipt === 'string' ? input.provenanceReceipt.trim() : '';
  const currentDocHash = documentHash(base.document);

  let provenance: BrandDocumentProvenance | null = null;
  let generatedDocumentHash = '';
  let documentSource: BrandDocumentSource = 'manual';

  if (receiptId) {
    const receipt = readDocumentReceipt(db, projectId, receiptId);
    if (!receipt) {
      throw new Error('400 Geçersiz belge üretim makbuzu');
    }
    provenance = receipt.provenance;
    generatedDocumentHash = receipt.documentHash;
    documentSource = currentDocHash === receipt.documentHash ? 'ai_generated' : 'ai_edited';
  } else if (input.previous?.state.provenance && input.previous.state.generatedDocumentHash) {
    provenance = input.previous.state.provenance;
    generatedDocumentHash = input.previous.state.generatedDocumentHash;
    documentSource =
      currentDocHash === input.previous.state.generatedDocumentHash ? 'ai_generated' : 'ai_edited';
  }

  return {
    ...base,
    provenance,
    documentSource,
    generatedDocumentHash,
  };
}

export function hasCompletedStrategyOutput(strategyRow: {
  generation_status?: string;
  brand_identity_json?: string;
  competitor_analysis_json?: string;
  audience_voc_json?: string;
  growth_strategy_json?: string;
} | undefined): boolean {
  if (!strategyRow) return false;
  if (strategyRow.generation_status === 'completed') return true;
  const nonEmptyJson = (val?: string) => Boolean(val && val.trim() && val.trim() !== '{}');
  return (
    nonEmptyJson(strategyRow.brand_identity_json) ||
    nonEmptyJson(strategyRow.competitor_analysis_json) ||
    nonEmptyJson(strategyRow.audience_voc_json) ||
    nonEmptyJson(strategyRow.growth_strategy_json)
  );
}

export function computeStrategyStale(
  strategyRow: {
    generation_status?: string;
    brand_identity_json?: string;
    competitor_analysis_json?: string;
    audience_voc_json?: string;
    growth_strategy_json?: string;
  } | undefined,
  savedBrief: SavedBrief | null,
  brandName: string,
  channels: string[],
  competitors: string[],
): boolean {
  if (!savedBrief) return false;
  if (!hasCompletedStrategyOutput(strategyRow)) return false;
  if (!savedBrief.strategyContextHash) return true;
  return savedBrief.strategyContextHash !== strategyContextHash(brandName, savedBrief.state, channels, competitors);
}
