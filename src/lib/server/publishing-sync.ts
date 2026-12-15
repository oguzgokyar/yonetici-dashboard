import "server-only";

import { getDatabase } from "@/lib/server/database";
import { fetchOpenPostPublicationStatus, getOpenPostStoredConfig } from "@/lib/server/openpost-client";
import { isPublisherUuid } from "@/lib/server/social-publisher";

/**
 * Pulls OpenPost status (published / failed / scheduled) into one
 * brand's local plan. Only OpenPost UUID publications of `projectId` are read.
 */
export async function syncProjectPostStatuses(projectId: string): Promise<{ syncedCount: number; checkedCount: number }> {
  const database = getDatabase();
  const config = getOpenPostStoredConfig();
  if (!config.hasApiKey) return { syncedCount: 0, checkedCount: 0 };

  const localPosts = (database
    .prepare(
      "SELECT id, status, postiz_post_id, release_url, error_message FROM content_posts WHERE project_id = ? AND postiz_post_id IS NOT NULL"
    )
    .all(projectId) as Array<{
      id: string;
      status: string;
      postiz_post_id: string;
      release_url?: string;
      error_message?: string;
    }>).filter((p) => isPublisherUuid(p.postiz_post_id));

  const updateStmt = database.prepare(`
    UPDATE content_posts
    SET status = ?, release_url = COALESCE(?, release_url), error_message = ?, updated_at = ?
    WHERE id = ? AND project_id = ?
  `);

  let syncedCount = 0;
  for (const item of localPosts) {
    try {
      const remote = await fetchOpenPostPublicationStatus(item.postiz_post_id);
      let newStatus = item.status;
      if (remote.status === "published") newStatus = "published";
      else if (remote.status === "failed") newStatus = "failed";
      else if (remote.status === "scheduled") newStatus = "scheduled";

      const newReleaseUrl = remote.releaseUrl || item.release_url || null;
      const newErrorMessage = remote.errorMessage || item.error_message || null;
      if (newStatus !== item.status || (newReleaseUrl && newReleaseUrl !== item.release_url)) {
        updateStmt.run(newStatus, newReleaseUrl, newErrorMessage, new Date().toISOString(), item.id, projectId);
        syncedCount++;
      }
    } catch {
      // Individual lookup failures are left for the next sync.
    }
  }
  return { syncedCount, checkedCount: localPosts.length };
}
