import { withPlanMaintenance } from "@/lib/server/publishing-reschedule";
import { getDatabase } from "@/lib/server/database";
import { removeProjectPublication } from "@/lib/server/social-publisher";
import { reconcileProject, invalidateProjectReconcile } from "@/lib/server/publishing-reconcile";
import { syncProjectPostStatuses } from "@/lib/server/publishing-sync";

export const runtime = "nodejs";

type RescueAction = "sync" | "list_orphans" | "cancel_orphans" | "purge_stuck";

/**
 * Brand-scoped publishing rescue. Every action requires `projectId` and only
 * reads or changes publications that target that brand's social accounts.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: RescueAction;
    projectId?: string;
    ids?: string[];
  };
  const projectId = body.projectId?.trim();
  if (!projectId) {
    return Response.json(
      { ok: false, message: "projectId zorunludur; kurtarma işlemleri yalnızca tek marka için çalışır." },
      { status: 400 }
    );
  }
  const action = body.action || "sync";

  const run = async () => {
    if (action === "sync") {
      const result = await syncProjectPostStatuses(projectId);
      invalidateProjectReconcile(projectId);
      return Response.json({
        ok: true,
        action,
        ...result,
        message: `${result.syncedCount} gönderinin durumu OpenPost ile güncellendi.`,
      });
    }

    if (action === "list_orphans") {
      const r = await reconcileProject(projectId);
      return Response.json({ ok: true, action, orphans: r.orphans });
    }

    if (action === "cancel_orphans") {
      // Orphans are re-computed server-side; only ids that are still this brand's orphans are touched.
      const r = await reconcileProject(projectId);
      const requested = new Set((body.ids || []).filter(Boolean));
      const targets = r.orphans.filter((o) => requested.size === 0 || requested.has(o.id));
      const results: Array<{ id: string; title: string; ok: boolean; action: string; reason?: string }> = [];
      for (const orphan of targets) {
        const res = await removeProjectPublication(projectId, orphan.id);
        results.push({ id: orphan.id, title: orphan.title, ok: res.ok, action: res.action, reason: res.reason });
      }
      invalidateProjectReconcile(projectId);
      const done = results.filter((x) => x.ok).length;
      return Response.json({
        ok: results.every((x) => x.ok),
        action,
        results,
        message: `${done}/${results.length} planda olmayan gönderi OpenPost'tan kaldırıldı.`,
      });
    }

    if (action === "purge_stuck") {
      const database = getDatabase();
      const cutoff = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
      const stuck = database
        .prepare(`
          SELECT id, postiz_post_id FROM content_posts
          WHERE project_id = ? AND status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
        `)
        .all(projectId, cutoff) as Array<{ id: string; postiz_post_id?: string }>;

      const failStmt = database.prepare(`
        UPDATE content_posts
        SET status = 'failed', error_message = 'Zaman aşımı: planlanan saatte yayınlanmadı ve kuyruktan kaldırıldı.', updated_at = ?
        WHERE id = ? AND project_id = ?
      `);
      let purged = 0;
      const skipped: Array<{ id: string; reason?: string }> = [];
      for (const post of stuck) {
        const res = await removeProjectPublication(projectId, post.postiz_post_id || "");
        if (!res.ok) {
          skipped.push({ id: post.id, reason: res.reason });
          continue;
        }
        failStmt.run(new Date().toISOString(), post.id, projectId);
        purged++;
      }
      invalidateProjectReconcile(projectId);
      return Response.json({
        ok: skipped.length === 0,
        action,
        purgedCount: purged,
        skipped,
        message: skipped.length
          ? `${purged} takılı gönderi temizlendi; ${skipped.length} gönderi OpenPost'ta kaldırılamadığı için değiştirilmedi.`
          : `${purged} takılı gönderi temizlendi.`,
      });
    }

    return Response.json({ ok: false, message: "Geçersiz aksiyon." }, { status: 400 });
  };
  try {
    return await (action === "purge_stuck" || action === "cancel_orphans" ? withPlanMaintenance(projectId, run) : run());
  } catch (error) {
    return Response.json(
      { ok: false, message: error instanceof Error ? error.message : String(error) },
      { status: 500 }
    );
  }
}
