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
 assert.equal(used(s.packageView(db,'a','2026-01-05'))[1],0);
 s.reconcile(db,'a',publications,now);s.reconcile(db,'a',publications,now);
 assert.equal(used(s.packageView(db,'a','2026-01-05'))[1],1);
 assert.equal(db.prepare('SELECT count(*) n FROM assistant_publications').get().n,3);
});
const used=v=>v.items.map(i=>i.used);
const plan={name:'Örnek',start:'2026-01-01',end:'2026-12-31',from:'2026-01-01',to:'2026-01-31',limits:[5,5,0,0],opening:[1,0,0,0]};
test('TSİ day boundary, inclusive last day and expired service',()=>{assert.equal(s.dayTR('2026-01-01T22:00:00Z'),'2026-01-02');assert.equal(s.daysLeft('2026-01-01','2026-01-01'),0);assert.equal(s.daysLeft('2026-01-02','2026-01-01'),0)});
test('One verified delivery per brand, no retroactive charging, no duplicate renewals',t=>{const db=setup(t);s.savePeriod(db,'a',plan,'2026-01-02T00:00:00Z');assert.throws(()=>s.savePeriod(db,'a',plan));assert.throws(()=>s.savePeriod(db,'b',{...plan,to:'2026-02-31'}));
const record=(id,date)=>s.deliver(db,'a',id,'reel','Video',date);
record(null,'2026-01-04T15:00:00Z');record('old','2026-01-01T11:00:00Z');record('one','2026-01-04T15:00:00Z');record('one','2026-01-05T15:00:00Z');
assert.deepEqual(used(s.packageView(db,'a','2026-01-07')),[1,1,0,0]);assert.equal(s.packageView(db,'b','2026-01-07'),null);
s.savePeriod(db,'a',{...plan,from:'2026-02-01',to:'2026-02-28',opening:[0,0,0,0]},'2026-01-20T12:00:00Z');record('one','2026-02-02T11:00:00Z');record('two','2026-01-31T21:00:00Z');assert.deepEqual(used(s.packageView(db,'a','2026-02-02')),[0,1,0,0]);assert.deepEqual(used(s.packageView(db,'a','2026-01-31')),[1,1,0,0]);});

const offer={name:'Temel',start:'2026-01-01',end:'2026-12-31',from:'2026-01-01',to:'2026-01-28'};
test('Offer template: flexible lines, platform matching, one right per content, out-of-scope delivery',t=>{
 const db=setup(t);s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items},'2026-01-01T00:00:00Z');
 const v=()=>s.packageView(db,'a','2026-01-10'),by=title=>v().items.find(i=>i.title===title);
 assert.equal(v().items.length,9);assert.equal(by('Organik Takipçi Artışı').used,null);
 s.deliver(db,'a','d1','reel','Video','2026-01-05T10:00:00Z','youtube');s.deliver(db,'a','d1','reel','Video','2026-01-05T10:00:00Z','facebook');
 s.deliver(db,'a','d2','story','Hikaye','2026-01-05T10:00:00Z','facebook');
 s.deliver(db,'a','d3','post','Gönderi','2026-01-05T10:00:00Z','facebook');
 assert.equal(by('Reels / Shorts Dikey Video').used,1);assert.equal(by('Story').used,1);assert.equal(by('Instagram Gönderi').used,0);
 s.deliver(db,'a','d3','post','Gönderi','2026-01-05T10:00:00Z','instagram');s.deliver(db,'a','d3','post','Gönderi','2026-01-05T10:00:00Z','instagram');
 assert.equal(by('Instagram Gönderi').used,1,'out-of-scope delivery is claimed once by a later matching channel');
 s.deliver(db,'a','d4','pin','Pin','2026-01-05T10:00:00Z','pinterest');assert.equal(by('Pinterest Pin').used,0,'manual pin line is not auto-consumed');
});
test('Edit lines, set actual with audit trail, archive keeps history, ownership',t=>{
 const db=setup(t);const period=s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items.slice(0,2)},'2026-01-01T00:00:00Z');
 const [setup0]=s.packageView(db,'a','2026-01-10').items;
 s.setActual(db,'a',setup0.id,3,'Kurulum yapıldı');s.setActual(db,'a',setup0.id,2,'Düzeltme');
 const row=s.packageView(db,'a','2026-01-10').items[0];assert.equal(row.used,2);assert.equal(row.entries.length,2);
 assert.throws(()=>s.setActual(db,'a',setup0.id,-1,'x'));assert.throws(()=>s.setActual(db,'a',setup0.id,5,' '));assert.throws(()=>s.setActual(db,'b',setup0.id,5,'x'));
 s.updateItem(db,'a',setup0.id,{title:'Hesap kurulumu (4 kanal)',mode:'manual',platforms:['instagram','pinterest'],limit:5,group:'setup'});
 assert.deepEqual([s.packageView(db,'a','2026-01-10').items[0].title,s.packageView(db,'a','2026-01-10').items[0].limit,s.packageView(db,'a','2026-01-10').items[0].used],['Hesap kurulumu (4 kanal)',5,2]);
 assert.throws(()=>s.updateItem(db,'a',setup0.id,{title:'x',mode:'auto',limit:1}),'auto needs kind');
 assert.throws(()=>s.updateItem(db,'a',setup0.id,{title:'x',mode:'manual',platforms:['myspace'],limit:1}));
 const extra=s.addItem(db,'a',period,{title:'Ek Reels',mode:'auto',kind:'reel',platforms:['instagram'],limit:4});
 assert.throws(()=>s.addItem(db,'b',period,{title:'x',mode:'manual',limit:1}));
 s.moveItem(db,'a',extra,-1);assert.equal(s.packageView(db,'a','2026-01-10').items[1].title,'Ek Reels');
 s.archiveItem(db,'a',setup0.id);assert.equal(s.packageView(db,'a','2026-01-10').items.length,2);
 assert.equal(db.prepare('SELECT count(*) n FROM assistant_usage WHERE item_id=?').get(setup0.id).n,2);
 s.renamePeriod(db,'a',period,'Yeni ad');assert.equal(s.packageView(db,'a','2026-01-10').name,'Yeni ad');assert.throws(()=>s.renamePeriod(db,'b',period,'x'));
});
test('Legacy 4-slot periods migrate idempotently and keep usage',t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY);INSERT INTO projects VALUES('a');CREATE TABLE content_posts(id TEXT PRIMARY KEY);
 CREATE TABLE assistant_periods(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,name TEXT NOT NULL,start TEXT NOT NULL,end TEXT NOT NULL,period_start TEXT NOT NULL,period_end TEXT NOT NULL,limits_json TEXT NOT NULL,opening_json TEXT NOT NULL,cutoff TEXT NOT NULL,UNIQUE(project_id,period_start));
 CREATE TABLE assistant_usage(id TEXT PRIMARY KEY, project_id TEXT NOT NULL,period_id TEXT, delivery_id TEXT,kind INTEGER NOT NULL,amount INTEGER NOT NULL,note TEXT NOT NULL,at TEXT NOT NULL,UNIQUE(project_id,delivery_id));
 INSERT INTO assistant_periods VALUES('p','a','Eski','2026-01-01','2026-12-31','2026-01-01','2026-01-31','[5,6,7,0]','[1,0,0,0]','2026-01-01');
 INSERT INTO assistant_usage VALUES('u','a','p','x',1,1,'Video','2026-01-03T00:00:00Z');`);
 s.migrateAssistantStore(db);s.migrateAssistantStore(db);
 const v=s.packageView(db,'a','2026-01-05');
 assert.deepEqual(v.items.map(i=>[i.title,i.limit,i.used]),[['Gönderi',5,1],['Reels / Shorts',6,1],['Hikâye',7,0],['Özel içerik',0,0]]);
 assert.equal(db.prepare('SELECT count(*) n FROM assistant_period_items').get().n,4);
});
