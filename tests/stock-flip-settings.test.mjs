import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { mergePinnedSettingsRow, resolveStockRenderWithPinnedSettings } from '../src/lib/server/stock-pinned-settings.ts';

async function fixture() {
  const source = await readFile(new URL('./video-pinned-settings-merge.test.mjs', import.meta.url), 'utf8');
  const db = new DatabaseSync(':memory:');
  db.exec(source.match(/db\.exec\(`([\s\S]*?)`\);/)[1]);
  db.exec("ALTER TABLE projects ADD COLUMN brand_concept_json TEXT DEFAULT '{}'");
  if (!db.prepare('PRAGMA table_info(stock_project_settings)').all().some(c => c.name === 'flip_horizontal')) {
    db.exec('ALTER TABLE stock_project_settings ADD COLUMN flip_horizontal INTEGER NOT NULL DEFAULT 0');
  }
  db.exec("INSERT INTO projects (id, name, brand_json) VALUES ('a', 'A', '{}'), ('b', 'B', '{}'); CREATE TABLE project_outro_videos (id TEXT, project_id TEXT, created_at TEXT); CREATE TABLE project_frame_overlays (id TEXT, project_id TEXT, created_at TEXT);");
  return db;
}

async function loadRoute(db) {
  const source = await readFile(new URL('../src/app/api/projects/[projectId]/stock-videos/settings/route.ts', import.meta.url), 'utf8');
  const file = ts.createSourceFile('route.ts', source, ts.ScriptTarget.Latest, true);
  let clean = source;
  for (const statement of [...file.statements].reverse()) {
    if (ts.isImportDeclaration(statement)) clean = clean.slice(0, statement.pos) + clean.slice(statement.end);
  }
  globalThis.__flipSettings = { getDatabase: () => db, mergePinnedSettingsRow };
  const js = ts.transpileModule('const { getDatabase, mergePinnedSettingsRow } = globalThis.__flipSettings;\n' + clean, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}#${Math.random()}`);
}
const context = id => ({ params: Promise.resolve({ projectId: id }) });
const request = body => new Request('http://test/settings', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

test('pinned horizontal flip round-trips true and false, preserves omitted patches and isolates firms', async () => {
  const db = await fixture();
  try {
    mergePinnedSettingsRow(db, 'a', { flipHorizontal: true });
    assert.equal(db.prepare("SELECT flip_horizontal FROM stock_project_settings WHERE project_id='a'").get().flip_horizontal, 1);
    mergePinnedSettingsRow(db, 'a', { headlineColor: '#112233' });
    assert.equal(resolveStockRenderWithPinnedSettings(db, 'a', {}).flipHorizontal, true);
    assert.equal(resolveStockRenderWithPinnedSettings(db, 'a', { flipHorizontal: false }).flipHorizontal, false);
    assert.equal(resolveStockRenderWithPinnedSettings(db, 'a', { flipHorizontal: false, usePinnedSettings: true }).flipHorizontal, true);
    assert.equal(resolveStockRenderWithPinnedSettings(db, 'b', {}).flipHorizontal, false);
    mergePinnedSettingsRow(db, 'a', { flipHorizontal: false });
    assert.equal(resolveStockRenderWithPinnedSettings(db, 'a', { flipHorizontal: true, usePinnedSettings: true }).flipHorizontal, false);
  } finally { db.close(); }
});

test('settings GET/POST/PATCH persist flip including explicit false and retain omitted values', async () => {
  const db = await fixture();
  try {
    const route = await loadRoute(db);
    assert.equal((await route.POST(request({ flipHorizontal: true }), context('a'))).status, 200);
    assert.equal((await (await route.GET(request({}), context('a'))).json()).settings.flipHorizontal, true);
    await route.POST(request({ syncFromBrand: true }), context('a'));
    await route.PATCH(request({ captionStyle: 'glass_pill' }), context('a'));
    assert.equal((await (await route.GET(request({}), context('a'))).json()).settings.flipHorizontal, true);
    await route.PATCH(request({ flipHorizontal: false }), context('a'));
    assert.equal((await (await route.GET(request({}), context('a'))).json()).settings.flipHorizontal, false);
    await route.POST(request({ flipHorizontal: true }), context('b'));
    assert.equal((await (await route.GET(request({}), context('a'))).json()).settings.flipHorizontal, false);
  } finally { db.close(); delete globalThis.__flipSettings; }
});

test('settings rejects non-boolean flip without writing', async () => {
  const db = await fixture();
  try {
    const route = await loadRoute(db);
    for (const method of ['POST', 'PATCH']) for (const flipHorizontal of ['false', 1, null, {}, []]) {
      assert.equal((await route[method](request({ flipHorizontal }), context('a'))).status, 400);
    }
    assert.equal(db.prepare('SELECT count(*) AS n FROM stock_project_settings').get().n, 0);
  } finally { db.close(); delete globalThis.__flipSettings; }
});

test('database additive flip migration is idempotent and defaults old firms to disabled', async () => {
  const source = await readFile(new URL('../src/lib/server/database.ts', import.meta.url), 'utf8');
  const migration = source.split('\n').find(line => line.includes('ALTER TABLE stock_project_settings ADD COLUMN flip_horizontal'));
  assert.ok(migration, 'additive flip migration required');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec("CREATE TABLE stock_project_settings (project_id TEXT); INSERT INTO stock_project_settings VALUES ('old')");
    for (let i = 0; i < 2; i++) {
      const settingsColumns = db.prepare('PRAGMA table_info(stock_project_settings)').all();
      new Function('database', 'settingsColumns', migration)(db, settingsColumns);
    }
    assert.equal(db.prepare('SELECT flip_horizontal FROM stock_project_settings').get().flip_horizontal, 0);
  } finally { db.close(); }
});
