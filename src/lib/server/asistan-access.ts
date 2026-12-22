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
  `);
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

export async function loginAssistant(db: DatabaseSync, email: string, password: string, now = Date.now()) {
  if (password.length > 256) return null;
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
