import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const studio = fs.readFileSync(new URL("../src/features/publishing/publishing-studio.tsx", import.meta.url), "utf8");
const plan = studio.slice(studio.indexOf("const accPosts ="), studio.indexOf("{deleteTarget && ("));
const editor = plan.slice(plan.indexOf("{editingPost && ("));

test("row and clock open the same editor without an extra scheduling dialog", () => {
  assert.equal(plan.match(/role="dialog"/g)?.length, 1);
  assert.equal(plan.match(/<form\b/g)?.length, 1);
  assert.match(plan, /openEditor\(post\)/);
  assert.match(plan, /openEditor\(post, true\)/);
  assert.match(editor, /Gönderi Detayı &amp; Düzenleme/);
  assert.match(editor, /editingPost.previewUrl/);
});

test("queue action is explicit and independent of the content submit button", () => {
  assert.match(editor, /<form onSubmit=\{handleSaveEdit\}>/);
  assert.match(editor, /<button[^>]*type="button"[^>]*data-plan-action/);
  assert.match(editor, /savePlan\(editingPost,/);
  assert.match(editor, /Değişiklikleri Kaydet/);
  assert.match(editor, /Türkiye saati/);
});
