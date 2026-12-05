"use client";

import { useEffect, useState } from "react";
import { Zap, CheckCircle2, AlertCircle, ShieldCheck, RefreshCw } from "lucide-react";

type LiveDiskState = {
  disk: { totalBytes: number; usedBytes: number; availableBytes: number; usedPercent: number };
  io: { iowaitPercent: number | null; ioPsiSomeAvg10: number | null; loadAvg1: number | null };
  reclaimableBytes: number;
  sampledAt: string;
};

const formatStorage = (n: number | null | undefined) => {
  if (n == null) return "—";
  const gib = n / (1024 * 1024 * 1024);
  if (gib >= 1) return `${gib.toLocaleString("tr-TR", { maximumFractionDigits: 2 })} GB`;
  return `${(n / (1024 * 1024)).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;
};

export function ServerImprovements() {
  const [live, setLive] = useState<LiveDiskState | null>(null);
  const [locked, setLocked] = useState(false);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      const res = await fetch("/api/system/server-status/disk-report", { cache: "no-store" });
      if (res.status === 401) {
        setLocked(true);
        setLive(null);
        return;
      }
      const data = await res.json();
      if (res.ok && data.ok) {
        setLocked(false);
        setLive(data);
      }
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const diskHealthy = live ? live.disk.usedPercent <= 85 : true;
  const ioHealthy = live?.io.iowaitPercent != null ? live.io.iowaitPercent <= 20 : true;
  const allHealthy = diskHealthy && ioHealthy;

  return (
    <section className="update-card" style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      <div className="update-heading" style={{ justifyContent: "space-between", width: "100%" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <span style={{ background: "#ecfdf5", color: "#059669" }}>
            <Zap size={22} />
          </span>
          <div>
            <h2>Sunucu &amp; Performans Geliştirmeleri</h2>
            <p>Canlı disk / I/O ölçümü ve kalıcı çekirdek optimizasyonları</p>
          </div>
        </div>
        <button
          type="button"
          className="button secondary"
          onClick={() => void refresh()}
          disabled={loading}
          style={{ fontSize: "12px", height: "32px", display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          <RefreshCw size={13} />
          <span>{loading ? "Ölçülüyor..." : "Yenile"}</span>
        </button>
      </div>

      {/* CANLI DURUM ROZETİ */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "12px",
          padding: "14px 18px",
          background: allHealthy ? "linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%)" : "#fffbeb",
          border: `1px solid ${allHealthy ? "#bbf7d0" : "#fde68a"}`,
          borderRadius: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <ShieldCheck size={20} color={allHealthy ? "#16a34a" : "#d97706"} />
          <div>
            <strong style={{ fontSize: "13px", color: allHealthy ? "#166534" : "#92400e", display: "block" }}>
              Çekirdek &amp; Öncelik Kuralları Aktif
            </strong>
            <small style={{ fontSize: "11.5px", color: allHealthy ? "#15803d" : "#b45309" }}>
              {locked
                ? "Canlı disk ve I/O metriklerini görmek için Canlı İzleme & Kuyruk sekmesinde yönetici doğrulaması yapın."
                : live
                  ? `Son ölçüm: ${new Date(live.sampledAt).toLocaleTimeString("tr-TR")} · Disk %${live.disk.usedPercent} (${formatStorage(live.disk.availableBytes)} boş)`
                  : "Canlı ölçüm bekleniyor."}
            </small>
          </div>
        </div>
        <span
          style={{
            fontSize: "11px",
            fontWeight: 700,
            padding: "4px 10px",
            background: allHealthy ? "#dcfce7" : "#fef3c7",
            color: allHealthy ? "#15803d" : "#92400e",
            borderRadius: "20px",
            border: `1px solid ${allHealthy ? "#86efac" : "#fcd34d"}`,
          }}
        >
          {locked ? "Doğrulama Gerekli" : allHealthy ? "Sistem Sağlıklı" : "Disk / I/O İzlenmeli"}
        </span>
      </div>

      {/* CANLI ÖLÇÜLEN DEĞERLER */}
      {live && (
        <div>
          <h3 style={{ fontSize: "13px", fontWeight: 700, color: "#334155", marginBottom: "10px" }}>
            Canlı Ölçülen Kaynak Durumu
          </h3>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: "12px",
            }}
          >
            <div style={{ padding: "14px", background: "#fafafa", border: "1px solid #e2e8f0", borderRadius: "10px" }}>
              <small style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", display: "block" }}>Boş Disk Alanı</small>
              <strong style={{ fontSize: "18px", color: diskHealthy ? "#16a34a" : "#dc2626" }}>
                {formatStorage(live.disk.availableBytes)}
              </strong>
              <small style={{ fontSize: "11px", color: "#64748b", display: "block", marginTop: "4px" }}>
                Kullanılan: {formatStorage(live.disk.usedBytes)} / {formatStorage(live.disk.totalBytes)} (%{live.disk.usedPercent})
              </small>
            </div>

            <div style={{ padding: "14px", background: "#fafafa", border: "1px solid #e2e8f0", borderRadius: "10px" }}>
              <small style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", display: "block" }}>I/O Wait (Diski Bekleme)</small>
              <strong style={{ fontSize: "18px", color: ioHealthy ? "#16a34a" : "#d97706" }}>
                {live.io.iowaitPercent != null ? `%${live.io.iowaitPercent}` : "—"}
              </strong>
              <small style={{ fontSize: "11px", color: "#64748b", display: "block", marginTop: "4px" }}>
                IO PSI (10s): {live.io.ioPsiSomeAvg10 != null ? `%${live.io.ioPsiSomeAvg10}` : "—"} · Load: {live.io.loadAvg1 ?? "—"}
              </small>
            </div>

            <div style={{ padding: "14px", background: "#fafafa", border: "1px solid #e2e8f0", borderRadius: "10px" }}>
              <small style={{ fontSize: "11px", fontWeight: 600, color: "#64748b", display: "block" }}>Temizlenebilir Önbellek (Tier 1)</small>
              <strong style={{ fontSize: "18px", color: "#2563eb" }}>
                {formatStorage(live.reclaimableBytes)}
              </strong>
              <small style={{ fontSize: "11px", color: "#64748b", display: "block", marginTop: "4px" }}>
                Canlı İzleme &amp; Kuyruk sekmesinden önizleyip temizlenebilir
              </small>
            </div>
          </div>
        </div>
      )}

      {/* NEDEN YAPILDI? */}
      <div
        style={{
          padding: "16px 18px",
          background: "#fefefe",
          border: "1px solid #e2e8f0",
          borderRadius: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "#0f172a" }}>
          <AlertCircle size={17} color="#f59e0b" />
          <h3 style={{ fontSize: "14px", fontWeight: 700, margin: 0 }}>Darboğaz Özeti</h3>
        </div>
        <p style={{ fontSize: "12.5px", lineHeight: "1.65", color: "#475569", margin: 0 }}>
          2 vCPU ve 3.6 GB RAM kapasiteli sunucuda yüksek disk doluluğu ve kontrolsüz paket/tarayıcı önbellek birikimi I/O bekleme (<code>iowait</code>) baskısı oluşturmaktadır. Kalıcı çekirdek parametreleri ve Tier 1 güvenli önbellek temizliği bu baskıyı düşük tutmak için yapılandırılmıştır.
        </p>
      </div>

      {/* UYGULANAN KALICI İYİLEŞTİRME ADIMLARI */}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <h3 style={{ fontSize: "13px", fontWeight: 700, color: "#334155", margin: 0 }}>
          Aktif Yapılandırmalar
        </h3>

        <div style={{ display: "grid", gap: "10px" }}>
          <div
            style={{
              padding: "12px 14px",
              border: "1px solid #f1f5f9",
              background: "#f8fafc",
              borderRadius: "8px",
              display: "flex",
              gap: "10px",
              alignItems: "flex-start",
            }}
          >
            <CheckCircle2 size={16} color="#059669" style={{ marginTop: "2px", flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: "12.5px", color: "#0f172a", display: "block" }}>
                1. Kernel Bellek ve I/O Politikası (sysctl)
              </strong>
              <p style={{ fontSize: "11.5px", color: "#64748b", margin: "4px 0 0 0", lineHeight: "1.5" }}>
                <code>vm.swappiness = 10</code>, <code>vm.vfs_cache_pressure = 50</code>, <code>vm.dirty_ratio = 10</code> ve <code>vm.dirty_background_ratio = 5</code> değerleri aktiftir. İki swap alanı (<code>/swapfile</code> ve <code>/swapfile-extra</code>) aktif bellek güvenliği olarak korunmaktadır.
              </p>
            </div>
          </div>

          <div
            style={{
              padding: "12px 14px",
              border: "1px solid #f1f5f9",
              background: "#f8fafc",
              borderRadius: "8px",
              display: "flex",
              gap: "10px",
              alignItems: "flex-start",
            }}
          >
            <CheckCircle2 size={16} color="#059669" style={{ marginTop: "2px", flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: "12.5px", color: "#0f172a", display: "block" }}>
                2. Otomatik Idle Tarayıcı &amp; Swap Koruması (Reaper)
              </strong>
              <p style={{ fontSize: "11.5px", color: "#64748b", margin: "4px 0 0 0", lineHeight: "1.5" }}>
                <code>auto_idle_reaper.py</code> periyodik olarak boşta kalan Canva/SEO/TikTok tarayıcılarını kapatır, yetim renderer süreçlerini ve eski <code>/tmp</code> render artıklarını temizler.
              </p>
            </div>
          </div>

          <div
            style={{
              padding: "12px 14px",
              border: "1px solid #f1f5f9",
              background: "#f8fafc",
              borderRadius: "8px",
              display: "flex",
              gap: "10px",
              alignItems: "flex-start",
            }}
          >
            <CheckCircle2 size={16} color="#059669" style={{ marginTop: "2px", flexShrink: 0 }} />
            <div>
              <strong style={{ fontSize: "12.5px", color: "#0f172a", display: "block" }}>
                3. Güvenli Tier 1 Disk Hijyeni (_npx ve Oturum Korumalı)
              </strong>
              <p style={{ fontSize: "11.5px", color: "#64748b", margin: "4px 0 0 0", lineHeight: "1.5" }}>
                Canlı İzleme &amp; Kuyruk sekmesindeki Disk Temizliği kartı; <code>uv</code>, <code>npm _cacache</code> (<code>_npx</code> altındaki MCP sunucuları korunarak), <code>pip</code>, <code>.next/cache</code>, tarayıcı önbellekleri (Cookies ve Local Storage korunarak) ve eski log/scratch dosyalarını önizlemeli olarak temizler.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
