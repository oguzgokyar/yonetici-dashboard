"use client";
import { useCallback, useEffect, useState } from "react";
import { Server, RefreshCw, Trash2, HardDrive, CheckCircle2, AlertTriangle, Search } from "lucide-react";
import type { Metrics, HostMonitorJob } from "@/lib/server/server-monitor";
import type { MonitorJob } from "@/lib/server/server-monitor-jobs";
import { startVisiblePolling } from "./server-monitor-polling";
import { SinematikStudioControl } from "@/features/projects/sinematik-studio-control";
import { NovncServiceControl } from "@/features/settings/novnc-service-control";
import "./server-monitor.css";

type Status = {
  local: Metrics | null;
  host: { state: string; metrics: Metrics | null; jobs: HostMonitorJob[]; jobsAvailable: boolean };
  production: { jobs: MonitorJob[]; total: number; hasMore: boolean } | null;
};

type DiskTask = {
  id: string;
  label: string;
  description: string;
  bytes: number;
  skippedNote: string | null;
};

type DiskReport = {
  ok: boolean;
  sampledAt: string;
  disk: {
    mount: string;
    totalBytes: number;
    usedBytes: number;
    availableBytes: number;
    usedPercent: number;
  };
  io: {
    iowaitPercent: number | null;
    ioPsiSomeAvg10: number | null;
    ioPsiFullAvg10: number | null;
    loadAvg1: number | null;
  };
  tasks: DiskTask[];
  reclaimableBytes: number;
};

const labels: Record<string, string> = {
  canva: "Canva",
  image: "AI Görsel",
  video: "Video",
  "video-layer": "Video Katmanı",
  other: "Diğer",
  queued: "Sırada",
  dispatching: "Gönderiliyor",
  running: "Çalışıyor",
  rendering: "İşleniyor",
  exporting: "Dışa aktarılıyor",
  uploading: "Yükleniyor",
  video_exporting: "Video dışa aktarılıyor",
  complete: "Tamamlandı",
  failed: "Başarısız",
};

const bytes = (n: number | null | undefined) =>
  n == null ? "—" : `${(n / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MiB`;

const formatStorage = (n: number | null | undefined) => {
  if (n == null) return "—";
  const gib = n / (1024 * 1024 * 1024);
  if (gib >= 1) return `${gib.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} GB`;
  return `${(n / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;
};

export function ServerMonitor() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [token, setToken] = useState("");
  const [session, setSession] = useState(0);
  const [view, setView] = useState("active");
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(0);
  const [cleaning, setCleaning] = useState(false);
  const [cleanResult, setCleanResult] = useState<{ ok: boolean; message: string } | null>(null);

  const [diskReport, setDiskReport] = useState<DiskReport | null>(null);
  const [diskLoading, setDiskLoading] = useState(false);
  const [diskCleaning, setDiskCleaning] = useState(false);
  const [selectedTasks, setSelectedTasks] = useState<string[]>([]);
  const [confirmClean, setConfirmClean] = useState(false);
  const [diskResult, setDiskResult] = useState<{ ok: boolean; message: string } | null>(null);

  const loadDiskReport = useCallback(async (initSelection = false) => {
    setDiskLoading(true);
    try {
      const res = await fetch("/api/system/server-status/disk-report", { cache: "no-store" });
      if (res.status === 401) {
        setLocked(true);
        return;
      }
      const data = (await res.json()) as DiskReport & { message?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "Disk raporu alınamadı.");
      }
      setDiskReport(data);
      if (initSelection) {
        setSelectedTasks(data.tasks.filter((t) => t.bytes > 0).map((t) => t.id));
      }
    } catch (err) {
      setDiskResult({ ok: false, message: err instanceof Error ? err.message : "Disk raporu hatası." });
    } finally {
      setDiskLoading(false);
    }
  }, []);

  useEffect(() => {
    if (locked) return;
    return startVisiblePolling(
      async (signal) => {
        try {
          const response = await fetch(`/api/system/server-status?view=${view}&offset=${offset}`, {
            cache: "no-store",
            signal,
          });
          if (response.status === 401) {
            setLocked(true);
            setStatus(null);
            return;
          }
          if (!response.ok) throw new Error();
          const data = await response.json();
          if (!data.ok) throw new Error();
          if (!signal.aborted) {
            setStatus(data);
            setError("");
            setNow(Date.now());
          }
        } catch {
          if (!signal.aborted) {
            setError("Ölçüm alınamadı; önceki değerler güncel olmayabilir.");
            setNow(Date.now());
          }
        }
      },
      {
        isVisible: () => document.visibilityState === "visible",
        subscribe: (fn) => {
          document.addEventListener("visibilitychange", fn);
          return () => document.removeEventListener("visibilitychange", fn);
        },
        schedule: (fn) => window.setTimeout(fn, 5000),
        cancel: (id) => window.clearTimeout(id),
      }
    );
  }, [view, offset, locked, session]);

  useEffect(() => {
    if (!locked) {
      void loadDiskReport(true);
    }
  }, [locked, session, loadDiskReport]);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    try {
      const response = await fetch("/api/system/server-status/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      if (!response.ok) throw new Error();
      setToken("");
      setError("");
      setLocked(false);
      setSession((n) => n + 1);
    } catch {
      setError("Yönetici anahtarı doğrulanamadı veya deneme sınırına ulaşıldı.");
    }
  }

  async function triggerCleanup() {
    setCleaning(true);
    setCleanResult(null);
    try {
      const res = await fetch("/api/system/server-status/cleanup", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.ok) {
        setCleanResult({ ok: true, message: data.message || "Zombi sekmeler ve bellek temizlendi." });
        setSession((s) => s + 1);
      } else {
        throw new Error(data.message || "Temizleme yapılamadı.");
      }
    } catch (err) {
      setCleanResult({ ok: false, message: err instanceof Error ? err.message : "Temizleme hatası oluştu." });
    } finally {
      setCleaning(false);
    }
  }

  function toggleTask(id: string) {
    setConfirmClean(false);
    setSelectedTasks((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function executeDiskCleanup() {
    if (selectedTasks.length === 0) return;
    setDiskCleaning(true);
    setDiskResult(null);
    try {
      const res = await fetch("/api/system/server-status/disk-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks: selectedTasks }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.message || "Disk temizliği başarısız.");
      }
      if (data.report) {
        setDiskReport(data.report);
      }
      const notes = Array.isArray(data.cleanedTasks)
        ? data.cleanedTasks.map((t: { note?: string | null }) => t.note).filter(Boolean)
        : [];
      const freedText = formatStorage(data.actualFreedBytes ?? 0);
      setDiskResult({
        ok: true,
        message: `Disk temizliği tamamlandı (${freedText} boş alan açıldı).${notes.length ? ` Not: ${notes.join(" · ")}` : ""}`,
      });
      setConfirmClean(false);
      setSession((s) => s + 1);
    } catch (err) {
      setDiskResult({ ok: false, message: err instanceof Error ? err.message : "Disk temizleme hatası." });
    } finally {
      setDiskCleaning(false);
    }
  }

  const metrics = status?.host.metrics || status?.local;
  const stale = metrics && now - Date.parse(metrics.sampledAt) > 15000;
  const isCpuOrMemHigh =
    (metrics?.cpuPercent != null && metrics.cpuPercent > 70) ||
    (metrics?.memory && metrics.memory.usedBytes / metrics.memory.totalBytes > 0.85);
  const isDiskOrIoHigh =
    (diskReport?.disk.usedPercent != null && diskReport.disk.usedPercent > 85) ||
    (diskReport?.io.iowaitPercent != null && diskReport.io.iowaitPercent > 20);
  const isHighLoad = Boolean(isCpuOrMemHigh || isDiskOrIoHigh);
  const selectedBytes = (diskReport?.tasks || [])
    .filter((t) => selectedTasks.includes(t.id))
    .reduce((sum, t) => sum + t.bytes, 0);

  return (
    <section className="update-card server-monitor">
      <div className="update-heading">
        <span>
          <Server size={22} />
        </span>
        <div>
          <h2>Sunucu &amp; Sistem Sağlığı</h2>
          <p>Canlı donanım kaynakları, disk temizliği ve üretim kuyruğu</p>
        </div>
      </div>

      {locked ? (
        <form onSubmit={unlock}>
          <label className="update-token">
            Yönetici izleme anahtarı
            <input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" required />
            <small>SERVER_MONITOR_ADMIN_TOKEN veya SYSTEM_UPDATE_TOKEN. Anahtar kaydedilmez.</small>
          </label>
          <button className="button secondary" type="submit">
            Doğrula
          </button>
        </form>
      ) : (
        <>
          {!status && !error && <p role="status">Ölçümler yükleniyor…</p>}

          {/* CANLI SAĞLIK & HAFİF BELLEK RAHATLATMA PANELİ */}
          <div
            style={{
              marginTop: "16px",
              padding: "16px",
              background: isHighLoad ? "#fff5f5" : "#fbfbfe",
              border: `1px solid ${isHighLoad ? "#fecaca" : "#e0e2ec"}`,
              borderRadius: "14px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "4px 10px",
                    borderRadius: "20px",
                    fontSize: "11px",
                    fontWeight: 700,
                    background: isHighLoad ? "#fee2e2" : "#dcfce7",
                    color: isHighLoad ? "#dc2626" : "#16a34a",
                  }}
                >
                  {isHighLoad ? <AlertTriangle size={13} /> : <CheckCircle2 size={13} />}
                  {isDiskOrIoHigh
                    ? "Disk / I/O Baskısı"
                    : isCpuOrMemHigh
                      ? "Yüksek Yük / Bellek Baskısı"
                      : "Sistem Sağlıklı"}
                </span>
                <small style={{ fontSize: "11px", color: "var(--muted)" }}>
                  2 vCPU • 3.6 GB RAM • {diskReport ? `Disk %${diskReport.disk.usedPercent} (${formatStorage(diskReport.disk.availableBytes)} boş)` : "Disk ölçülüyor"}
                </small>
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="button"
                  disabled={cleaning}
                  onClick={triggerCleanup}
                  className="button compact primary"
                  style={{ fontSize: "12px", height: "32px", display: "inline-flex", alignItems: "center", gap: "6px", padding: "0 12px" }}
                  title="Açık CDP portlarındaki boş sekmeleri kapatır ve köprü belleğini kırpar"
                >
                  <Trash2 size={14} className={cleaning ? "spin" : ""} />
                  <span>{cleaning ? "Temizleniyor..." : "Boş Sekmeleri & Belleği Rahatlat"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSession((s) => s + 1)}
                  className="button compact ghost"
                  style={{ fontSize: "12px", height: "32px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                  title="Metrikleri yenile"
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            </div>

            {cleanResult && (
              <div
                style={{
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontSize: "11.5px",
                  fontWeight: 600,
                  background: cleanResult.ok ? "#ecfdf5" : "#fef2f2",
                  color: cleanResult.ok ? "#065f46" : "#991b1b",
                  border: `1px solid ${cleanResult.ok ? "#a7f3d0" : "#fecaca"}`,
                }}
              >
                {cleanResult.message}
              </div>
            )}
          </div>

          {/* TIER 1 DİSK TEMİZLİĞİ (ÖNİZLE -> ONAYLA) */}
          <div className="server-disk-card">
            <div className="server-disk-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <HardDrive size={17} color="#4f46e5" />
                <div>
                  <strong style={{ fontSize: "13px", color: "#0f172a", display: "block" }}>
                    Disk Temizliği (Tier 1 · Sıfır Risk)
                  </strong>
                  <small style={{ fontSize: "11px", color: "#64748b" }}>
                    {diskReport
                      ? `Toplam kazanılabilir: ${formatStorage(diskReport.reclaimableBytes)} · Seçili: ${formatStorage(selectedBytes)}`
                      : "Önbellek boyutları taranıyor..."}
                  </small>
                </div>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="button secondary"
                  disabled={diskLoading || diskCleaning}
                  onClick={() => void loadDiskReport(false)}
                  style={{ fontSize: "12px", height: "32px", display: "inline-flex", alignItems: "center", gap: "5px" }}
                >
                  <Search size={13} />
                  <span>{diskLoading ? "Taranıyor..." : "Önizle"}</span>
                </button>
                <button
                  type="button"
                  className="button primary"
                  disabled={diskCleaning || diskLoading || selectedTasks.length === 0}
                  onClick={() => setConfirmClean(true)}
                  style={{ fontSize: "12px", height: "32px", display: "inline-flex", alignItems: "center", gap: "5px" }}
                >
                  <Trash2 size={13} />
                  <span>{diskCleaning ? "Temizleniyor..." : "Seçilenleri Temizle"}</span>
                </button>
              </div>
            </div>

            {confirmClean && (
              <div className="server-disk-confirm">
                <span>
                  Seçilen <strong>{selectedTasks.length}</strong> görev için yaklaşık{" "}
                  <strong>{formatStorage(selectedBytes)}</strong> önbellek temizlenecek. Onaylıyor musunuz?
                </span>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="button primary"
                    disabled={diskCleaning}
                    onClick={() => void executeDiskCleanup()}
                    style={{ fontSize: "12px", height: "30px" }}
                  >
                    {diskCleaning ? "Uygulanıyor..." : "Onayla ve Temizle"}
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={diskCleaning}
                    onClick={() => setConfirmClean(false)}
                    style={{ fontSize: "12px", height: "30px" }}
                  >
                    Vazgeç
                  </button>
                </div>
              </div>
            )}

            {diskResult && (
              <div
                style={{
                  padding: "8px 12px",
                  borderRadius: "8px",
                  fontSize: "11.5px",
                  fontWeight: 600,
                  background: diskResult.ok ? "#ecfdf5" : "#fef2f2",
                  color: diskResult.ok ? "#065f46" : "#991b1b",
                  border: `1px solid ${diskResult.ok ? "#a7f3d0" : "#fecaca"}`,
                }}
              >
                {diskResult.message}
              </div>
            )}

            {diskReport && (
              <div className="server-disk-list">
                {diskReport.tasks.map((task) => (
                  <label key={task.id} className="server-disk-item">
                    <div className="server-disk-item-main">
                      <input
                        type="checkbox"
                        checked={selectedTasks.includes(task.id)}
                        onChange={() => toggleTask(task.id)}
                        disabled={diskCleaning}
                        style={{ marginTop: "3px" }}
                      />
                      <div className="server-disk-item-text">
                        <strong>{task.label}</strong>
                        <small>{task.description}</small>
                        {task.skippedNote && (
                          <small style={{ color: "#b45309", fontWeight: 600 }}>{task.skippedNote}</small>
                        )}
                      </div>
                    </div>
                    <span className="server-disk-size">{formatStorage(task.bytes)}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div style={{ marginTop: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <SinematikStudioControl variant="banner" />
            <NovncServiceControl variant="banner" />
          </div>

          <p className="server-scope" style={{ marginTop: "12px" }}>
            {metrics?.scope === "host" ? "Host kaynağı" : "Yerel /proc görünümü (namespace / ortak kernel)"}{" "}
            {status?.host.state === "unconfigured"
              ? "Host bağlantısı yapılandırılmadı."
              : status?.host.state === "unavailable"
                ? "Host bağlantısı kullanılamıyor."
                : status?.host.metrics?.scope === "local-proc"
                  ? "Uzak kaynak da namespace ile sınırlı; host olarak gösterilmez."
                  : ""}
          </p>
          {(stale || status?.host.state === "stale") && <p role="status">Ölçüm eski; canlı değer olarak değerlendirmeyin.</p>}
          <div className="server-metrics">
            <div>
              <small>CPU • Kullanım</small>
              <strong>{metrics?.cpuPercent == null ? "—" : `%${metrics.cpuPercent.toFixed(1)}`}</strong>
              <small>Load (1dk): {diskReport?.io.loadAvg1 ?? "—"}</small>
            </div>
            <div>
              <small>RAM • Kullanılan / Toplam</small>
              <strong>
                {bytes(metrics?.memory.usedBytes)} / {bytes(metrics?.memory.totalBytes)}
              </strong>
            </div>
            <div>
              <small>Disk (/opt/data) • Dolu / Toplam</small>
              <strong>
                {diskReport
                  ? `${formatStorage(diskReport.disk.usedBytes)} / ${formatStorage(diskReport.disk.totalBytes)} (%${diskReport.disk.usedPercent})`
                  : "—"}
              </strong>
              <small>Boş: {diskReport ? formatStorage(diskReport.disk.availableBytes) : "—"}</small>
            </div>
            <div>
              <small>I/O Wait • Disk Baskısı</small>
              <strong>{diskReport?.io.iowaitPercent != null ? `%${diskReport.io.iowaitPercent}` : "—"}</strong>
              <small>
                IO PSI (10s): {diskReport?.io.ioPsiSomeAvg10 != null ? `%${diskReport.io.ioPsiSomeAvg10}` : "—"}
              </small>
            </div>
            <div>
              <small>Swap • Kullanılan / Toplam</small>
              <strong>
                {bytes(metrics?.swap.usedBytes)} / {bytes(metrics?.swap.totalBytes)}
              </strong>
              <small>
                Giriş {bytes(metrics?.swap.inBytesPerSecond)}/s · Çıkış {bytes(metrics?.swap.outBytesPerSecond)}/s
              </small>
            </div>
          </div>
          <p className="server-note">
            Son ölçüm: {metrics ? new Date(metrics.sampledAt).toLocaleTimeString("tr-TR") : "Kullanılamıyor"}
          </p>
          <div className="server-filters" aria-label="Üretim işi filtreleri">
            {[
              ["active", "Aktif"],
              ["queued", "Sırada"],
              ["history", "Geçmiş"],
            ].map(([key, label]) => (
              <button
                className={`button ${view === key ? "primary" : "secondary"}`}
                aria-pressed={view === key}
                key={key}
                onClick={() => {
                  setView(key);
                  setOffset(0);
                  setStatus((s) => (s ? { ...s, production: null } : s));
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="server-note">Mevcut üretim kuyruğu · {status?.production?.total ?? "—"} kayıt.</p>
          <div className="server-jobs">
            {status?.production ? (
              status.production.jobs.length ? (
                status.production.jobs.map((job) => (
                  <article key={job.id}>
                    <div>
                      <strong>
                        {labels[job.type]} · {labels[job.status] || "Diğer"}
                      </strong>
                      <small>
                        Üretim · Proje {job.projectId} · İş {job.id}
                      </small>
                    </div>
                    <span>
                      {job.progressPercent == null ? "İlerleme yok" : `%${job.progressPercent}`} ·{" "}
                      {Math.max(
                        0,
                        Math.floor(((job.completedAt ? Date.parse(job.completedAt) : now) - Date.parse(job.createdAt)) / 60000)
                      )}{" "}
                      dk
                    </span>
                    <small>
                      {job.status === "queued"
                        ? "FIFO kuyruğunda bekliyor"
                        : job.stale
                          ? "İlerleme sinyali eski / yok"
                          : job.heartbeat
                            ? `Son ilerleme: ${new Date(job.heartbeat).toLocaleTimeString("tr-TR")}`
                            : "Heartbeat kaydı yok"}
                    </small>
                  </article>
                ))
              ) : (
                <p>Bu filtrede kayıt yok.</p>
              )
            ) : (
              <p>İş kayıtları kullanılamıyor / yükleniyor.</p>
            )}
          </div>
          <div className="server-jobs">
            {status?.host.jobsAvailable ? (
              status.host.jobs
                .filter((job) =>
                  view === "queued"
                    ? job.status === "queued"
                    : view === "history"
                      ? ["complete", "failed", "released"].includes(job.status)
                      : ["starting", "running"].includes(job.status)
                )
                .map((job) => (
                  <article key={`host-${job.id}`}>
                    <div>
                      <strong>
                        {job.service === "seo" ? "SEO" : job.service === "canva" ? "Canva" : "Diğer"} ·{" "}
                        {labels[job.status] || (job.status === "starting" ? "Başlıyor" : "Rezervasyon bırakıldı")}
                      </strong>
                      <small>Koordinatör · {job.id}</small>
                    </div>
                    <span>{job.progressPercent == null ? "İlerleme yok" : `%${job.progressPercent}`}</span>
                    <small>
                      Gerçek başlangıç: {job.startedAt ? new Date(job.startedAt).toLocaleString("tr-TR") : "Kayıt yok"} ·{" "}
                      {job.heartbeat ? `Son sinyal: ${new Date(job.heartbeat).toLocaleString("tr-TR")}` : "Heartbeat yok"}
                    </small>
                  </article>
                ))
            ) : (
              <p className="server-note">Koordinatör SEO / Canva iş kayıtları kullanılamıyor.</p>
            )}
          </div>
          <div className="server-filters">
            <button className="button secondary" disabled={offset === 0} onClick={() => setOffset((n) => Math.max(0, n - 25))}>
              Önceki
            </button>
            <button
              className="button secondary"
              disabled={!status?.production?.hasMore}
              onClick={() => setOffset((n) => n + 25)}
            >
              Sonraki
            </button>
          </div>
          <details className="server-processes">
            <summary>Görünür süreçler · en yüksek RSS (en fazla 12)</summary>
            <p className="server-note">RSS ortak belleği çift sayabilir; PSS / süreç ağacı ölçülmüyor.</p>
            {metrics?.processes.map((p) => (
              <div key={p.pid}>
                <span>
                  PID {p.pid} · {p.category}
                </span>
                <strong>{bytes(p.rssBytes)}</strong>
              </div>
            )) || <p>Süreç ölçümü kullanılamıyor.</p>}
          </details>
        </>
      )}
      {error && (
        <p className="connection-result error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
