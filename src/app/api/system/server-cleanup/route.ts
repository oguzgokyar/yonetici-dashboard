import { callHostBridgeJson } from "@/lib/server/server-bridge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };

export async function POST() {
  try {
    const result = await callHostBridgeJson("/api/internal/system/cleanup", {
      method: "POST",
      timeoutMs: 15000,
    });
    return Response.json(result.data, { status: result.status, headers });
  } catch (exc) {
    const msg = exc instanceof Error ? exc.message : String(exc);
    return Response.json({ ok: false, message: msg }, { status: 500, headers });
  }
}
