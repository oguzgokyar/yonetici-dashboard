import net from "node:net";
import {
  checkOpenPostServerHealth,
  getOpenPostStoredConfig,
  probeOpenPostDeletePermission,
  resolveOpenPostWorkspaceId,
} from "@/lib/server/openpost-client";
import { getCachedProjectReconcile } from "@/lib/server/publishing-reconcile";

export const runtime = "nodejs";

function checkTcpPort(host: string, port: number, timeoutMs = 2500): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => finish(true));
    socket.on("timeout", () => finish(false));
    socket.on("error", () => finish(false));
    socket.connect(port, host);
  });
}

type HealthListItem = { title: string; scheduledAt: string | null; platform: string; detail?: string };

type ServiceHealthItem = {
  id: string;
  name: string;
  status: "healthy" | "warning" | "error";
  latencyMs: number;
  message: string;
  items?: HealthListItem[];
};

// The delete-permission probe changes rarely; keep it for 10 minutes.
let permissionCache: { at: number; value: Awaited<ReturnType<typeof probeOpenPostDeletePermission>> } | null = null;
const PERMISSION_TTL_MS = 10 * 60_000;

const toList = (items: HealthListItem[], fallback?: string): HealthListItem[] =>
  items.map(({ title, scheduledAt, platform, detail }) => ({ title, scheduledAt, platform, detail: detail || fallback }));

export async function GET(request: Request) {
  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId")?.trim() || "";
  const fresh = url.searchParams.get("fresh") === "1";
  const startTime = Date.now();
  const checks: ServiceHealthItem[] = [];
  const config = getOpenPostStoredConfig();

  // 1. OpenPost server
  let t = Date.now();
  const serverUp = await checkOpenPostServerHealth();
  checks.push({
    id: "openpost-server",
    name: "OpenPost Sunucusu",
    status: serverUp ? "healthy" : "error",
    latencyMs: Date.now() - t,
    message: serverUp ? `Yanıt veriyor (${config.baseUrl.replace(/^https?:\/\//, "")})` : "OpenPost yanıt vermiyor!",
  });

  // 2. Token & delete permission
  t = Date.now();
  let tokenOk = false;
  if (!config.hasApiKey || !config.enabled) {
    checks.push({
      id: "openpost-token",
      name: "Bağlantı Anahtarı",
      status: "error",
      latencyMs: 0,
      message: config.hasApiKey ? "OpenPost entegrasyonu kapalı." : "OpenPost API token tanımlanmamış.",
    });
  } else if (serverUp) {
    try {
      await resolveOpenPostWorkspaceId();
      if (fresh || !permissionCache || Date.now() - permissionCache.at > PERMISSION_TTL_MS) {
        permissionCache = { at: Date.now(), value: await probeOpenPostDeletePermission() };
      }
      const permission = permissionCache.value;
      tokenOk = permission !== "unauthorized";
      checks.push({
        id: "openpost-token",
        name: "Bağlantı Anahtarı",
        status: permission === "allowed" ? "healthy" : permission === "unauthorized" ? "error" : "warning",
        latencyMs: Date.now() - t,
        message:
          permission === "allowed"
            ? "Geçerli; planlama ve silme yetkisi var."
            : permission === "forbidden"
              ? "Geçerli ama silme yetkisi yok (cli:full gerekir); silinen gönderiler OpenPost'ta planlı kalabilir."
              : permission === "unauthorized"
                ? "Token geçersiz veya süresi dolmuş (401)."
                : "Silme yetkisi doğrulanamadı.",
      });
    } catch (error) {
      checks.push({
        id: "openpost-token",
        name: "Bağlantı Anahtarı",
        status: "error",
        latencyMs: Date.now() - t,
        message: error instanceof Error ? error.message : "Token doğrulanamadı.",
      });
    }
  }

  // 3–5. Brand-scoped checks (only the selected brand's accounts)
  if (projectId && serverUp && tokenOk) {
    t = Date.now();
    try {
      const r = await getCachedProjectReconcile(projectId, fresh);
      const latency = Date.now() - t;

      if (r.accounts.total === 0) {
        checks.push({
          id: "brand-accounts",
          name: "Markanın Hesapları",
          status: "warning",
          latencyMs: latency,
          message: "Bu marka için bağlı sosyal hesap yok.",
        });
      } else {
        const missingAcc = r.accounts.missing.length;
        const inactiveAcc = r.accounts.inactive.length;
        checks.push({
          id: "brand-accounts",
          name: "Markanın Hesapları",
          status: missingAcc > 0 ? "error" : inactiveAcc > 0 ? "warning" : "healthy",
          latencyMs: latency,
          message:
            missingAcc > 0
              ? `${missingAcc} hesap OpenPost'ta bulunamadı: ${r.accounts.missing.map((a) => a.name).join(", ")}`
              : inactiveAcc > 0
                ? `${inactiveAcc} hesap yeniden bağlanmalı: ${r.accounts.inactive.map((a) => a.name).join(", ")}`
                : `${r.accounts.total} hesap aktif ve OpenPost ile eşleşiyor.`,
        });

        checks.push({
          id: "brand-queue",
          name: "Yayın Kuyruğu",
          status: r.overdue.length > 0 ? "error" : "healthy",
          latencyMs: latency,
          message:
            r.overdue.length > 0
              ? `${r.overdue.length} gönderi saati geçtiği halde yayınlanmadı.`
              : "Saati geçmiş bekleyen gönderi yok.",
          items: r.overdue.length > 0 ? toList(r.overdue, "Saati geçti") : undefined,
        });

        const mismatch = r.orphans.length + r.missing.length;
        const parts: string[] = [];
        if (r.orphans.length) parts.push(`${r.orphans.length} planda olmayan`);
        if (r.missing.length) parts.push(`${r.missing.length} OpenPost'ta eksik`);
        if (r.failed.length) parts.push(`${r.failed.length} başarısız`);
        const listed = [
          ...toList(r.orphans, "Planda yok"),
          ...toList(r.missing, "OpenPost'ta eksik"),
          ...toList(r.failed, "Başarısız"),
        ];
        checks.push({
          id: "brand-reconcile",
          name: "Plan Eşleşmesi",
          status: mismatch > 0 ? "error" : r.failed.length > 0 ? "warning" : "healthy",
          latencyMs: latency,
          message: parts.length ? `${parts.join(", ")} gönderi.` : "Plan ile OpenPost birebir eşleşiyor.",
          items: listed.length > 0 ? listed : undefined,
        });
      }
    } catch (error) {
      checks.push({
        id: "brand-reconcile",
        name: "Plan Eşleşmesi",
        status: "warning",
        latencyMs: Date.now() - t,
        message: `Eşleşme kontrolü yapılamadı: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  // 6. AI Provider Proxy (CLIProxyAPI :8317)
  t = Date.now();
  const isAiProxyOpen = await checkTcpPort("10.0.1.1", 8317);
  checks.push({
    id: "ai-proxy",
    name: "AI Metin & Kreatif Motoru",
    status: isAiProxyOpen ? "healthy" : "warning",
    latencyMs: Date.now() - t,
    message: isAiProxyOpen ? "CLIProxyAPI aktif (:8317)" : "AI proxy yanıt vermiyor",
  });

  const hasError = checks.some((c) => c.status === "error");
  const allHealthy = checks.every((c) => c.status === "healthy");

  return Response.json({
    ok: true,
    status: hasError ? "error" : allHealthy ? "healthy" : "warning",
    projectId: projectId || null,
    timestamp: new Date().toISOString(),
    durationMs: Date.now() - startTime,
    services: checks,
  });
}
