import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export function migrateAssistantAccess(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS assistant_users (
      id TEXT PRIMARY KEY NOT NULL,
      email TEXT NOT NULL COLLATE NOCASE UNIQUE,
      password_hash TEXT,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS assistant_links (
      user_id TEXT PRIMARY KEY NOT NULL REFERENCES assistant_users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK(kind IN ('invite','reset')),
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assistant_sessions (
      token_hash TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL REFERENCES assistant_users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_assistant_sessions_user ON assistant_sessions(user_id);
    CREATE TABLE IF NOT EXISTS assistant_settings (
      project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1))
    );
    CREATE TABLE IF NOT EXISTS assistant_memberships (
      user_id TEXT NOT NULL REFERENCES assistant_users(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(user_id, project_id)
    );
    CREATE INDEX IF NOT EXISTS idx_assistant_memberships_project ON assistant_memberships(project_id);
    CREATE TABLE IF NOT EXISTS assistant_message_access(
      user_id TEXT NOT NULL, project_id TEXT NOT NULL, PRIMARY KEY(user_id,project_id),
      FOREIGN KEY(user_id,project_id) REFERENCES assistant_memberships(user_id,project_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS assistant_brand_logins (
      project_id TEXT PRIMARY KEY NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
      password_hash TEXT
    );
  `);
  if (!db.prepare("PRAGMA table_info(assistant_settings)").all().some(col => (col as { name: string }).name === "messages"))
    db.exec("ALTER TABLE assistant_settings ADD COLUMN messages INTEGER NOT NULL DEFAULT 0 CHECK(messages IN (0,1))");
}

// Brand login: username = the brand name as registered in the system; password defaults to this value
// until an admin sets a brand-specific one. Works whether or not the brand has an e-mail on file.
// Only the SHA-256 of the default password is kept in source; ASSISTANT_DEFAULT_PASSWORD overrides it.
const defaultBrandDigest = process.env.ASSISTANT_DEFAULT_PASSWORD
  ? createHash("sha256").update(process.env.ASSISTANT_DEFAULT_PASSWORD).digest()
  : Buffer.from("440cd7401c8357df4e2c53e2a69a456214b3d0d15b410f3d89a2cabce949292c", "hex");
export const brandUserId = (projectId: string) => `brand:${projectId}`;
const fold: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };
export function normalizeBrandName(value: string) {
  return value.normalize("NFC").toLocaleLowerCase("tr").replace(/[çğıöşüâîû]/g, c => fold[c])
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
}

export function brandLogin(db: DatabaseSync, projectId: string) {
  const row = db.prepare(`SELECT p.name, COALESCE(b.enabled,1) enabled, b.password_hash FROM projects p
    LEFT JOIN assistant_brand_logins b ON b.project_id=p.id WHERE p.id=?`).get(projectId) as
    { name: string; enabled: number; password_hash: string | null } | undefined;
  if (!row) throw new Error("Marka bulunamadı.");
  return { username: row.name, enabled: Boolean(row.enabled), isDefault: !row.password_hash };
}

function ensureBrandUser(db: DatabaseSync, projectId: string, enabled: boolean) {
  const id = brandUserId(projectId);
  db.prepare("INSERT INTO assistant_users(id,email,enabled) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET enabled=excluded.enabled")
    .run(id, `marka:${projectId}`, Number(enabled));
  db.prepare("INSERT INTO assistant_memberships(user_id,project_id) VALUES(?,?) ON CONFLICT(user_id,project_id) DO UPDATE SET enabled=1")
    .run(id, projectId);
  if (!enabled) db.prepare("DELETE FROM assistant_sessions WHERE user_id=?").run(id);
}

export function setBrandLoginEnabled(db: DatabaseSync, projectId: string, enabled: boolean) {
  db.prepare(`INSERT INTO assistant_brand_logins(project_id,enabled) VALUES(?,?)
    ON CONFLICT(project_id) DO UPDATE SET enabled=excluded.enabled`).run(projectId, Number(enabled));
  ensureBrandUser(db, projectId, enabled);
}

/** null restores the default password. Every open brand session ends. */
export async function setBrandPassword(db: DatabaseSync, projectId: string, password: string | null) {
  let stored: string | null = null;
  if (password !== null) {
    if (password.length < 8 || password.length > 256) throw new Error("Şifre 8–256 karakter olmalı.");
    const salt = randomBytes(16).toString("hex");
    stored = `${salt}:${(await derive(password, salt)).toString("hex")}`;
  }
  db.prepare(`INSERT INTO assistant_brand_logins(project_id,password_hash) VALUES(?,?)
    ON CONFLICT(project_id) DO UPDATE SET password_hash=excluded.password_hash`).run(projectId, stored);
  db.prepare("DELETE FROM assistant_sessions WHERE user_id=?").run(brandUserId(projectId));
}

async function brandLoginSession(db: DatabaseSync, name: string, password: string, now: number) {
  const wanted = normalizeBrandName(name);
  const candidates = (db.prepare(`SELECT p.id, p.name, COALESCE(b.enabled,1) login, b.password_hash FROM projects p
    JOIN assistant_settings s ON s.project_id=p.id AND s.enabled=1
    LEFT JOIN assistant_brand_logins b ON b.project_id=p.id`).all() as
    { id: string; name: string; login: number; password_hash: string | null }[])
    .filter(row => wanted && normalizeBrandName(row.name) === wanted);
  const brand = candidates.length === 1 && candidates[0].login ? candidates[0] : undefined;
  // Always run one scrypt so timing does not reveal brand names or whether the default is in use.
  const [salt, hash] = brand?.password_hash?.split(":") ?? ["0".repeat(32), "0".repeat(64)];
  const candidate = await derive(password, salt);
  const ok = brand?.password_hash
    ? timingSafeEqual(Buffer.from(hash, "hex"), candidate)
    : Boolean(brand) && timingSafeEqual(createHash("sha256").update(password).digest(), defaultBrandDigest);
  if (!brand || !ok) return null;
  ensureBrandUser(db, brand.id, true);
  const session = issueToken();
  db.prepare("DELETE FROM assistant_sessions WHERE expires_at<=?").run(now);
  db.prepare("INSERT INTO assistant_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)")
    .run(digest(session), brandUserId(brand.id), now + assistantSessionSeconds * 1000);
  return session;
}

// Only call with the user id from a validated customer session, never a request parameter.
const visibleBrands = `SELECT p.id, p.name FROM assistant_memberships m
  JOIN assistant_users u ON u.id=m.user_id AND u.enabled=1
  JOIN assistant_settings s ON s.project_id=m.project_id AND s.enabled=1
  JOIN projects p ON p.id=m.project_id
  WHERE m.user_id=? AND m.enabled=1`;

type Brand = { id: string; name: string };

export function listAssistantBrands(db: DatabaseSync, userId: string): Brand[] {
  const rows = db.prepare(`${visibleBrands} ORDER BY p.name COLLATE NOCASE, p.id`).all(userId) as Brand[];
  return rows.map(({ id, name }) => ({ id, name }));
}

export function requireAssistantBrand(db: DatabaseSync, userId: string, projectId: string): Brand {
  const row = db.prepare(`${visibleBrands} AND p.id=?`).get(userId, projectId) as Brand | undefined;
  if (!row) throw new Error("Bu markaya erişim yok.");
  return { id: row.id, name: row.name };
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const issueToken = () => randomBytes(32).toString("base64url");
export const assistantSessionSeconds = 12 * 60 * 60;

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

// Admin only. A second link invalidates the first without ending the current session.
export function issueAssistantLink(db: DatabaseSync, userId: string, kind: "invite" | "reset", now = Date.now()) {
  const token = issueToken();
  const ttl = kind === "invite" ? 86400000 : 1800000;
  const result = db.prepare(`INSERT INTO assistant_links(user_id,token_hash,kind,expires_at)
    SELECT id,?,?,? FROM assistant_users WHERE id=? AND enabled=1
      AND (password_hash IS NULL) = ?
    ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash, kind=excluded.kind, expires_at=excluded.expires_at`)
    .run(digest(token), kind, now + ttl, userId, Number(kind === "invite"));
  if (!result.changes) throw new Error("Kullanıcı için bu bağlantı oluşturulamadı.");
  return token;
}

export async function redeemAssistantLink(db: DatabaseSync, token: string, password: string, now = Date.now()) {
  if (password.length < 12 || password.length > 256) throw new Error("Şifre 12–256 karakter olmalı.");
  const key = digest(token);
  const invalid = () => new Error("Bağlantı geçersiz veya süresi dolmuş.");
  if (!db.prepare("SELECT 1 FROM assistant_links WHERE token_hash=? AND expires_at>?").get(key, now)) throw invalid();
  const salt = randomBytes(16).toString("hex");
  const hash = (await derive(password, salt)).toString("hex");
  // No await inside the transaction. Only one concurrent redemption can consume a link.
  db.exec("BEGIN IMMEDIATE");
  try {
    const link = db.prepare("DELETE FROM assistant_links WHERE token_hash=? AND expires_at>? RETURNING user_id")
      .get(key, now) as { user_id: string } | undefined;
    if (!link || !db.prepare("UPDATE assistant_users SET password_hash=? WHERE id=? AND enabled=1")
      .run(`${salt}:${hash}`, link.user_id).changes) throw invalid();
    db.prepare("DELETE FROM assistant_sessions WHERE user_id=?").run(link.user_id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** `login` is a brand name (as registered) or, for invited users, an e-mail address. */
export async function loginAssistant(db: DatabaseSync, login: string, password: string, now = Date.now()) {
  if (password.length > 256 || login.length > 254) return null;
  if (!login.includes("@")) return brandLoginSession(db, login, password, now);
  const email = login;
  const user = db.prepare("SELECT id,password_hash FROM assistant_users WHERE enabled=1 AND email=?")
    .get(email.trim()) as { id: string; password_hash: string | null } | undefined;
  const [salt, hash] = user?.password_hash?.split(":") ?? ["0".repeat(32), "0".repeat(64)];
  const candidate = await derive(password, salt);
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== candidate.length || !timingSafeEqual(expected, candidate) || !user?.password_hash) return null;
  const session = issueToken();
  db.prepare("DELETE FROM assistant_sessions WHERE expires_at<=?").run(now);
  const result = db.prepare(`INSERT INTO assistant_sessions(token_hash,user_id,expires_at)
    SELECT ?, id, ? FROM assistant_users WHERE id=? AND enabled=1 AND password_hash=?`)
    .run(digest(session), now + assistantSessionSeconds * 1000, user.id, user.password_hash);
  return result.changes ? session : null;
}

export function assistantSessionUser(db: DatabaseSync, token: string, now = Date.now()) {
  const session = db.prepare(`SELECT s.user_id FROM assistant_sessions s JOIN assistant_users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at>? AND u.enabled=1`).get(digest(token), now);
  return typeof session?.user_id === "string" ? session.user_id : null;
}

export function logoutAssistant(db: DatabaseSync, token: string) {
  db.prepare("DELETE FROM assistant_sessions WHERE token_hash=?").run(digest(token));
}
