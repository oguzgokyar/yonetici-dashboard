import crypto from "node:crypto";
import { getDatabase } from "@/lib/server/database";
import { getActivePublisherService } from "@/lib/server/social-publisher";
import { fetchOpenPostAccounts, getOpenPostStoredConfig } from "@/lib/server/openpost-client";

export const runtime = "nodejs";

type Context = { params: Promise<{ projectId: string }> };

export async function GET(_request: Request, context: Context) {
  const { projectId } = await context.params;
  const database = getDatabase();

  const connectedRows = database
    .prepare(`
      SELECT id, project_id, service, integration_id, name, identifier, profile, picture, disabled, tiktok_method, created_at
      FROM project_social_accounts
      WHERE project_id = ?
      ORDER BY created_at DESC
    `)
    .all(projectId) as {
      id: string;
      project_id: string;
      service: string;
      integration_id: string;
      name: string;
      identifier: string;
      profile: string;
      picture: string;
      disabled: number;
      tiktok_method?: string;
      created_at: string;
    }[];

  const publisherState = getActivePublisherService();
  const openPostConfig = getOpenPostStoredConfig();

  let availableIntegrations: Array<{
    id: string;
    name: string;
    identifier: string;
    profile?: string;
    picture?: string;
    disabled?: boolean;
    service: "openpost";
  }> = [];
  let publisherError = "";

  if (openPostConfig.hasApiKey) {
    try {
      const opAccounts = await fetchOpenPostAccounts();
      availableIntegrations = opAccounts.map((a) => ({
        id: a.id,
        name: a.name,
        identifier: a.identifier,
        profile: a.profile,
        picture: a.picture,
        disabled: a.disabled,
        service: "openpost" as const,
      }));
    } catch (error) {
      publisherError = error instanceof Error ? error.message : String(error);
    }
  }

  return Response.json({
    ok: true,
    activePublisher: "openpost",
    connected: connectedRows.map((row) => ({
      id: row.id,
      service: "openpost",
      integrationId: row.integration_id,
      name: row.name,
      identifier: row.identifier,
      profile: row.profile,
      picture: row.picture,
      disabled: Boolean(row.disabled),
      tiktokMethod: "browser" as const,
      createdAt: row.created_at,
    })),
    available: availableIntegrations,
    publisherConfigured: publisherState.isOpenPostConfigured,
    publisherError: publisherError || undefined,
    openPostConfigured: publisherState.isOpenPostConfigured,
    openPostWebUrl: publisherState.openPostWebUrl,
  });
}

export async function POST(request: Request, context: Context) {
  const { projectId } = await context.params;
  const body = (await request.json().catch(() => ({}))) as { integrationId?: string };

  if (!body.integrationId?.trim()) {
    return Response.json({ ok: false, message: "integrationId zorunludur." }, { status: 400 });
  }

  const integrationId = body.integrationId.trim();
  const openPostConfig = getOpenPostStoredConfig();
  if (!openPostConfig.hasApiKey) {
    return Response.json({ ok: false, message: "OpenPost API token yapılandırılmamış." }, { status: 400 });
  }

  let targetAccount: Awaited<ReturnType<typeof fetchOpenPostAccounts>>[number] | undefined;
  try {
    const all = await fetchOpenPostAccounts();
    targetAccount = all.find((a) => a.id === integrationId);
  } catch (error) {
    return Response.json(
      { ok: false, message: `OpenPost API hatası: ${error instanceof Error ? error.message : String(error)}` },
      { status: 500 }
    );
  }

  if (!targetAccount) {
    return Response.json({ ok: false, message: "Seçilen OpenPost hesabı bulunamadı." }, { status: 404 });
  }

  const database = getDatabase();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  database
    .prepare(`
      INSERT INTO project_social_accounts (
        id, project_id, service, integration_id, name, identifier, profile, picture, disabled, created_at, updated_at
      ) VALUES (?, ?, 'openpost', ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, integration_id) DO UPDATE SET
        service = excluded.service,
        name = excluded.name,
        identifier = excluded.identifier,
        profile = excluded.profile,
        picture = excluded.picture,
        disabled = excluded.disabled,
        updated_at = excluded.updated_at
    `)
    .run(
      id,
      projectId,
      targetAccount.id,
      targetAccount.name || "",
      targetAccount.identifier || "",
      targetAccount.profile || "",
      targetAccount.picture || "",
      targetAccount.disabled ? 1 : 0,
      now,
      now
    );

  return Response.json({
    ok: true,
    message: "Hesap projeye başarıyla bağlandı.",
    account: {
      id,
      projectId,
      service: "openpost",
      integrationId: targetAccount.id,
      name: targetAccount.name,
      identifier: targetAccount.identifier,
      profile: targetAccount.profile,
      picture: targetAccount.picture,
    },
  });
}

export async function DELETE(request: Request, context: Context) {
  const { projectId } = await context.params;
  const url = new URL(request.url);
  const accountId = url.searchParams.get("id");

  if (!accountId) {
    return Response.json({ ok: false, message: "Silinecek hesap id parametresi eksik." }, { status: 400 });
  }

  const database = getDatabase();
  database
    .prepare(`
      DELETE FROM project_social_accounts
      WHERE project_id = ? AND (id = ? OR integration_id = ?)
    `)
    .run(projectId, accountId, accountId);

  return Response.json({ ok: true, message: "Hesap bağlantısı kaldırıldı." });
}
