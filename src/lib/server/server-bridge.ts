import "server-only";

const BRIDGE_BASES = [
  "http://10.0.1.1:8080",
  "http://10.0.7.1:8080",
  "http://127.0.0.1:8080",
];

function getBridgeToken(): string {
  return (process.env.SERVER_MONITOR_BRIDGE_TOKEN || process.env.SYSTEM_UPDATE_TOKEN || "").trim();
}

export async function callHostBridgeJson<T = Record<string, unknown>>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  if (!path.startsWith("/api/internal/system/")) {
    throw new Error("Invalid bridge path");
  }
  const token = getBridgeToken();
  if (!token) {
    return {
      ok: false,
      status: 500,
      data: { ok: false, message: "Köprü paylaşım anahtarı yapılandırılmamış." } as T,
    };
  }

  const method = options.method || "GET";
  const timeoutMs = options.timeoutMs ?? 20000;
  let lastError: Error | null = null;

  for (const base of BRIDGE_BASES) {
    try {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Bridge-Token": token,
        },
        body: method === "POST" && options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = (await res.json().catch(() => ({}))) as T;
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  return {
    ok: false,
    status: 502,
    data: {
      ok: false,
      message: `Host köprüsüne bağlanılamadı: ${lastError?.message || "Bilinmeyen hata"}`,
    } as T,
  };
}
