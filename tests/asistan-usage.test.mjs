import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const source=readFileSync(new URL('../src/lib/server/asistan-store.ts',import.meta.url),'utf8');
const s={};new Function('exports','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(s,n=>n==='server-only'?{}:require(n));
function setup(t){const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY);INSERT INTO projects VALUES('a'),('b');CREATE TABLE content_posts(id TEXT PRIMARY KEY,project_id TEXT, integration_id TEXT,post_type TEXT,content_type TEXT,postiz_post_id TEXT,title TEXT,status TEXT,scheduled_at TEXT,media_url TEXT,source_media_url TEXT);CREATE TABLE project_social_accounts(project_id TEXT,integration_id TEXT,identifier TEXT,name TEXT,profile TEXT,disabled INTEGER,service TEXT, UNIQUE(project_id,integration_id));`);s.migrateAssistantStore(db);s.migrateAssistantStore(db);return db;}
test('One content on multiple channels, failed or mismatched renditions and retried sync',t=>{
 const db=setup(t);s.savePeriod(db,'a',plan);
 const publications=['instagram','facebook','youtube'].map((platform,i)=>{
 db.prepare(`INSERT INTO project_social_accounts VALUES ('a',?,?,?, '',0,'openpost')`).run('a'+i,platform,platform);
 db.prepare(`INSERT INTO content_posts VALUES (?,'a',?,'reel','video',?,'Video','scheduled',NULL,'','same',NULL)`).run('p'+i,'a'+i,'id'+i);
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
test('One verified delivery per brand, no retroactive charging, no duplicate renewals',t=>{const db=setup(t);s.savePeriod(db,'a',plan);assert.throws(()=>s.savePeriod(db,'a',plan));assert.throws(()=>s.savePeriod(db,'b',{...plan,to:'2026-02-31'}));
const record=(id,date)=>s.deliver(db,'a',id,'reel','Video',date);
record(null,'2026-01-04T15:00:00Z');record('old','2026-01-01T11:00:00Z');record('one','2026-01-04T15:00:00Z');record('one','2026-01-05T15:00:00Z');
assert.deepEqual(used(s.packageView(db,'a','2026-01-07')),[1,2,0,0],'counts from the first package day, not from save time');assert.equal(s.packageView(db,'b','2026-01-07'),null);
s.savePeriod(db,'a',{...plan,from:'2026-02-01',to:'2026-02-28',opening:[0,0,0,0]});record('one','2026-02-02T11:00:00Z');record('two','2026-01-31T21:00:00Z');assert.deepEqual(used(s.packageView(db,'a','2026-02-02')),[0,1,0,0]);assert.deepEqual(used(s.packageView(db,'a','2026-01-31')),[1,2,0,0]);});

const offer={name:'Temel',start:'2026-01-01',end:'2026-12-31',from:'2026-01-01',to:'2026-01-28'};
test('Offer template: flexible lines, platform matching, one right per content, out-of-scope delivery',t=>{
 const db=setup(t);s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items});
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
 const db=setup(t);const period=s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items.slice(0,2)});
 const [setup0]=s.packageView(db,'a','2026-01-10').items;
 s.setActual(db,'a',setup0.id,3,'Kurulum yapıldı');s.setActual(db,'a',setup0.id,2,'Düzeltme');
 const row=s.packageView(db,'a','2026-01-10').items[0];assert.equal(row.used,2);assert.equal(row.entries.length,2);
 assert.throws(()=>s.setActual(db,'a',setup0.id,-1,'x'));assert.throws(()=>s.setActual(db,'b',setup0.id,5,'x'));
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
test('Quick +/- without a note writes an automatic audit note',t=>{
 const db=setup(t);s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items.slice(0,1)});
 const it=()=>s.packageView(db,'a','2026-01-10').items[0];
 s.setActual(db,'a',it().id,1,'');s.setActual(db,'a',it().id,3,'  ');s.setActual(db,'a',it().id,2,'');
 assert.equal(it().used,2);
 assert.deepEqual(it().entries.map(e=>e.title).sort(),['Yönetici düzeltmesi · Panelden +1','Yönetici düzeltmesi · Panelden +2','Yönetici düzeltmesi · Panelden −1'].sort());
 assert.throws(()=>s.setActual(db,'a',it().id,-1,''));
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

test('Auto-fill from stored publications: legacy posts without delivery id, one right per source media, idempotent',t=>{
 const db=setup(t);
 const acc=[['ig','instagram'],['fb','facebook'],['yt','youtube']];
 for(const [id,pf] of acc)db.prepare(`INSERT INTO project_social_accounts VALUES ('a',?,?,?, '',0,'openpost')`).run(id,pf,pf);
 let n=0;const pub=(acc,type,format,src,at,media=src)=>{const id='p'+(++n);db.prepare(`INSERT INTO content_posts VALUES (?,'a',?,?,?,?,'İçerik','published',NULL,?,?,NULL)`).run(id,acc,type,format,'r'+n,media,src);db.prepare(`INSERT INTO assistant_publications VALUES ('a',?,?,?,'published',?,NULL)`).run(id,'r'+n,acc,at)};
 // Same reel on 3 channels (YouTube copy has its own uploaded media url but the same source), before the package was saved.
 for(const a of ['ig','fb'])pub(a,'reel','video','https://src/v1','2026-01-01T09:00:00Z');pub('yt','reel','video','https://src/v1','2026-01-01T09:05:00Z','https://cdn/yt-copy');
 pub('ig','post','image','','2026-01-02T09:00:00Z','https://cdn/i1');pub('fb','post','image','','2026-01-02T09:00:00Z','https://cdn/i1');
 pub('ig','reel','video','https://src/v2','2026-01-03T09:00:00Z');
 pub('ig','reel','video','https://src/v0','2025-12-31T20:00:00Z'); // before the period (TRT 23:00) → not counted
 s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items});
 const by=title=>s.packageView(db,'a','2026-01-10').items.find(i=>i.title===title).used;
 assert.equal(by('Reels / Shorts Dikey Video'),2);assert.equal(by('Instagram Gönderi'),1);assert.equal(by('Story'),0);
 assert.equal(by('Sosyal Medya Hesap Kurulumu'),3,'IG+FB+YT connected, Pinterest not');
 s.recount(db,'a');s.recount(db,'a');s.reconcile(db,'a',[],'2026-01-10T00:00:00Z');
 assert.equal(by('Reels / Shorts Dikey Video'),2);assert.equal(by('Instagram Gönderi'),1);
 assert.equal(db.prepare('SELECT count(*) n FROM assistant_usage WHERE delivery_id IS NOT NULL').get().n,4);
});
test('Editing or archiving a line re-assigns automatic counts; adding a line later fills it',t=>{
 const db=setup(t);db.prepare(`INSERT INTO project_social_accounts VALUES ('a','ig','instagram','instagram','',0,'openpost')`).run();
 db.prepare(`INSERT INTO content_posts VALUES ('p1','a','ig','story','image','r1','Hikâye','published',NULL,'m1','',NULL)`).run();
 db.prepare(`INSERT INTO assistant_publications VALUES ('a','p1','r1','ig','published','2026-01-03T09:00:00Z',NULL)`).run();
 const period=s.savePeriod(db,'a',{...offer,items:[{title:'Gönderi',mode:'auto',kind:'post',platforms:['instagram'],limit:8}]});
 assert.equal(db.prepare('SELECT count(*) n FROM assistant_usage WHERE item_id IS NULL').get().n,1,'story recorded but no line yet');
 const story=s.addItem(db,'a',period,{title:'Story',mode:'auto',kind:'story',platforms:['instagram'],limit:20});
 const v=()=>s.packageView(db,'a','2026-01-10').items;
 assert.deepEqual(v().map(i=>i.used),[0,1]);
 s.updateItem(db,'a',story,{title:'Story',mode:'auto',kind:'story',platforms:['facebook'],limit:20});assert.deepEqual(v().map(i=>i.used),[0,0],'instagram story no longer matches');
 s.updateItem(db,'a',story,{title:'Story',mode:'auto',kind:'story',platforms:[],limit:20});assert.deepEqual(v().map(i=>i.used),[0,1],'empty channel list accepts all');
 const second=s.addItem(db,'a',period,{title:'Story 2',mode:'auto',kind:'story',platforms:['instagram'],limit:5});
 s.archiveItem(db,'a',story);assert.deepEqual(v().map(i=>i.used),[0,1],'count moves to the remaining matching line');assert.equal(v()[1].id,second);
});
test('Accounts mode counts connected channels and still accepts corrections',t=>{
 const db=setup(t);for(const [id,pf,off] of [['ig','instagram',0],['fb','facebook',1],['pi','pinterest',0]])db.prepare(`INSERT INTO project_social_accounts VALUES ('a',?,?,?, '',?,'openpost')`).run(id,pf,pf,off);
 s.savePeriod(db,'a',{...offer,items:[{title:'Kurulum',mode:'accounts',platforms:['instagram','facebook','youtube','pinterest'],limit:4}]});
 const it=()=>s.packageView(db,'a','2026-01-10').items[0];
 assert.equal(it().used,2,'disabled facebook is not counted');assert.equal(it().kind,null);
 s.setActual(db,'a',it().id,4,'YouTube ve Facebook elle kuruldu');assert.equal(it().used,4);
});
test('Period cutoff is the first package day in Türkiye time',()=>{assert.equal(s.periodStart('2026-12-21'),'2026-12-20T21:00:00.000Z')});
test('Content first published before the period and re-published inside it counts once in the period',t=>{
 const db=setup(t);db.prepare(`INSERT INTO project_social_accounts VALUES ('a','ig','instagram','instagram','',0,'openpost')`).run();
 for(const [id,at] of [['p1','2025-12-30T09:00:00Z'],['p2','2026-01-04T09:00:00Z'],['p3','2026-01-04T09:01:00Z']]){db.prepare(`INSERT INTO content_posts VALUES (?,'a','ig','post','image',?,'Görsel','published',NULL,?,'/api/assets/x',NULL)`).run(id,'r'+id,'m'+id);db.prepare(`INSERT INTO assistant_publications VALUES ('a',?,?,'ig','published',?,NULL)`).run(id,'r'+id,at)}
 s.savePeriod(db,'a',{...offer,items:[{title:'Gönderi',mode:'auto',kind:'post',platforms:['instagram'],limit:8}]});
 assert.equal(s.packageView(db,'a','2026-01-10').items[0].used,1);s.recount(db,'a');assert.equal(s.packageView(db,'a','2026-01-10').items[0].used,1);
});

test('Editing package dates re-counts automatic content for the new window and keeps manual entries',t=>{
 const db=setup(t);s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items});
 const v=()=>s.packageView(db,'a','2026-01-20'),by=title=>v().items.find(i=>i.title===title);
 db.prepare(`INSERT INTO project_social_accounts VALUES ('a','ig','instagram','ig','',0,'openpost')`).run();
 const pub=(id,at)=>{db.prepare(`INSERT INTO content_posts VALUES (?,'a','ig','reel','video',?,'Video','published',NULL,?,'',NULL)`).run(id,'r'+id,'m'+id);db.prepare(`INSERT INTO assistant_publications VALUES ('a',?,?,'ig','published',?,'')`).run(id,'r'+id,at)};
 pub('early','2025-12-30T10:00:00Z');pub('inside','2026-01-05T10:00:00Z');s.recount(db,'a');
 const reels=s.defaultTemplate.items.find(i=>i.kind==='reel').title,manual=v().items.find(i=>i.mode==='manual');
 assert.equal(by(reels).used,1);s.setActual(db,'a',manual.id,1,'');
 const period=v().id;
 assert.throws(()=>s.setPeriodDates(db,'a',period,{start:'2026-01-01',end:'2026-12-31',from:'2026-01-10',to:'2026-01-05'}));
 s.setPeriodDates(db,'a',period,{start:'2025-12-01',end:'2026-12-31',from:'2025-12-28',to:'2026-01-24'});
 assert.equal(v().from,'2025-12-28');assert.equal(by(reels).used,2,'earlier content now inside the package');assert.equal(by(manual.title).used,1,'manual entry kept');
 s.setPeriodDates(db,'a',period,{start:'2025-12-01',end:'2026-12-31',from:'2026-01-06',to:'2026-01-24'});
 assert.equal(by(reels).used,0,'content before the new start is released');
});
test('Follower target keeps its baseline on edits and accepts a manual baseline',t=>{
 const db=setup(t);s.savePeriod(db,'a',{...offer,items:s.defaultTemplate.items});
 const item=()=>s.packageView(db,'a','2026-01-10').items.find(i=>i.mode==='target');
 assert.equal(item().baseline,null);s.setBaseline(db,'a',item().id,0);assert.equal(item().baseline,0,'0 is a real baseline (account opened this month)');
 s.setBaseline(db,'a',item().id,49);assert.equal(item().baseline,49);
 const {id,...rest}=item();s.updateItem(db,'a',id,{...rest,title:'Takipçi Artışı'});assert.equal(item().baseline,49);
 s.updateItem(db,'a',id,{...rest,mode:'manual'});assert.equal(s.packageView(db,'a','2026-01-10').items.find(i=>i.id===id).baseline,null,'mode change clears baseline');
 assert.throws(()=>s.setBaseline(db,'a',id,-1));
 const other=s.packageView(db,'a','2026-01-10').items.find(i=>i.mode!=='target');assert.throws(()=>s.setBaseline(db,'a',other.id,5));
});
