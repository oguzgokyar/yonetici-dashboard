import { getDatabase } from "@/lib/server/database";
import { triggerBrandDescriptionWorker } from "@/lib/server/brand-description-worker";
import { triggerGrowthWorker } from "@/lib/server/platform-growth-worker";
import { ensureTikTokSchedulersRehydrated } from "@/lib/server/tiktok-exact-scheduler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    getDatabase().prepare("SELECT 1 AS healthy").get();
    ensureTikTokSchedulersRehydrated();
    triggerBrandDescriptionWorker();
    triggerGrowthWorker();
    return Response.json({ ok: true, service: "yonetici-dashboard" });
  } catch {
    return Response.json({ ok: false, service: "yonetici-dashboard" }, { status: 503 });
  }
}
