import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import ts from 'typescript';

const DEFAULT = 'Marka.1453!';
const path = new URL('../src/lib/server/asistan-access.ts', import.meta.url);
const require = createRequire(import.meta.url);
function setup(t) {
  assert.ok(existsSync(path), 'Asistan erişim modülü gerekli');
  const code = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const access = {};
  new Function('exports', 'require', code)(access, name => name === 'server-only' ? {} : require(name));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE projects(id TEXT PRIMARY KEY, name TEXT, brand_json TEXT);
    INSERT INTO projects VALUES ('a','A','private'),('b','B','private'),('c','C','private');`);
  access.migrateAssistantAccess(db);
  access.migrateAssistantAccess(db);
  db.exec(`INSERT INTO assistant_users(id,email) VALUES ('u','u@example.org'),('v','v@example.org');
    INSERT INTO assistant_memberships(user_id,project_id) VALUES ('u','a'),('u','b'),('v','b'),('v','c');`);
  return {db, access};
}

test('Access is opt-in per project; removing a shared brand does not affect other memberships', t => {
  const {db, access} = setup(t);
  const list = id => access.listAssistantBrands(db,id);
  assert.deepEqual(list('u'), []);
  db.exec(`INSERT INTO assistant_settings(project_id,enabled) VALUES ('a',1),('b',1),('c',1)`);
  assert.deepEqual(list('u'), [{id:'a',name:'A'}, {id:'b',name:'B'}]);
  assert.throws(() => access.requireAssistantBrand(db,'u','c'));
  assert.equal(access.requireAssistantBrand(db,'v','b').id,'b');
  db.exec(`UPDATE assistant_memberships SET enabled=0 WHERE user_id='u' AND project_id='b'`);
  assert.throws(() => access.requireAssistantBrand(db,'u','b'));
  assert.deepEqual(list('u'), [{id:'a',name:'A'}]);
  assert.equal(list('v').length,2);
  db.exec(`UPDATE assistant_settings SET enabled=0 WHERE project_id='b'`);
  assert.throws(() => access.requireAssistantBrand(db,'v','b'));
  db.exec(`UPDATE assistant_users SET enabled=0 WHERE id='v'`);
  assert.deepEqual(list('v'), []);
  assert.throws(() => access.requireAssistantBrand(db,'v','c'));
  assert.deepEqual(list('missing'), []);
});

test('Brand login uses the registered brand name and the default password, with or without an e-mail', async t => {
  const {db,access} = setup(t);
  const now = Date.now();
  db.exec(`UPDATE projects SET name='Atölye Hanem' WHERE id='a'; UPDATE projects SET name='Karton Lab' WHERE id='b';`);
  // Assistant closed: brand login refused even with the default password.
  assert.equal(await access.loginAssistant(db,'Atölye Hanem',DEFAULT,now),null);
  db.exec(`INSERT INTO assistant_settings(project_id,enabled) VALUES ('a',1),('b',1)`);
  for (const name of ['Atölye Hanem','atölye hanem','ATOLYE HANEM','  atolye   hanem ']) {
    const session = await access.loginAssistant(db,name,DEFAULT,now);
    assert.ok(session, name);
    const user = access.assistantSessionUser(db,session,now);
    assert.deepEqual(access.listAssistantBrands(db,user),[{id:'a',name:'Atölye Hanem'}]);
  }
  assert.equal(await access.loginAssistant(db,'Atölye Hanem','wrong-password',now),null);
  assert.equal(await access.loginAssistant(db,'Atölye',DEFAULT,now),null);
  // Brand accounts never appear as e-mail members and cannot reach other brands.
  assert.equal(db.prepare(`SELECT count(*) n FROM assistant_memberships WHERE user_id=?`).get(access.brandUserId('a')).n,1);
  // Custom password replaces the default and ends open sessions.
  const old = await access.loginAssistant(db,'Karton Lab',DEFAULT,now);
  await access.setBrandPassword(db,'b','kendi-sifrem');
  assert.equal(access.assistantSessionUser(db,old,now),null);
  assert.equal(await access.loginAssistant(db,'Karton Lab',DEFAULT,now),null);
  assert.ok(await access.loginAssistant(db,'karton lab','kendi-sifrem',now));
  assert.equal(access.brandLogin(db,'b').isDefault,false);
  await access.setBrandPassword(db,'b',null);
  assert.equal(access.brandLogin(db,'b').isDefault,true);
  assert.ok(await access.loginAssistant(db,'Karton Lab',DEFAULT,now));
  await assert.rejects(access.setBrandPassword(db,'b','kisa'));
  // Disabled brand login is refused.
  access.setBrandLoginEnabled(db,'a',false);
  assert.equal(await access.loginAssistant(db,'Atölye Hanem',DEFAULT,now),null);
  access.setBrandLoginEnabled(db,'a',true);
  assert.ok(await access.loginAssistant(db,'Atölye Hanem',DEFAULT,now));
  // Two brands normalising to the same name are ambiguous: nobody gets in.
  db.exec(`UPDATE projects SET name='Atolye Hanem' WHERE id='c'; INSERT INTO assistant_settings(project_id,enabled) VALUES ('c',1);`);
  assert.equal(await access.loginAssistant(db,'Atölye Hanem',DEFAULT,now),null);
});

test('Invitation, login, reset and session expiry remain isolated from other users', async t => {
  const {db,access} = setup(t);
  const password = 'example-customer-passphrase';
  const now = Date.now();
  const invite = access.issueAssistantLink(db,'u','invite',now);
  assert.equal(await access.loginAssistant(db,'u@example.org',password,now),null);
  await assert.rejects(access.redeemAssistantLink(db,invite,'short',now));
  await access.redeemAssistantLink(db,invite,password,now);
  await assert.rejects(access.redeemAssistantLink(db,invite,password,now));
  assert.throws(() => access.issueAssistantLink(db,'u','invite',now));
  assert.equal(await access.loginAssistant(db,'v@example.org',password,now),null);
  assert.equal(await access.loginAssistant(db,'u@example.org','wrong',now),null);
  const session = await access.loginAssistant(db,'U@example.org',password,now);
  assert.equal(access.assistantSessionUser(db,session,now),'u');
  assert.equal(access.assistantSessionUser(db,session,now+86_400_000),null);
  assert.equal(db.prepare('SELECT count(*) n FROM assistant_sessions WHERE token_hash=?').get(session).n,0);
  const reset = access.issueAssistantLink(db,'u','reset',now);
  const replacement = access.issueAssistantLink(db,'u','reset',now);
  await assert.rejects(access.redeemAssistantLink(db,reset,password,now));
  await assert.rejects(access.redeemAssistantLink(db,replacement,password,now+86_400_000));
  await access.redeemAssistantLink(db,replacement,password+'2',now);
  assert.equal(access.assistantSessionUser(db,session,now),null);
  assert.equal(await access.loginAssistant(db,'u@example.org',password,now),null);
  const fresh = await access.loginAssistant(db,'u@example.org',password+'2',now);
  assert.equal(access.assistantSessionUser(db,fresh,now),'u');
  access.logoutAssistant(db,fresh);
  assert.equal(access.assistantSessionUser(db,fresh,now),null);
});
