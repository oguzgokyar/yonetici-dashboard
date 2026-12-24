import { getDatabase } from "@/lib/server/database";

export interface GoogleVidsAccountRecord {
  id: string;
  email: string;
  authuser_index: number;
  profile_directory: string;
  display_name: string;
  quota_status: "available" | "exhausted" | "cooldown";
  quota_exhausted_at: string | null;
  cooldown_until: string | null;
  total_videos_rendered: number;
  is_active: number;
  /** Tarayıcıdaki oturum: signed_in | signed_out | not_found | unknown */
  session_status?: GoogleVidsSessionStatus;
  session_checked_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type GoogleVidsSessionStatus = "signed_in" | "signed_out" | "not_found" | "unknown";

/** Oturumu kapalı/bulunamayan hesap üretime verilmez (sekme /about'a düşüp kredi harcamadan hata veriyordu). */
export function isVidsAccountUsable(a: Pick<GoogleVidsAccountRecord, "is_active" | "session_status">): boolean {
  return a.is_active === 1 && a.session_status !== "signed_out" && a.session_status !== "not_found";
}

const KNOWN_SEED_ACCOUNTS = [
  {
    id: "gva_seed_0",
    email: "ai.deneyleri@gmail.com",
    authuser_index: 0,
    profile_directory: "Default",
    display_name: "Test Hesabı (ai.deneyleri)",
  },
  {
    id: "gva_seed_1",
    email: "oguzgokyar@gmail.com",
    authuser_index: 1,
    profile_directory: "Default",
    display_name: "Oğuz Gökyar (oguzgokyar)",
  },
  {
    id: "gva_seed_2",
    email: "koraymasal632@gmail.com",
    // Profile 1'in birincil (tek) hesabı → /u/0
    authuser_index: 0,
    profile_directory: "Profile 1",
    display_name: "Oğuz (koraymasal632)",
  },
];

/**
 * Seeds the pool ONLY when the table is empty and refreshes expired cooldowns.
 * Mevcut kayıtların (sync veya kullanıcı düzenlemesi) üzerine ASLA yazmaz;
 * eskiden her liste/hesap seçiminde sabit değerler sync sonucunu eziyordu.
 */
export function ensureGoogleVidsAccountsSeed(): void {
  const db = getDatabase();
  const now = new Date().toISOString();

  // 1. Seed known accounts only if table is empty
  const row = db.prepare("SELECT COUNT(*) AS n FROM google_vids_accounts").get() as { n: number } | undefined;
  if (!row || Number(row.n) === 0) {
    for (const seed of KNOWN_SEED_ACCOUNTS) {
      db.prepare(`
        INSERT INTO google_vids_accounts (
          id, email, authuser_index, profile_directory, display_name, quota_status, total_videos_rendered, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'available', 0, 1, ?, ?)
        ON CONFLICT(email) DO NOTHING
      `).run(seed.id, seed.email, seed.authuser_index, seed.profile_directory, seed.display_name, now, now);
    }
  }

  // 2. Clear expired cooldowns (e.g. cooldown_until < now)
  db.prepare(`
    UPDATE google_vids_accounts
    SET quota_status = 'available',
        quota_exhausted_at = NULL,
        cooldown_until = NULL,
        updated_at = ?
    WHERE quota_status != 'available'
      AND cooldown_until IS NOT NULL
      AND cooldown_until <= ?
  `).run(now, now);
}

/**
 * Retrieves accounts and their live pool status.
 * By default returns ALL accounts (both active and passive) for pool management UI.
 * Set onlyActive=true to restrict strictly to active accounts for video generation.
 */
export function listGoogleVidsAccounts(onlyActive: boolean = false): GoogleVidsAccountRecord[] {
  ensureGoogleVidsAccountsSeed();
  const db = getDatabase();
  const query = onlyActive
    ? "SELECT * FROM google_vids_accounts WHERE is_active = 1 ORDER BY authuser_index ASC"
    : "SELECT * FROM google_vids_accounts ORDER BY authuser_index ASC";
  return db.prepare(query).all() as unknown as GoogleVidsAccountRecord[];
}

/**
 * Acquires the best available account from the pool for video generation.
 * Accepts either preferredAccountId or preferredAuthuser.
 * Strictly skips passive (is_active = 0) accounts.
 */
export function acquireAvailableVidsAccount(preferredIdentifier?: string | number): {
  id: string;
  authuser: number;
  profileDirectory: string;
  email: string;
  isFallback: boolean;
  quotaWarning?: string;
} {
  ensureGoogleVidsAccountsSeed();
  const db = getDatabase();
  const activeAccounts = listGoogleVidsAccounts(true).filter(isVidsAccountUsable);

  if (!activeAccounts.length) {
    // Sabit hesaba sessiz düşüş YOK: gerçek hata ver.
    throw new Error(
      "Google hesap havuzunda kullanılabilir hesap yok (aktif ve tarayıcıda oturumu açık). Sistem Ayarları > Google Vids havuzunda 'Senkronize et' yapın."
    );
  }

  // 1. If user explicitly asked for an account (by ID, email or authuser) and it is active
  if (preferredIdentifier !== undefined && preferredIdentifier !== null) {
    const requested = activeAccounts.find(
      (a) =>
        a.id === String(preferredIdentifier) ||
        a.email === String(preferredIdentifier) ||
        a.authuser_index === Number(preferredIdentifier)
    );
    if (requested && requested.quota_status === "available" && requested.is_active === 1) {
      return {
        id: requested.id,
        authuser: requested.authuser_index,
        profileDirectory: requested.profile_directory || "Default",
        email: requested.email,
        isFallback: false,
      };
    }
  }

  // 2. Select first available active account in pool
  const available = activeAccounts.filter((a) => a.quota_status === "available" && a.is_active === 1);
  if (available.length > 0) {
    // Sort by least renders today / total
    available.sort((a, b) => a.total_videos_rendered - b.total_videos_rendered);
    const chosen = available[0];
    return {
      id: chosen.id,
      authuser: chosen.authuser_index,
      profileDirectory: chosen.profile_directory || "Default",
      email: chosen.email,
      isFallback: false,
    };
  }

  // 3. All active accounts exhausted -> pick the one with earliest cooldown_until
  activeAccounts.sort((a, b) => {
    const timeA = a.cooldown_until ? new Date(a.cooldown_until).getTime() : 0;
    const timeB = b.cooldown_until ? new Date(b.cooldown_until).getTime() : 0;
    return timeA - timeB;
  });

  const soonest = activeAccounts[0];
  return {
    id: soonest.id,
    authuser: soonest.authuser_index,
    profileDirectory: soonest.profile_directory || "Default",
    email: soonest.email,
    isFallback: true,
    quotaWarning: "Tüm aktif Google hesaplarının günlük oluşturma kotası dolmuş görünüyor.",
  };
}

/**
 * Marks an account as exhausted and puts it into cooldown (default 3 hours).
 */
export function markVidsAccountQuotaExhausted(authuserIndex: number, cooldownHours = 3, profileDir = 'Default'): {
  nextAvailableAuthuser: number | null;
  message: string;
} {
  const db = getDatabase();
  const now = new Date();
  const cooldownUntil = new Date(now.getTime() + cooldownHours * 60 * 60 * 1000).toISOString();

  db.prepare(`
    UPDATE google_vids_accounts
    SET quota_status = 'exhausted',
        quota_exhausted_at = ?,
        cooldown_until = ?,
        updated_at = ?
    WHERE authuser_index = ? AND profile_directory = ?
  `).run(now.toISOString(), cooldownUntil, now.toISOString(), authuserIndex, profileDir);

  // Check if there is another available account
  const nextAccount = db.prepare(`
    SELECT authuser_index, email FROM google_vids_accounts
    WHERE is_active = 1 AND quota_status = 'available'
      AND session_status NOT IN ('signed_out', 'not_found')
    ORDER BY total_videos_rendered ASC
    LIMIT 1
  `).get() as { authuser_index: number; email: string } | undefined;

  if (nextAccount) {
    return {
      nextAvailableAuthuser: nextAccount.authuser_index,
      message: `Hesap (${profileDir} authuser=${authuserIndex}) kotaya takıldı. Havuzdaki sıradaki hesaba (${nextAccount.email}) geçildi.`,
    };
  }

  return {
    nextAvailableAuthuser: null,
    message: `Tüm Google Vids hesaplarının kotası doldu. ${cooldownHours} saat sonra tekrar açılacak.`,
  };
}

/**
 * Increments successful video render count for the account.
 */
export function recordVidsAccountRenderSuccess(authuserIndex: number, profileDir = 'Default'): void {
  const db = getDatabase();
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE google_vids_accounts
    SET total_videos_rendered = total_videos_rendered + 1,
        quota_status = 'available',
        updated_at = ?
    WHERE authuser_index = ? AND profile_directory = ?
  `).run(now, authuserIndex, profileDir);
}
