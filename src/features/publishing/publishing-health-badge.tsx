"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  LoaderCircle,
  ChevronDown,
  RefreshCw,
  Trash2,
  Ban,
} from "lucide-react";

type HealthListItem = { title: string; scheduledAt: string | null; platform: string; detail?: string };

export type HealthService = {
  id: string;
  name: string;
  status: "healthy" | "warning" | "error";
  latencyMs: number;
  message: string;
  items?: HealthListItem[];
};

export type HealthResponse = {
  ok: boolean;
  status: "healthy" | "warning" | "error";
  timestamp: string;
  durationMs: number;
  services: HealthService[];
};

type OrphanItem = { id: string; title: string; scheduledAt: string | null; platform: string };

function formatTrt(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PublishingHealthBadge({ projectId }: { projectId: string }) {
  const [data, setData] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const checkHealth = useCallback(
    async (fresh = false) => {
      setLoading(true);
      try {
        const qs = new URLSearchParams({ projectId });
        if (fresh) qs.set("fresh", "1");
        const res = await fetch(`/api/system/publishing-health?${qs.toString()}`, { cache: "no-store" });
        if (res.ok) setData(await res.json());
      } catch {
        // ignore; the next poll retries
      } finally {
        setLoading(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void checkHealth();
    const interval = setInterval(() => void checkHealth(), 30_000);
    return () => clearInterval(interval);
  }, [checkHealth]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const [rescueLoading, setRescueLoading] = useState<string | null>(null);
  const [rescueMsg, setRescueMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function callRescue(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await fetch("/api/system/publishing-rescue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, ...body }),
    });
    return (await res.json().catch(() => ({ ok: false, message: `HTTP ${res.status}` }))) as Record<string, unknown>;
  }

  async function handleRescue(action: "sync" | "purge_stuck" | "cancel_orphans") {
    setRescueLoading(action);
    setRescueMsg(null);
    try {
      if (action === "cancel_orphans") {
        const listed = await callRescue({ action: "list_orphans" });
        const orphans = (listed.orphans as OrphanItem[] | undefined) || [];
        if (orphans.length === 0) {
          setRescueMsg({ ok: true, text: "Bu markada planda olmayan gönderi yok." });
          return;
        }
        const lines = orphans
          .slice(0, 15)
          .map((o) => `• ${formatTrt(o.scheduledAt)} · ${o.platform || "?"} · ${o.title.slice(0, 50)}`)
          .join("\n");
        const more = orphans.length > 15 ? `\n… ve ${orphans.length - 15} gönderi daha` : "";
        const approved = confirm(
          `Bu markanın planında olmayan ${orphans.length} gönderi OpenPost'tan kaldırılacak:\n\n${lines}${more}\n\nDiğer markaların gönderilerine dokunulmaz. Devam edilsin mi?`
        );
        if (!approved) return;
        const json = await callRescue({ action: "cancel_orphans", ids: orphans.map((o) => o.id) });
        setRescueMsg({ ok: Boolean(json.ok), text: String(json.message || "İşlem tamamlandı.") });
      } else {
        const json = await callRescue({ action });
        setRescueMsg({ ok: Boolean(json.ok), text: String(json.message || "İşlem tamamlandı.") });
      }
      await checkHealth(true);
    } catch (err) {
      setRescueMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setRescueLoading(null);
    }
  }

  const overallStatus = data?.status || "healthy";
  const reconcile = data?.services.find((s) => s.id === "brand-reconcile");
  const hasOrphans = Boolean(reconcile?.message.includes("planda olmayan"));

  return (
    <div className="publishing-health-container" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`health-badge-btn ${overallStatus}`}
        title="Paylaşım Altyapısı Durumu (OpenPost)"
      >
        <div className={`health-pulse-dot ${overallStatus}`} />
        <Activity size={13} />
        <span>
          {loading && !data ? "Kontrol..." : overallStatus === "healthy" ? "Sistem Hazır" : overallStatus === "warning" ? "Kısmi Hazır" : "Servis Uyarısı"}
        </span>
        <ChevronDown size={12} className={`health-chevron ${open ? "rotated" : ""}`} />
      </button>

      {open && (
        <div className="health-details-popover">
          <div className="health-popover-header">
            <div>
              <strong>Paylaşım Altyapısı Durumu</strong>
              <small>
                {data?.timestamp
                  ? new Date(data.timestamp).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
                  : "Şimdi"}{" "}
                itibarıyla · bu marka
              </small>
            </div>
            <button
              type="button"
              onClick={() => void checkHealth(true)}
              disabled={loading}
              className="button compact ghost"
              style={{ fontSize: "10px", height: "24px", padding: "0 6px" }}
            >
              {loading ? <LoaderCircle size={11} className="spin" /> : "Yeniden Test Et"}
            </button>
          </div>

          <div className="health-services-list">
            {(data?.services || []).map((srv) => (
              <div key={srv.id} className="health-service-row">
                <div className="health-service-icon">
                  {srv.status === "healthy" ? (
                    <CheckCircle2 size={15} color="#10b981" />
                  ) : srv.status === "warning" ? (
                    <AlertTriangle size={15} color="#f59e0b" />
                  ) : (
                    <XCircle size={15} color="#ef4444" />
                  )}
                </div>
                <div className="health-service-info">
                  <div className="health-service-title">
                    <span>{srv.name}</span>
                    <small>{srv.latencyMs}ms</small>
                  </div>
                  <p className="health-service-msg">
                    {srv.message}
                    {srv.items && srv.items.length > 0 && (
                      <>
                        {" "}
                        <button
                          type="button"
                          onClick={() => setExpanded(expanded === srv.id ? null : srv.id)}
                          style={{ border: "none", background: "none", padding: 0, color: "#6366f1", cursor: "pointer", fontSize: "inherit", fontWeight: 600 }}
                        >
                          {expanded === srv.id ? "Gizle" : `Listele (${srv.items.length})`}
                        </button>
                      </>
                    )}
                  </p>
                  {expanded === srv.id && srv.items && (
                    <ul style={{ margin: "4px 0 0", padding: 0, listStyle: "none", fontSize: "10.5px", color: "#475569", maxHeight: "160px", overflowY: "auto" }}>
                      {srv.items.map((it, idx) => (
                        <li key={`${srv.id}-${idx}`} style={{ padding: "2px 0", borderTop: idx ? "1px dashed #e2e8f0" : "none" }}>
                          <strong>{formatTrt(it.scheduledAt)}</strong>
                          {it.platform ? ` · ${it.platform}` : ""} · {it.title.slice(0, 60) || "(başlıksız)"}
                          {it.detail ? <em style={{ color: "#b45309" }}> — {it.detail}</em> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Brand-scoped rescue toolkit */}
          <div style={{ padding: "12px", borderTop: "1px solid #f0f0f5", background: "#fcfcfe" }}>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--foreground)", display: "block", marginBottom: "8px" }}>
              🛠️ Marka Kurtarma (yalnızca bu marka)
            </span>
            {rescueMsg && (
              <div
                style={{
                  fontSize: "11px",
                  color: rescueMsg.ok ? "#047857" : "#b91c1c",
                  background: rescueMsg.ok ? "#ecfdf5" : "#fef2f2",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  marginBottom: "8px",
                }}
              >
                {rescueMsg.ok ? "✓" : "⚠"} {rescueMsg.text}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <button
                type="button"
                onClick={() => void handleRescue("sync")}
                disabled={Boolean(rescueLoading)}
                className="button secondary compact"
                style={{ justifyContent: "flex-start", fontSize: "11px", height: "28px" }}
              >
                {rescueLoading === "sync" ? <LoaderCircle size={12} className="spin" /> : <RefreshCw size={12} />}
                Markayı OpenPost ile Senkronize Et
              </button>
              <button
                type="button"
                onClick={() => void handleRescue("cancel_orphans")}
                disabled={Boolean(rescueLoading)}
                className="button secondary compact"
                style={{ justifyContent: "flex-start", fontSize: "11px", height: "28px", color: hasOrphans ? "#dc2626" : undefined }}
              >
                {rescueLoading === "cancel_orphans" ? <LoaderCircle size={12} className="spin" /> : <Ban size={12} />}
                Planda Olmayan Gönderileri Kaldır
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm("Bu markada planlanan saati 3 saatten fazla geçmiş ve hâlâ bekleyen gönderiler OpenPost'tan kaldırılıp başarısız olarak işaretlenecek. Devam edilsin mi?")) {
                    void handleRescue("purge_stuck");
                  }
                }}
                disabled={Boolean(rescueLoading)}
                className="button secondary compact"
                style={{ justifyContent: "flex-start", fontSize: "11px", height: "28px", color: "#d97706" }}
              >
                {rescueLoading === "purge_stuck" ? <LoaderCircle size={12} className="spin" /> : <Trash2 size={12} />}
                Zamanı Geçmiş Takılı Gönderileri Temizle
              </button>
            </div>
          </div>

          <div className="health-popover-footer">
            <span>Kontroller ve işlemler yalnızca seçili markanın hesaplarını kapsar.</span>
          </div>
        </div>
      )}
    </div>
  );
}
