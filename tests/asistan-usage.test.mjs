import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const source=readFileSync(new URL('../src/lib/server/asistan-store.ts',import.meta.url),'utf8');
const s={};new Function('exports','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(s,n=>n==='server-only'?{}:require(n));
function setup(t){const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY);INSERT INTO projects VALUES('a'),('b');CREATE TABLE content_posts(id TEXT PRIMARY KEY,project_id TEXT, integration_id TEXT,post_type TEXT,content_type TEXT,postiz_post_id TEXT,title TEXT,status TEXT,scheduled_at TEXT,media_url TEXT);CREATE TABLE project_social_accounts(project_id TEXT,integration_id TEXT,identifier TEXT,name TEXT,profile TEXT,disabled INTEGER,service TEXT, UNIQUE(project_id,integration_id));`);s.migrateAssistantStore(db);s.migrateAssistantStore(db);return db;}
test('One content on multiple channels, failed or mismatched renditions and retried sync',t=>{
 const db=setup(t);s.savePeriod(db,'a',plan,'2026-01-02T00:00:00Z');
 const publications=['instagram','facebook','youtube'].map((platform,i)=>{
 db.prepare(`INSERT INTO project_social_accounts VALUES ('a',?,?,?, '',0,'openpost')`).run('a'+i,platform,platform);
 db.prepare(`INSERT INTO content_posts VALUES (?,'a',?,'reel','video',?,'Video','scheduled',NULL,'','same')`).run('p'+i,'a'+i,'id'+i);
 return {id:'id'+i,status:'published',actual_run_at:'2026-01-04T15:00:00Z',renditions:[{platform,social_account_id:'a'+i,status:'published'}]};});
 const now='2026-01-05T00:00:00Z';
 s.reconcile(db,'a',[{...publications[0],status:'failed'},{...publications[1],renditions:publications[0].renditions}],now);
 assert.equal(s.packageView(db,'a','2026-01-05').used[1],0);
 s.reconcile(db,'a',publications,now);s.reconcile(db,'a',publications,now);
 assert.equal(s.packageView(db,'a','2026-01-05').used[1],1);
 assert.equal(db.prepare('SELECT count(*) n FROM assistant_publications').get().n,3);
});
const plan={name:'Örnek',start:'2026-01-01',end:'2026-12-31',from:'2026-01-01',to:'2026-01-31',limits:[5,5,0,0],opening:[1,0,0,0]};
test('TSİ day boundary, inclusive last day and expired service',()=>{assert.equal(s.dayTR('2026-01-01T22:00:00Z'),'2026-01-02');assert.equal(s.daysLeft('2026-01-01','2026-01-01'),0);assert.equal(s.daysLeft('2026-01-02','2026-01-01'),0)});
test('One verified delivery per brand, no retroactive charging, no duplicate renewals',t=>{const db=setup(t);s.savePeriod(db,'a',plan,'2026-01-02T00:00:00Z');assert.throws(()=>s.savePeriod(db,'a',plan));assert.throws(()=>s.savePeriod(db,'b',{...plan,to:'2026-02-31'}));
const record=(id,date)=>s.deliver(db,'a',id,'reel','Video',date);
record(null,'2026-01-04T15:00:00Z');record('old','2026-01-01T11:00:00Z');record('one','2026-01-04T15:00:00Z');record('one','2026-01-05T15:00:00Z');
assert.deepEqual(s.packageView(db,'a','2026-01-07').used,[1,1,0,0]);assert.equal(s.packageView(db,'b','2026-01-07'),null);
s.savePeriod(db,'a',{...plan,from:'2026-02-01',to:'2026-02-28',opening:[0,0,0,0]},'2026-01-20T12:00:00Z');record('one','2026-02-02T11:00:00Z');record('two','2026-01-31T21:00:00Z');assert.deepEqual(s.packageView(db,'a','2026-02-02').used,[0,1,0,0]);assert.deepEqual(s.packageView(db,'a','2026-01-31').used,[1,1,0,0]);});
