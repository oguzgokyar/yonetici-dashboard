import type { ReactNode } from "react";

export const LEGAL_CONTACT_EMAIL = "oguz@atolyehanem.com";
export const LEGAL_OPERATOR = "Atölye Hanem";
export const LEGAL_UPDATED = "20 Aralık 2026";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main
      style={{
        maxWidth: 760,
        margin: "0 auto",
        padding: "48px 20px 80px",
        lineHeight: 1.65,
        fontSize: 15,
        color: "#1f2937",
        background: "#ffffff",
        minHeight: "100vh",
      }}
    >
      <p style={{ fontSize: 13, color: "#6b7280", margin: 0 }}>Marka Motoru · {LEGAL_OPERATOR}</p>
      <h1 style={{ fontSize: 28, margin: "8px 0 4px" }}>{title}</h1>
      <p style={{ fontSize: 13, color: "#6b7280", marginTop: 0 }}>Son güncelleme / Last updated: {LEGAL_UPDATED}</p>
      {children}
      <hr style={{ margin: "40px 0 16px", border: 0, borderTop: "1px solid #e5e7eb" }} />
      <p style={{ fontSize: 13, color: "#6b7280" }}>
        <a href="/gizlilik">Gizlilik Politikası / Privacy Policy</a> ·{" "}
        <a href="/veri-silme">Veri Silme / Data Deletion</a> ·{" "}
        <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
      </p>
    </main>
  );
}
