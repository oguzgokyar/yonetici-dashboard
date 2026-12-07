import 'server-only';
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ColumnType } from '@/lib/strategy-constants';
import type { FullStrategyResult } from '@/lib/server/strategy-generator';

const COLUMN_DEFAULT_SLUGS: Record<ColumnType, string> = {
  vertical_video: 'marketing-tiktok-strategist',
  carousel: 'marketing-carousel-growth-engine',
  single_post: 'marketing-content-creator',
  engagement: 'marketing-twitter-engager',
};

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

function hasBriefTable(db: DatabaseSync): boolean {
  return Boolean(
    db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_brand_briefs'").get(),
  );
}

function hasDescriptionTable(db: DatabaseSync): boolean {
  return Boolean(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='project_brand_descriptions'")
      .get(),
  );
}

export function bindHermesRunId(
  db: DatabaseSync,
  projectId: string,
  pendingToken: string,
  hermesRunId: string,
): boolean {
  if (!pendingToken || !hermesRunId) return false;
  return runInTransaction(db, () => {
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `UPDATE project_brand_strategies
         SET current_run_id = ?, updated_at = ?
         WHERE project_id = ? AND generation_status = 'generating' AND current_run_id = ?`,
      )
      .run(hermesRunId, now, projectId, pendingToken);
    if (Number(res.changes) !== 1) return false;

    const hasDescRow =
      hasDescriptionTable(db) &&
      Boolean(
        db
          .prepare('SELECT project_id FROM project_brand_descriptions WHERE project_id = ?')
          .get(projectId),
      );

    if (hasDescRow) {
      db.prepare(
        `UPDATE project_brand_descriptions
         SET pending_run_id = ?, updated_at = ?
         WHERE project_id = ? AND pending_run_id = ?`,
      ).run(hermesRunId, now, projectId, pendingToken);
    } else if (hasBriefTable(db)) {
      db.prepare(
        `UPDATE project_brand_briefs
         SET pending_run_id = ?, updated_at = ?
         WHERE project_id = ? AND pending_run_id = ?`,
      ).run(hermesRunId, now, projectId, pendingToken);
    }
    return true;
  });
}

export function markStrategyGenerationFailed(
  db: DatabaseSync,
  projectId: string,
  expectedRunId: string,
): boolean {
  if (!expectedRunId) return false;
  return runInTransaction(db, () => {
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `UPDATE project_brand_strategies
         SET generation_status = 'failed', updated_at = ?
         WHERE project_id = ? AND generation_status = 'generating' AND current_run_id = ?`,
      )
      .run(now, projectId, expectedRunId);
    if (Number(res.changes) !== 1) return false;

    const hasDescRow =
      hasDescriptionTable(db) &&
      Boolean(
        db
          .prepare('SELECT project_id FROM project_brand_descriptions WHERE project_id = ?')
          .get(projectId),
      );

    if (hasDescRow) {
      db.prepare(
        `UPDATE project_brand_descriptions
         SET pending_context_hash = '', pending_run_id = '', updated_at = ?
         WHERE project_id = ? AND pending_run_id = ?`,
      ).run(now, projectId, expectedRunId);
    } else if (hasBriefTable(db)) {
      db.prepare(
        `UPDATE project_brand_briefs
         SET pending_context_hash = '', pending_run_id = '', updated_at = ?
         WHERE project_id = ? AND pending_run_id = ?`,
      ).run(now, projectId, expectedRunId);
    }
    return true;
  });
}

export function finalizeStrategyResult(
  db: DatabaseSync,
  projectId: string,
  expectedRunId: string,
  result: FullStrategyResult,
): boolean {
  if (!expectedRunId) return false;

  return runInTransaction(db, () => {
    const strategyRow = db
      .prepare('SELECT generation_status, current_run_id FROM project_brand_strategies WHERE project_id = ?')
      .get(projectId) as { generation_status: string; current_run_id: string } | undefined;

    if (
      !strategyRow ||
      strategyRow.generation_status !== 'generating' ||
      strategyRow.current_run_id !== expectedRunId
    ) {
      return false;
    }

    const descRow = hasDescriptionTable(db)
      ? (db
          .prepare('SELECT pending_run_id, pending_context_hash FROM project_brand_descriptions WHERE project_id = ?')
          .get(projectId) as { pending_run_id: string; pending_context_hash: string } | undefined)
      : undefined;

    if (descRow && descRow.pending_run_id !== expectedRunId) {
      return false;
    }

    const briefRow =
      !descRow && hasBriefTable(db)
        ? (db
            .prepare('SELECT pending_run_id, pending_context_hash FROM project_brand_briefs WHERE project_id = ?')
            .get(projectId) as { pending_run_id: string; pending_context_hash: string } | undefined)
        : undefined;

    if (briefRow && briefRow.pending_run_id !== expectedRunId) {
      return false;
    }

    const now = new Date().toISOString();
    const updateStrat = db
      .prepare(
        `UPDATE project_brand_strategies SET
           brand_identity_json = ?,
           competitor_analysis_json = ?,
           audience_voc_json = ?,
           growth_strategy_json = ?,
           generation_status = 'completed',
           current_run_id = ?,
           engine_type = ?,
           skills_used_json = ?,
           updated_at = ?
         WHERE project_id = ? AND generation_status = 'generating' AND current_run_id = ?`,
      )
      .run(
        JSON.stringify(result.overview?.brandIdentity ?? {}),
        JSON.stringify(result.overview?.competitorAnalysis ?? {}),
        JSON.stringify(result.overview?.audienceVoc ?? {}),
        JSON.stringify(result.overview?.growthStrategy ?? {}),
        result.runId || expectedRunId,
        result.engineType || '',
        JSON.stringify(result.skillsUsed || []),
        now,
        projectId,
        expectedRunId,
      );

    if (Number(updateStrat.changes) !== 1) {
      return false;
    }

    if (descRow) {
      const updateDesc = db
        .prepare(
          `UPDATE project_brand_descriptions
           SET strategy_context_hash = pending_context_hash,
               pending_context_hash = '',
               pending_run_id = '',
               updated_at = ?
           WHERE project_id = ? AND pending_run_id = ?`,
        )
        .run(now, projectId, expectedRunId);
      if (Number(updateDesc.changes) !== 1) {
        return false;
      }
    } else if (briefRow) {
      const updateBrief = db
        .prepare(
          `UPDATE project_brand_briefs
           SET strategy_context_hash = pending_context_hash,
               pending_context_hash = '',
               pending_run_id = '',
               updated_at = ?
           WHERE project_id = ? AND pending_run_id = ?`,
        )
        .run(now, projectId, expectedRunId);
      if (Number(updateBrief.changes) !== 1) {
        return false;
      }
    } else {
      const proj = db.prepare('SELECT brand_json FROM projects WHERE id = ?').get(projectId) as
        | { brand_json?: string }
        | undefined;
      if (proj?.brand_json) {
        try {
          const brandObj = JSON.parse(proj.brand_json || '{}') as Record<string, unknown>;
          if (result.overview?.brandIdentity?.valueProposition) {
            brandObj.valueProposition = result.overview.brandIdentity.valueProposition;
          }
          db.prepare('UPDATE projects SET brand_json = ? WHERE id = ?').run(
            JSON.stringify(brandObj),
            projectId,
          );
        } catch {}
      }
    }

    const insertIdeaStmt = db.prepare(`
      INSERT INTO project_strategy_ideas (
        id, project_id, column_type, title, hook, description, structure_json, target_channel, idea_type, skill_source, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'suggested', ?, ?)
    `);

    for (const [colType, items] of Object.entries(result.ideas || {})) {
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        insertIdeaStmt.run(
          randomUUID(),
          projectId,
          colType,
          item.title,
          item.hook || '',
          item.description || '',
          JSON.stringify(item.structure || []),
          item.targetChannel || '',
          item.ideaType || 'problem_solution',
          item.skillSource || COLUMN_DEFAULT_SLUGS[colType as ColumnType] || 'outlier-post-finder',
          now,
          now,
        );
      }
    }

    return true;
  });
}

export function resetStrategyAndClearPending(db: DatabaseSync, projectId: string): void {
  runInTransaction(db, () => {
    const now = new Date().toISOString();
    db.prepare('DELETE FROM project_strategy_ideas WHERE project_id = ?').run(projectId);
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

    if (hasBriefTable(db)) {
      db.prepare(
        `UPDATE project_brand_briefs
         SET strategy_context_hash = '',
             pending_context_hash = '',
             pending_run_id = '',
             updated_at = ?
         WHERE project_id = ?`,
      ).run(now, projectId);
    }

    if (hasDescriptionTable(db)) {
      db.prepare(
        `UPDATE project_brand_descriptions
         SET strategy_context_hash = '',
             pending_context_hash = '',
             pending_run_id = '',
             updated_at = ?
         WHERE project_id = ?`,
      ).run(now, projectId);
    }
  });
}
