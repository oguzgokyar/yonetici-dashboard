import { getDatabase } from "@/lib/server/database";

export const runtime = "nodejs";

type DiscoveredAccount = {
  email: string;
  displayName?: string;
  authuserIndex: number;
  profileDirectory?: string;
  /** Yalnızca runner /accounts verir: tarayıcıda oturum gerçekten açık mı */
  signedIn?: boolean;
};

const HOSTS = ["10.0.1.1", "10.0.7.1", "127.0.0.1"];

async function fetchAccounts(path: string, timeoutMs: number): Promise<{ accounts: DiscoveredAccount[]; profileDirectory?: string } | null> {
  for (const host of HOSTS) {
    try {
      const res = await fetch(`http://${host}:8080${path}`, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) continue;
      const data = (await res.json()) as { ok?: boolean; accounts?: DiscoveredAccount[]; profileDirectory?: string };
      if (data.ok && Array.isArray(data.accounts) && data.accounts.length) {
        return { accounts: data.accounts, profileDirectory: data.profileDirectory };
      }
    } catch {
      // sonraki host
    }
  }
  return null;
}

export async function POST() {
  try {
    // 1) Oturum durumunu da veren Flow runner (:8001, köprü proxy'si üzerinden)
    let result = await fetchAccounts("/api/internal/flow-agent/accounts", 15000);
    const withSession = Boolean(result);
    // 2) Eski köprü uç noktası (yalnızca hesap listesi, oturum bilgisi yok)
    if (!result) result = await fetchAccounts("/api/internal/google-vids/browser-accounts", 3000);

    if (!result) {
      return Response.json(
        {
          ok: false,
          message:
            "Chromium tarayıcısından hesaplar okunamadı. Tarayıcıda açık bir Flow sekmesi olduğundan emin olun.",
        },
        { status: 503 }
      );
    }

    const db = getDatabase();
    const now = new Date().toISOString();
    let syncedCount = 0;
    const seen = new Set<string>();
    const signedOut: string[] = [];

    for (const acc of result.accounts) {
      if (!acc.email || !acc.email.includes("@")) continue;
      const cleanEmail = acc.email.trim().toLowerCase();
      const profDir = acc.profileDirectory || "Default";
      const accountId = `gva_${profDir.toLowerCase().replace(/\s+/g, "_")}_${acc.authuserIndex}`;
      const dName = acc.displayName || cleanEmail.split("@")[0];
      const session = withSession ? (acc.signedIn ? "signed_in" : "signed_out") : "unknown";
      if (session === "signed_out") signedOut.push(cleanEmail);
      seen.add(cleanEmail);

      // Oturumu kapalı hesap havuza YENİ eklenmez; mevcutsa yalnızca durumu işaretlenir.
      if (session === "signed_out") {
        db.prepare(
          "UPDATE google_vids_accounts SET authuser_index = ?, profile_directory = ?, session_status = ?, session_checked_at = ?, updated_at = ? WHERE lower(email) = ?"
        ).run(acc.authuserIndex, profDir, session, now, now, cleanEmail);
        continue;
      }

      db.prepare(`
        INSERT INTO google_vids_accounts (
          id, email, authuser_index, profile_directory, display_name, quota_status, total_videos_rendered, is_active,
          session_status, session_checked_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'available', 0, 1, ?, ?, ?, ?)
        ON CONFLICT(email) DO UPDATE SET
          authuser_index = excluded.authuser_index,
          profile_directory = excluded.profile_directory,
          display_name = excluded.display_name,
          session_status = excluded.session_status,
          session_checked_at = excluded.session_checked_at,
          updated_at = excluded.updated_at
      `).run(accountId, cleanEmail, acc.authuserIndex, profDir, dName, session, now, now, now);
      syncedCount++;
    }

    // Aynı tarayıcı profilinde olup listede görünmeyen hesaplar: bulunamadı.
    // Başka profillerdeki hesaplara dokunulmaz (o profil şu an okunmadı).
    if (withSession) {
      const prof = result.profileDirectory || result.accounts[0]?.profileDirectory || "Default";
      const rows = db.prepare("SELECT email FROM google_vids_accounts WHERE profile_directory = ?").all(prof) as { email: string }[];
      for (const row of rows) {
        if (!seen.has(row.email.toLowerCase())) {
          db.prepare("UPDATE google_vids_accounts SET session_status = 'not_found', session_checked_at = ?, updated_at = ? WHERE email = ?")
            .run(now, now, row.email);
        }
      }
    }

    const parts = [`${syncedCount} hesap oturumu açık olarak senkronize edildi.`];
    if (signedOut.length) parts.push(`Oturumu kapalı (üretimde kullanılmayacak): ${signedOut.join(", ")}.`);
    if (!withSession) parts.push("Oturum durumu okunamadı (Flow runner yanıt vermedi); hesaplar 'bilinmiyor' olarak işaretlendi.");

    return Response.json({
      ok: true,
      syncedCount,
      signedOut,
      sessionChecked: withSession,
      accounts: result.accounts,
      message: parts.join(" "),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Hesaplar senkronize edilemedi.";
    return Response.json({ ok: false, message }, { status: 500 });
  }
}
