import { syncProjectPostStatuses } from "@/lib/server/publishing-sync";
import { invalidateProjectReconcile } from "@/lib/server/publishing-reconcile";

export const runtime = "nodejs";

type Context = { params: Promise<{ projectId: string }> };

export async function POST(_request: Request, context: Context) {
  const { projectId } = await context.params;
  try {
    const { syncedCount, checkedCount } = await syncProjectPostStatuses(projectId);
    invalidateProjectReconcile(projectId);
    return Response.json({
      ok: true,
      syncedCount,
      message: checkedCount === 0
        ? "Senkronize edilecek gönderi bulunamadı."
        : `${syncedCount} gönderinin durumu senkronize edildi.`,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return Response.json(
      { ok: false, message: `Sosyal medya senkronizasyon hatası: ${msg}` },
      { status: 500 }
    );
  }
}

export async function GET(request: Request, context: Context) {
  return POST(request, context);
}
