import { requireServerMonitorAdmin } from "@/lib/server/server-monitor-security";
import { callHostBridgeJson } from "@/lib/server/server-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  try {
    requireServerMonitorAdmin(request);
  } catch {
    return Response.json(
      { ok: false, message: "Sunucu disk raporu için yönetici doğrulaması gerekli." },
      { status: 401, headers }
    );
  }

  const result = await callHostBridgeJson("/api/internal/system/disk-report", {
    method: "GET",
    timeoutMs: 15000,
  });

  return Response.json(result.data, { status: result.status, headers });
}
