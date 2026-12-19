import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

// Canlı OpenPost hesap testi. Varsayılan olarak çalışmaz; secret repoya gömülmez.
// Çalıştırmak için: OPENPOST_LIVE=1 OPENPOST_API_KEY=*** [OPENPOST_WORKSPACE_ID=...] node --test tests/openpost-standalone.test.mjs
const LIVE = process.env.OPENPOST_LIVE === "1" && Boolean(process.env.OPENPOST_API_KEY);
const BASE_URL = (process.env.OPENPOST_BASE_URL || "https://sm.atolyehanem.com").replace(/\/+$/, "");

test("secrets AES-GCM şifreleme formatı gidiş-dönüş çalışır", () => {
  const encKey = crypto.createHash("sha256").update(crypto.randomBytes(32)).digest();
  const plain = "test-value-not-a-secret";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encKey, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const decipher = crypto.createDecipheriv("aes-256-gcm", encKey, iv);
  decipher.setAuthTag(cipher.getAuthTag());
  assert.equal(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8"), plain);
});

test("canlı OpenPost hesapları YouTube ve Facebook içerir", { skip: !LIVE && "OPENPOST_LIVE=1 ve OPENPOST_API_KEY gerekli" }, async () => {
  const workspaceId = process.env.OPENPOST_WORKSPACE_ID || "451b4a2b-a35e-443f-8627-7e3509b00199";
  const res = await fetch(`${BASE_URL}/api/v1/accounts?workspace_id=${encodeURIComponent(workspaceId)}`, {
    headers: { Authorization: `Bearer ${process.env.OPENPOST_API_KEY}`, Accept: "application/json" },
  });
  assert.equal(res.status, 200, "OpenPost API 200 dönmeli");
  const accounts = await res.json();
  assert.ok(Array.isArray(accounts));
  assert.ok(accounts.some((a) => a.platform === "youtube"), "YouTube hesabı olmalı");
  assert.ok(accounts.some((a) => a.platform === "facebook"), "Facebook hesabı olmalı");
});
