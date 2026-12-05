import { requireServerMonitorAdmin } from "@/lib/server/server-monitor-security";
import { callHostBridgeJson } from "@/lib/server/server-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const ALLOWED_TASKS = new Set([
  "uv_cache",
  "npm_cacache",
  "pip_cache",
  "next_cache",
  "chrome_caches",
  "logs_and_scratch",
]);

export async function POST(request: Request) {
  try {
    requireServerMonitorAdmin(request);
  } catch {
    return Response.json(
      { ok: false, message: "Disk temizliği için yönetici doğrulaması gerekli." },
      { status: 401, headers }
    );
  }

  let body: { tasks?: unknown } | null = null;
  try {
    body = (await request.json()) as { tasks?: unknown };
  } catch {
    return Response.json({ ok: false, message: "Geçersiz istek gövdesi." }, { status: 400, headers });
  }

  const rawTasks = body?.tasks;
  if (!Array.isArray(rawTasks) || rawTasks.length === 0) {
    return Response.json(
      { ok: false, message: "En az bir temizlik görevi seçilmelidir." },
      { status: 400, headers }
    );
  }

  const tasks: string[] = [];
  for (const item of rawTasks) {
    if (typeof item !== "string" || !ALLOWED_TASKS.has(item)) {
      return Response.json(
        { ok: false, message: `Geçersiz temizlik görevi: ${String(item)}` },
        { status: 400, headers }
      );
    }
    if (!tasks.includes(item)) tasks.push(item);
  }

  const result = await callHostBridgeJson("/api/internal/system/disk-cleanup", {
    method: "POST",
    body: { tasks },
    timeoutMs: 60000,
  });

  return Response.json(result.data, { status: result.status, headers });
}
