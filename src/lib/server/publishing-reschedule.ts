import "server-only";
import { randomUUID } from "node:crypto";
import { getDatabase } from "@/lib/server/database";
import { resolveOpenPostWorkspaceId, getOpenPostPublication, writePublication, type OpenPostPublicationRecord as Publication } from "@/lib/server/openpost-client";
import { sanitizeAndDeduplicateHashtags } from "@/lib/social/publishing-sanitizer";
import { isPublisherUuid } from "@/lib/server/social-publisher";
import { invalidateProjectReconcile } from "@/lib/server/publishing-reconcile";

export type ScheduleInput = {
  id: string; requestId: string; expectedUpdatedAt: string; scheduledAt?: string;
  action: "reschedule" | "pause" | "repeat" | "requeue"; confirmed?: boolean;
};
type Source = {
  id: string; project_id: string; integration_id: string; identifier: string; status: string;
  postiz_media_id?: string; media_json?: string; media_package_id?: string; caption: string; title: string; hashtags: string; post_type: string;
  updated_at: string; postiz_post_id: string | null; scheduled_at: string | null;
};
type Operation = {
  project_id: string; request_id: string; source_id: string; target_id: string; action: string;
  version: string; scheduled_at: string | null; remote_id: string | null; phase: string;
};
const fail = (message: string, status = 409) => Response.json({ ok: false, message }, { status });
const pending = () => fail("OpenPost sonucu doğrulanıyor. Tekrar göndermeden durumu yenileyin.", 202);
const success = (job: Operation) => Response.json({ ok: true, post: {
  id: job.target_id, scheduledAt: job.scheduled_at, status: job.scheduled_at ? "scheduled" : "draft",
} });

function owned(pub: Publication | null, source: Source): pub is Publication {
  return !!pub && pub.revision > 0 && pub.renditions?.length === 1 &&
    pub.renditions[0].social_account_id === source.integration_id &&
    pub.renditions[0].platform === source.identifier && !pub.renditions[0].schedule_override;
}

export async function updatePlanContent(projectId: string, id: string, edit: { title: string; caption: string; hashtags: string; postType: string }) {
  const source = getDatabase().prepare(`SELECT p.*, a.identifier FROM content_posts p JOIN project_social_accounts a
    ON a.project_id=p.project_id AND a.integration_id=p.integration_id WHERE p.project_id=? AND p.id=?`).get(projectId, id) as Source;
  if (!source?.postiz_post_id || !isPublisherUuid(source.postiz_post_id)) return fail("Yayın doğrulanamadı.");
  try {
    const pub = await getOpenPostPublication(source.postiz_post_id);
    if (!owned(pub, source) || pub.id !== source.postiz_post_id || pub.status !== source.status) return fail("Yayın durumu değişti. Listeyi yenileyin.");
    const source_text = sanitizeAndDeduplicateHashtags({ ...edit, platform: source.identifier }).combinedFullCaption;
    await writePublication(`/${pub.id}`, "PUT", { expected_revision: pub.revision, title: edit.title, source_text,
      ...(edit.postType === source.post_type ? {} : { creation_preset: edit.postType === "reel" ? "short_video" : edit.postType }) }, randomUUID());
    return null;
  } catch {
    return fail("OpenPost değişikliği doğrulanamadı. Listeyi yenileyin.");
  }
}

// Only copy create-contract properties. Never reuse delivery IDs, statuses or public links.
function draftFrom(pub: Publication, at: string) {
  const r = pub.renditions![0];
  const media = (items: Publication["media"]) => items?.map(({ id, role, alt_text, settings, thumbnail_timestamp_ms }) =>
    ({ media_id: id, role, alt_text, settings: settings ?? undefined, thumbnail_timestamp_ms }));
  if (!pub.workspace_id || !pub.content_profile || !pub.creation_preset || typeof pub.source_text !== "string" ||
      (!pub.media?.length && !r.media?.length) || [...pub.media || [], ...r.media || []].some(m => !m.id) ||
      (pub.segments?.length || 0) > 1 || (r.segments?.length || 0) > 1 ||
      (r.platform === "youtube" && !r.settings?.privacy)) return null;
  const { social_account_id, profile, output_profile, format_locked, body, title, description, settings } = r;
  return { workspace_id: pub.workspace_id, title: pub.title, content_profile: pub.content_profile,
    creation_preset: pub.creation_preset, source_text: pub.source_text, scheduled_at: at,
    media: media(pub.media), social_account_ids: [social_account_id],
    renditions: [{ social_account_id, profile, output_profile, format_locked, body, title, description,
      settings: settings ?? undefined, media: media(r.media) }] };
}

// An unsuccessful initial submit may have only the uploaded attachments, not a publication.
async function localDraft(source: Source): Promise<Publication | null> {
  const items = JSON.parse(source.media_json || "[]");
  if (!Array.isArray(items) || (!items.length && source.media_package_id)) return null;
  const media = items.length ? items : [{ id: source.postiz_media_id }];
  if (media.some(m => !m?.id) || source.identifier === "youtube") return null;
  return { id: "", revision: 1, status: "failed", title: source.title, media,
    workspace_id: await resolveOpenPostWorkspaceId(), content_profile: "default",
    source_text: sanitizeAndDeduplicateHashtags({ caption: source.caption, hashtags: source.hashtags, platform: source.identifier, title: source.title }).combinedFullCaption,
    creation_preset: source.post_type === "reel" ? "short_video" : source.post_type,
    renditions: [{ social_account_id: source.integration_id, platform: source.identifier }] };
}

function finish(job: Operation, pub: Publication) {
  const db = getDatabase();
  const now = new Date().toISOString();
  const at = job.scheduled_at;
  if (at ? pub.status !== "scheduled" || Date.parse(pub.scheduled_at || "") !== Date.parse(at)
    : pub.status !== "draft" || pub.scheduled_at) return pending();
  db.exec("BEGIN IMMEDIATE");
  try {
    const claimed = db.prepare(`UPDATE post_schedule_operations SET phase='done',updated_at=?
      WHERE project_id=? AND request_id=? AND phase IN ('writing','pending')`).run(now, job.project_id, job.request_id);
    if (!claimed.changes) {
      db.exec("ROLLBACK");
      return pending();
    }
    const result = job.action === "repeat" ? db.prepare(`INSERT INTO content_posts
      (id, project_id, title, content_type, media_url, local_path, source_media_url, caption, hashtags,
       status, schedule_type, scheduled_at, integration_id, post_type, postiz_post_id, postiz_media_id,
       media_package_id, media_json, is_ai_generated, related_post_id, related_video_url, created_at, updated_at)
      SELECT ?, project_id, title, content_type, media_url, local_path, source_media_url, caption, hashtags,
       'scheduled', 'schedule', ?, integration_id, post_type, ?, postiz_media_id,
       media_package_id, media_json, is_ai_generated, related_post_id, related_video_url, ?, ?
      FROM content_posts WHERE project_id=? AND id=? AND updated_at=? AND status='published'`)
      .run(job.target_id, at, pub.id, now, now, job.project_id, job.source_id, job.version)
      : db.prepare(`UPDATE content_posts SET status=?, schedule_type=?, scheduled_at=?, postiz_post_id=?,
      error_message=NULL, updated_at=? WHERE project_id=? AND id=? AND updated_at=?`)
      .run(at ? "scheduled" : "draft", at ? "schedule" : "draft", at, pub.id, now, job.project_id, job.source_id, job.version);
    if (!result.changes) throw new Error("Kart değişti");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  invalidateProjectReconcile(job.project_id);
  return success(job);
}

// A read-back may complete a timed-out operation, but never sends a second publication.
export async function verifyPendingSchedules(projectId: string) {
  const db = getDatabase();
  db.prepare(`DELETE FROM post_schedule_operations WHERE project_id=? AND action='maintenance' AND updated_at<?`)
    .run(projectId, new Date(Date.now() - 30 * 60_000).toISOString());
  const jobs = db.prepare(`SELECT * FROM post_schedule_operations WHERE project_id=? AND
    (phase='pending' OR (phase='writing' AND updated_at<?))`).all(projectId, new Date(Date.now() - 180000).toISOString()) as Operation[];
  for (const job of jobs) {
    if (!job.remote_id) continue;
    const source = db.prepare(`SELECT p.*, a.identifier FROM content_posts p JOIN project_social_accounts a
      ON a.project_id=p.project_id AND a.integration_id=p.integration_id WHERE p.project_id=? AND p.id=? AND p.updated_at=?`)
      .get(projectId, job.source_id, job.version) as Source | undefined;
    if (!source || !["instagram", "facebook", "youtube"].includes(source.identifier) || (job.action === "repeat" && job.remote_id === source.postiz_post_id)) continue;
    const check = await getOpenPostPublication(job.remote_id).catch(() => null);
    if (owned(check, source) && check.id === job.remote_id) finish(job, check);
  }
}

// Destructive operations must not race a remote write, even across Node workers.
export async function withPlanMaintenance(projectId: string, work: () => Promise<Response>, sourceId = "*") {
  const db = getDatabase();
  const token = randomUUID();
  const lease = db.prepare(`INSERT OR IGNORE INTO post_schedule_operations
    (project_id,request_id,source_id,target_id,action,version,phase,updated_at)
    SELECT ?,?,?,'*','maintenance','','writing',? WHERE NOT EXISTS
    (SELECT 1 FROM post_schedule_operations WHERE project_id=? AND phase IN ('writing','pending')
      AND (?='*' OR source_id IN ('*',?)))`)
    .run(projectId, token, sourceId, new Date().toISOString(), projectId, sourceId, sourceId);
  if (!lease.changes) return fail("Zamanlama doğrulanıyor. Lütfen listeyi yenileyin.");
  try {
    return await work();
  } finally {
    db.prepare("DELETE FROM post_schedule_operations WHERE project_id=? AND request_id=?").run(projectId, token);
  }
}

export async function changeSchedule(projectId: string, input: ScheduleInput) {
  const db = getDatabase();
  const { id, action, requestId, expectedUpdatedAt } = input;
  const at = action === "pause" ? null : input.scheduledAt;
  if (typeof requestId !== "string" || !isPublisherUuid(requestId) || typeof expectedUpdatedAt !== "string" || !expectedUpdatedAt ||
    (at !== null && (typeof at !== "string" || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at))) {
    return fail("Tarih veya işlem bilgisi eksik.", 422);
  }
  if (!at && action !== "pause") return fail("Tarih seçin.", 422);
  const old = db.prepare("SELECT * FROM post_schedule_operations WHERE project_id=? AND request_id=?")
    .get(projectId, requestId) as Operation | undefined;
  if (old) {
    if (old.source_id !== id || old.action !== action || old.scheduled_at !== at || old.version !== expectedUpdatedAt) return fail("İstek değişti.");
    return old.phase === "done" ? success(old) : old.phase === "failed" ? fail("Önceki işlem tamamlanamadı.") : pending();
  }
  const source = db.prepare(`SELECT p.*, a.identifier FROM content_posts p JOIN project_social_accounts a
    ON a.project_id=p.project_id AND a.integration_id=p.integration_id WHERE p.id=? AND p.project_id=?
    AND a.disabled=0 AND a.identifier IN ('instagram','youtube','facebook')`).get(id, projectId) as Source | undefined;
  if (!source || expectedUpdatedAt !== source.updated_at) return fail("Hesap veya paylaşım değişti. Listeyi yenileyin.");
  if (at && (Date.parse(at) <= Date.now() || (source.status === "scheduled" && Date.parse(source.scheduled_at || "") === Date.parse(at)))) {
    return fail("Gelecekte farklı bir saat seçin.", 422);
  }
  const repeat = action === "repeat";
  const allowed = repeat ? source.status === "published" && input.confirmed === true
    : action === "requeue" ? ["draft", "failed"].includes(source.status)
    : ["reschedule", "pause"].includes(action) && source.status === "scheduled";
  if (!allowed) return fail("Durum değişti. Listeyi yenileyin.");
  if (repeat && db.prepare(`SELECT 1 FROM post_schedule_operations o JOIN content_posts p
    ON p.id=o.target_id AND p.project_id=o.project_id WHERE o.project_id=? AND o.source_id=?
    AND o.action='repeat' AND p.status='scheduled' AND p.scheduled_at=?`).get(projectId, id, at)) {
    return fail("Bu gönderi seçilen saatte zaten planlı.");
  }
  const job: Operation = { project_id: projectId, source_id: id, target_id: repeat ? randomUUID() : id, action, version: expectedUpdatedAt,
    scheduled_at: at, remote_id: source.postiz_post_id, request_id: requestId, phase: "writing" };
  const inserted = db.prepare(`INSERT OR IGNORE INTO post_schedule_operations
    (project_id,request_id,source_id,target_id,action,version,scheduled_at,remote_id,phase,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM post_schedule_operations
      WHERE project_id=? AND action='maintenance' AND source_id='*' AND phase='writing')
    AND EXISTS (SELECT 1 FROM content_posts WHERE project_id=? AND id=? AND updated_at=?)`)
    .run(projectId, requestId, id, job.target_id, action, expectedUpdatedAt, at, job.remote_id, job.phase,
      new Date().toISOString(), projectId, projectId, id, expectedUpdatedAt);
  if (!inserted.changes) return fail("Bu gönderide başka bir işlem sürüyor.");
  let writing = false;
  try {
    const localOnly = !source.postiz_post_id && action === "requeue";
    if (!localOnly && !isPublisherUuid(source.postiz_post_id || "")) return fail("Yayın doğrulanamadı.");
    const pub = localOnly ? await localDraft(source) : await getOpenPostPublication(source.postiz_post_id!);
    if (!owned(pub, source) || (!localOnly && pub.id !== source.postiz_post_id) || (repeat ? pub.status !== "published"
      : !["scheduled", "draft", "failed"].includes(pub.status) || pub.renditions?.[0].external_id ||
        ["published", "publishing"].includes(pub.renditions?.[0].status || ""))) {
      return fail("Yayın durumu veya hesap değişti. Listeyi yenileyin.");
    }
    let remoteId = pub.id;
    if (repeat || pub.status === "failed") {
      const draft = at && draftFrom(pub, at);
      if (!draft) return fail("Özgün medya veya yayın ayarları doğrulanamadı.", 422);
      // POST only creates a passive draft. Until /schedule there is no new delivery to reconcile.
      const result = await writePublication("", "POST", draft, `${requestId}:draft`);
      if (!result.id || !isPublisherUuid(result.id) || result.id === pub.id) return fail("Yeni taslak doğrulanamadı.");
      remoteId = result.id;
      db.prepare("UPDATE post_schedule_operations SET remote_id=? WHERE project_id=? AND request_id=?").run(remoteId, projectId, requestId);
    } else {
      writing = true;
      await writePublication(`/${pub.id}`, "PUT", { expected_revision: pub.revision,
        ...(at ? { scheduled_at: at } : { clear_schedule: true }) }, `${requestId}:edit`);
    }
    let check = await getOpenPostPublication(remoteId);
    if (!owned(check, source) || check.id !== remoteId) return writing ? pending() : fail("Taslak hesabı doğrulanamadı.");
    if (!writing) {
      const orderedIds = (p: Publication) => (p.renditions?.[0].media?.length ? p.renditions[0].media : p.media)?.map(m => m.id).join(",");
      if (check.status !== "draft" || orderedIds(check) !== orderedIds(pub) ||
          (source.identifier === "youtube" && check.renditions?.[0].settings?.privacy !== pub.renditions?.[0].settings?.privacy)) {
        return fail("Taslağın medya sırası veya gizlilik ayarları doğrulanamadı.");
      }
    }
    if (at && check.status === "draft" && Date.parse(check.scheduled_at || "") === Date.parse(at)) {
      writing = true;
      await writePublication(`/${remoteId}/schedule`, "POST", { expected_revision: check.revision }, `${requestId}:schedule`);
      check = await getOpenPostPublication(remoteId);
      if (!owned(check, source) || check.id !== remoteId) return pending();
    }
    return writing ? finish(job, check) : fail("Taslak zamanı doğrulanamadı.");
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status && [400, 401, 403, 404, 409, 422].includes(status)) writing = false;
    return writing ? pending() : fail("OpenPost işlemi doğrulanamadı. Hesabı ve yayın durumunu kontrol edin.");
  } finally {
    db.prepare(`UPDATE post_schedule_operations SET phase=?, updated_at=? WHERE project_id=? AND request_id=? AND phase='writing'`)
      .run(writing ? "pending" : "failed", new Date().toISOString(), projectId, requestId);
  }
}
