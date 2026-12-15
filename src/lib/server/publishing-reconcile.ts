import "server-only";

import { getDatabase } from "@/lib/server/database";
import {
  fetchOpenPostAccounts,
  listOpenPostPublications,
  getOpenPostPublication,
  type OpenPostPublicationRecord,
} from "@/lib/server/openpost-client";
import { getProjectAccountIds, isPublisherUuid } from "@/lib/server/social-publisher";

export type ReconcileItem = {
  id: string;
  title: string;
  scheduledAt: string | null;
  platform: string;
  localPostId?: string;
  detail?: string;
};

export type ProjectReconcileResult = {
  projectId: string;
  accounts: {
    total: number;
    missing: Array<{ integrationId: string; name: string; identifier: string }>;
    inactive: Array<{ integrationId: string; name: string; identifier: string }>;
  };
  /** Scheduled in OpenPost for this brand, unknown to Marka Motoru. */
  orphans: ReconcileItem[];
  /** Scheduled in Marka Motoru, but not scheduled in OpenPost. */
  missing: ReconcileItem[];
  /** Failed in OpenPost for this brand. */
  failed: ReconcileItem[];
  /** Still scheduled in OpenPost more than OVERDUE_MINUTES after its time. */
  overdue: ReconcileItem[];
  checkedAt: string;
};

const OVERDUE_MINUTES = 15;

type LocalRow = {
  id: string;
  title: string;
  status: string;
  scheduled_at: string | null;
  integration_id: string | null;
  postiz_post_id: string | null;
};

function belongsToProject(pub: OpenPostPublicationRecord, accounts: Set<string>): boolean {
  const ids = (pub.renditions || []).map((r) => r.social_account_id || "").filter(Boolean);
  return ids.length > 0 && ids.some((id) => accounts.has(id));
}

function toItem(pub: OpenPostPublicationRecord, extra: Partial<ReconcileItem> = {}): ReconcileItem {
  return {
    id: pub.id,
    title: pub.title || "",
    scheduledAt: pub.scheduled_at || null,
    platform: (pub.renditions || []).map((r) => r.platform).filter(Boolean).join(", "),
    ...extra,
  };
}

/**
 * Compares one brand's Marka Motoru plan with OpenPost. Only publications that
 * target this brand's social accounts are considered, so other brands sharing
 * the workspace are never reported or touched.
 */
export async function reconcileProject(projectId: string, now = new Date()): Promise<ProjectReconcileResult> {
  const database = getDatabase();
  const projectAccounts = getProjectAccountIds(projectId);
  const accountRows = database
    .prepare("SELECT integration_id, name, identifier FROM project_social_accounts WHERE project_id = ?")
    .all(projectId) as Array<{ integration_id: string; name: string; identifier: string }>;

  const result: ProjectReconcileResult = {
    projectId,
    accounts: { total: accountRows.length, missing: [], inactive: [] },
    orphans: [],
    missing: [],
    failed: [],
    overdue: [],
    checkedAt: now.toISOString(),
  };
  if (accountRows.length === 0) return result;

  const remoteAccounts = await fetchOpenPostAccounts();
  const remoteById = new Map(remoteAccounts.map((a) => [a.id, a]));
  for (const row of accountRows) {
    const remote = remoteById.get(row.integration_id);
    const entry = { integrationId: row.integration_id, name: row.name, identifier: row.identifier };
    if (!remote) result.accounts.missing.push(entry);
    else if (remote.disabled) result.accounts.inactive.push(entry);
  }

  const [scheduled, failed] = await Promise.all([
    listOpenPostPublications("scheduled"),
    listOpenPostPublications("failed"),
  ]);
  const brandScheduled = scheduled.filter((p) => belongsToProject(p, projectAccounts));
  const brandFailed = failed.filter((p) => belongsToProject(p, projectAccounts));

  const localRows = database
    .prepare(
      "SELECT id, title, status, scheduled_at, integration_id, postiz_post_id FROM content_posts WHERE project_id = ?"
    )
    .all(projectId) as LocalRow[];
  const localByRemoteId = new Map(
    localRows.filter((r) => r.postiz_post_id).map((r) => [r.postiz_post_id as string, r])
  );
  const scheduledRemoteIds = new Set(brandScheduled.map((p) => p.id));

  const overdueCutoff = now.getTime() - OVERDUE_MINUTES * 60_000;
  for (const pub of brandScheduled) {
    if (pub.status !== "scheduled") continue;
    const local = localByRemoteId.get(pub.id);
    if (!local) result.orphans.push(toItem(pub));
    const at = pub.scheduled_at ? Date.parse(pub.scheduled_at) : NaN;
    if (Number.isFinite(at) && at < overdueCutoff) {
      result.overdue.push(toItem(pub, { localPostId: local?.id }));
    }
  }

  for (const pub of brandFailed) {
    const local = localByRemoteId.get(pub.id);
    const err = (pub.renditions || []).map((r) => r.error_message).filter(Boolean)[0];
    result.failed.push(toItem(pub, { localPostId: local?.id, detail: err || undefined }));
  }

  // Locally scheduled OpenPost publications that OpenPost no longer has scheduled.
  for (const local of localRows) {
    if (local.status !== "scheduled" || !local.postiz_post_id || !isPublisherUuid(local.postiz_post_id)) continue;
    if (!local.integration_id || !projectAccounts.has(local.integration_id)) continue;
    if (scheduledRemoteIds.has(local.postiz_post_id)) continue;
    let detail = "OpenPost'ta bulunamadı";
    try {
      const remote = await getOpenPostPublication(local.postiz_post_id);
      if (remote) {
        const status = (remote.status || "").toLowerCase();
        // Published/publishing/failed are handled by status sync, not plan mismatch.
        if (status === "published" || status === "publishing" || status === "failed" || status === "scheduled") continue;
        detail = `OpenPost durumu: ${remote.status}`;
      }
    } catch {
      continue;
    }
    result.missing.push({
      id: local.postiz_post_id,
      title: local.title || "",
      scheduledAt: local.scheduled_at,
      platform: "",
      localPostId: local.id,
      detail,
    });
  }

  return result;
}

// Small in-process cache so the 30 s badge poll never hammers OpenPost.
const reconcileCache = new Map<string, { at: number; value: ProjectReconcileResult }>();
const RECONCILE_TTL_MS = 60_000;

export async function getCachedProjectReconcile(projectId: string, fresh = false): Promise<ProjectReconcileResult> {
  const cached = reconcileCache.get(projectId);
  if (!fresh && cached && Date.now() - cached.at < RECONCILE_TTL_MS) return cached.value;
  const value = await reconcileProject(projectId);
  reconcileCache.set(projectId, { at: Date.now(), value });
  return value;
}

export function invalidateProjectReconcile(projectId: string) {
  reconcileCache.delete(projectId);
}
