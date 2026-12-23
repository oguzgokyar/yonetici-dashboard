import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';

export function migrateAssistantStore(db:DatabaseSync){
 if (!db.prepare('PRAGMA table_info(content_posts)').all().some(col=>col.name==='delivery_id')) db.exec('ALTER TABLE content_posts ADD COLUMN delivery_id TEXT');
 db.exec(`
 CREATE TABLE IF NOT EXISTS assistant_periods(
 id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 name TEXT NOT NULL,start TEXT NOT NULL,end TEXT NOT NULL,period_start TEXT NOT NULL,period_end TEXT NOT NULL,
 limits_json TEXT NOT NULL,opening_json TEXT NOT NULL,cutoff TEXT NOT NULL,UNIQUE(project_id,period_start));
 CREATE TABLE IF NOT EXISTS assistant_usage(
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 period_id TEXT REFERENCES assistant_periods(id) ON DELETE CASCADE, delivery_id TEXT,kind INTEGER NOT NULL,
 amount INTEGER NOT NULL,note TEXT NOT NULL,at TEXT NOT NULL,UNIQUE(project_id,delivery_id));
 CREATE TABLE IF NOT EXISTS assistant_sources(
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,platform TEXT NOT NULL,account_id TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending',checked_at TEXT, PRIMARY KEY(project_id,platform),
 FOREIGN KEY(project_id,account_id) REFERENCES project_social_accounts(project_id,integration_id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS assistant_daily_metrics(
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,account_id TEXT NOT NULL,day TEXT NOT NULL,days INTEGER NOT NULL,
 payload TEXT NOT NULL, PRIMARY KEY(project_id,account_id,day,days));
 CREATE TABLE IF NOT EXISTS assistant_publications(
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, post_id TEXT NOT NULL REFERENCES content_posts(id) ON DELETE CASCADE,
 remote_id TEXT NOT NULL,account_id TEXT NOT NULL,state TEXT NOT NULL, at TEXT NOT NULL,url TEXT,PRIMARY KEY(project_id,post_id));
 CREATE TABLE IF NOT EXISTS assistant_runs(project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,checked_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS assistant_attempts(bucket TEXT PRIMARY KEY,n INTEGER NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS assistant_period_items(
 id TEXT PRIMARY KEY,period_id TEXT NOT NULL REFERENCES assistant_periods(id) ON DELETE CASCADE,position INTEGER NOT NULL,
 title TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',platforms_json TEXT NOT NULL DEFAULT '[]',mode TEXT NOT NULL,auto_kind TEXT,
 unit TEXT NOT NULL DEFAULT 'adet',grp TEXT NOT NULL DEFAULT 'content',limit_value INTEGER NOT NULL,opening INTEGER NOT NULL DEFAULT 0,
 archived INTEGER NOT NULL DEFAULT 0,legacy_index INTEGER,UNIQUE(period_id,legacy_index));
 CREATE INDEX IF NOT EXISTS assistant_period_items_period ON assistant_period_items(period_id,position);
 `);
 // Follower+subscriber total at package start for target lines; NULL = first measured package day.
 if (!db.prepare('PRAGMA table_info(assistant_period_items)').all().some(col=>col.name==='baseline')) db.exec('ALTER TABLE assistant_period_items ADD COLUMN baseline INTEGER');
 if (!db.prepare('PRAGMA table_info(assistant_usage)').all().some(col=>col.name==='item_id')) db.exec('ALTER TABLE assistant_usage ADD COLUMN item_id TEXT REFERENCES assistant_period_items(id) ON DELETE SET NULL');
 // Idempotent: periods created with the fixed 4-slot model get 4 editable lines; existing usage is linked by its old slot index.
 const periods=db.prepare('SELECT id,limits_json,opening_json FROM assistant_periods p WHERE NOT EXISTS (SELECT 1 FROM assistant_period_items i WHERE i.period_id=p.id)').all() as {id:string;limits_json:string;opening_json:string}[];
 for(const p of periods){
  let limits:number[]=[],opening:number[]=[];try{limits=JSON.parse(p.limits_json);opening=JSON.parse(p.opening_json)}catch{}
  legacy.forEach(([title,kind],i)=>db.prepare('INSERT OR IGNORE INTO assistant_period_items(id,period_id,position,title,note,platforms_json,mode,auto_kind,unit,grp,limit_value,opening,archived,legacy_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?)').run(randomUUID(),p.id,i,title,'','["instagram","facebook","youtube"]',kind?'auto':'manual',kind,'adet','content',Number(limits[i])||0,Number(opening[i])||0,i));
 }
 db.exec(`UPDATE assistant_usage SET item_id=(SELECT i.id FROM assistant_period_items i WHERE i.period_id=assistant_usage.period_id AND i.legacy_index=assistant_usage.kind) WHERE item_id IS NULL AND period_id IS NOT NULL AND kind BETWEEN 0 AND 3`);
}
const tr=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit'});
export function dayTR(when=new Date().toISOString()){return tr.format(new Date(when))}
export function daysLeft(today:string,end:string){return Math.max(0,(Date.parse(end)-Date.parse(today))/86400000)}
export const kinds=['post','reel','story','custom'];
/** Content types that OpenPost deliveries can consume automatically. 'pin' waits for Pinterest publishing. */
export const autoKinds=['post','reel','story','pin'] as const;
export const itemPlatforms=['instagram','facebook','youtube','pinterest','tiktok','linkedin'] as const;
/** auto: OpenPost deliveries · accounts: connected channels · manual: admin entry · target: measured goal. */
export const itemModes=['auto','accounts','manual','target'] as const;
export const itemGroups=['setup','content','growth'] as const;
export type ItemInput={title:string;note?:string;platforms?:string[];mode:string;kind?:string|null;unit?:string;group?:string;limit:number;opening?:number};
export type Item={id:string;title:string;note:string;platforms:string[];mode:typeof itemModes[number];kind:string|null;unit:string;group:typeof itemGroups[number];limit:number;opening:number;baseline:number|null;position:number;archived:boolean};
export type Plan={name:string;start:string;end:string;from:string;to:string;items?:ItemInput[];limits?:number[];opening?:number[]};
const legacy=[['Gönderi','post'],['Reels / Shorts','reel'],['Hikâye','story'],['Özel içerik',null]] as const;
/** Agency offer "Sosyal Medya Temel Paket" (4 weeks). Price is deliberately not part of the customer-facing model. */
export const defaultTemplate:{name:string;items:ItemInput[]}={name:'Sosyal Medya Temel Paket',items:[
 {title:'Sosyal Medya Hesap Kurulumu',note:'Instagram, Facebook, YouTube ve Pinterest hesaplarının kurulumu ve profil düzenlemesi.',platforms:['instagram','facebook','youtube','pinterest'],mode:'accounts',group:'setup',limit:4},
 {title:'Hedef Kitle ve Rakip Analizi',note:'Sosyal medyada hedef kitle ve rakip markaların incelenmesi.',platforms:[],mode:'manual',group:'setup',limit:1},
 {title:'Marka Stratejisi Planlama',note:'Marka dili, içerik başlıkları ve yayın stratejisinin belirlenmesi.',platforms:[],mode:'manual',group:'setup',limit:1},
 {title:'Reels / Shorts Dikey Video',note:'Haftada 5 dikey video. Instagram Reels, YouTube Shorts ve Facebook Reels’te yayınlanır; aynı video tüm kanallarda tek hak sayılır.',platforms:['instagram','youtube','facebook'],mode:'auto',kind:'reel',group:'content',limit:20},
 {title:'Story',note:'Haftada 5 hikâye. Instagram ve Facebook’ta yayınlanır.',platforms:['instagram','facebook'],mode:'auto',kind:'story',group:'content',limit:20},
 {title:'Instagram Gönderi',note:'Haftada 2 gönderi. Karusel tek gönderi sayılır.',platforms:['instagram'],mode:'auto',kind:'post',group:'content',limit:8},
 {title:'Pinterest Pin',note:'Haftada 5 pin.',platforms:['pinterest'],mode:'manual',kind:'pin',group:'content',limit:20},
 {title:'Organik Takipçi Artışı',note:'Hedef kitlenize uygun organik takipçi hedefi. Ölçülen artış yanında gösterilir.',platforms:['instagram'],mode:'target',unit:'takipçi',group:'growth',limit:250},
 {title:'Sosyal Medya Raporu',note:'Dönem sonu performans raporu.',platforms:[],mode:'manual',group:'growth',limit:1},
]};
function validDay(s:string){return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s}
const count=(n:unknown)=>Number.isSafeInteger(n)&&(n as number)>=0&&(n as number)<=100000;
const bad=()=>Error('Kalem bilgileri geçersiz. Ad 1–80, açıklama en fazla 300 karakter; limit 0–100000 olmalı.');
/** Validates and normalizes one package line. Throws a user-facing Turkish message. */
export function cleanItem(x:ItemInput){
 if(!x||typeof x!=='object')throw bad();
 const title=typeof x.title==='string'?x.title.trim():'',note=typeof x.note==='string'?x.note.trim():'';
 const mode=itemModes.find(m=>m===x.mode),group=itemGroups.find(g=>g===(x.group??'content'));
 const platforms=Array.isArray(x.platforms)?[...new Set(x.platforms)]:[];
 const kind=x.kind==null||x.kind===''?null:autoKinds.find(k=>k===x.kind)??undefined;
 const unit=typeof x.unit==='string'&&x.unit.trim()?x.unit.trim():'adet';
 if(!title||title.length>80||note.length>300||!mode||!group||kind===undefined||(mode==='auto'&&!kind)||unit.length>20||!platforms.every(p=>(itemPlatforms as readonly string[]).includes(p))||!count(x.limit)||!count(x.opening??0))throw bad();
 return {title,note,platforms,mode,kind:mode==='target'||mode==='accounts'?null:kind,unit,group,limit:x.limit,opening:mode==='target'?0:x.opening??0};
}
const insertItem=(db:DatabaseSync,period:string,position:number,i:ReturnType<typeof cleanItem>,legacyIndex:number|null=null)=>{const id=randomUUID();db.prepare('INSERT INTO assistant_period_items(id,period_id,position,title,note,platforms_json,mode,auto_kind,unit,grp,limit_value,opening,archived,legacy_index) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?)').run(id,period,position,i.title,i.note,JSON.stringify(i.platforms),i.mode,i.kind,i.unit,i.group,i.limit,i.opening,legacyIndex);return id};
/** Counting starts at the first package day (see periodStart), so deliveries before saving are included. */
export function savePeriod(db:DatabaseSync,project:string,p:Plan){
 if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||![p.start,p.end,p.from,p.to].every(validDay)||p.start>p.from||p.from>p.to||p.to>p.end)throw Error('Paket tarihleri ve hakları geçersiz.');
 const old=Array.isArray(p.limits)&&p.limits.length===4&&p.limits.every(count)&&Array.isArray(p.opening)&&p.opening.length===4&&p.opening.every(count);
 const items=Array.isArray(p.items)?p.items.map(cleanItem):old?null:undefined;
 if(items===undefined||(items&&(!items.length||items.length>30)))throw Error('Pakette 1–30 kalem olmalı.');
 const id=randomUUID();
 db.exec('BEGIN IMMEDIATE');
 try{
 const result=db.prepare(`INSERT INTO assistant_periods SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS
 (SELECT 1 FROM assistant_periods WHERE project_id=? AND period_start<=? AND period_end>=?)`).run(id,project,p.name.trim(),p.start,p.end,p.from,p.to,JSON.stringify(old?p.limits:[0,0,0,0]),JSON.stringify(old?p.opening:[0,0,0,0]),periodStart(p.from),project,p.to,p.from);
 if(!result.changes)throw Error('Bu tarihlerde zaten bir paket dönemi var.');
 if(items)items.forEach((item,i)=>insertItem(db,id,i,item));
 else legacy.forEach(([title,kind],i)=>insertItem(db,id,i,cleanItem({title,mode:kind?'auto':'manual',kind,limit:p.limits![i],opening:p.opening![i],platforms:['instagram','facebook','youtube']}),i));
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 recount(db,project);
 return id;
}
/** Start of a package day in Türkiye time (UTC+3, no DST). */
export const periodStart=(day:string)=>new Date(`${day}T00:00:00+03:00`).toISOString();
type ItemRow={id:string;title:string;note:string;platforms_json:string;mode:Item['mode'];auto_kind:string|null;unit:string;grp:Item['group'];limit_value:number;opening:number;baseline:number|null;position:number;archived:number};
export function periodItems(db:DatabaseSync,period:string,all=false):Item[]{
 return (db.prepare(`SELECT * FROM assistant_period_items WHERE period_id=? ${all?'':'AND archived=0'} ORDER BY position,rowid`).all(period) as unknown as ItemRow[]).map(r=>({id:r.id,title:r.title,note:r.note,platforms:JSON.parse(r.platforms_json),mode:r.mode,kind:r.auto_kind,unit:r.unit,group:r.grp,limit:r.limit_value,opening:r.opening,baseline:r.baseline??null,position:r.position,archived:!!r.archived}));
}
/** First active automatic line for this content type; a matching channel wins, an empty channel list accepts all. */
export function matchItem(items:Item[],kind:string,platform?:string|null){
 const pool=items.filter(i=>!i.archived&&i.mode==='auto'&&i.kind===kind);
 return (platform?pool.find(i=>i.platforms.includes(platform))??pool.find(i=>!i.platforms.length):pool[0])??null;
}
export function packageView(db:DatabaseSync,project:string,today=dayTR()){
 const p=db.prepare(`SELECT id,name,start,end,period_start AS 'from',period_end AS 'to' FROM assistant_periods WHERE project_id=? ORDER BY CASE WHEN period_start<=? AND period_end>=? THEN 0 WHEN period_end<? THEN 1 ELSE 2 END, abs(julianday(period_start)-julianday(?)) LIMIT 1`).get(project,today,today,today,today) as {id:string;name:string;start:string;end:string;from:string;to:string}|undefined;
 if(!p)return null;
 const entries=db.prepare(`SELECT item_id item,amount,note AS title,delivery_id IS NULL AS manual,at FROM assistant_usage WHERE project_id=? AND period_id=? AND item_id IS NOT NULL ORDER BY at DESC`).all(project,p.id) as {item:string;amount:number;title:string;manual:number;at:string}[];
 const items=periodItems(db,p.id).map(i=>({...i,used:i.mode==='target'?null as number|null:(i.mode==='accounts'?connectedCount(db,project,i.platforms):0)+i.opening+entries.filter(e=>e.item===i.id).reduce((n,e)=>n+e.amount,0),entries:entries.filter(e=>e.item===i.id).map(e=>({amount:e.amount,title:e.manual?'Yönetici düzeltmesi'+(e.title?` · ${e.title}`:''):e.title,at:e.at}))}));
 return {...p,active:p.from<=today&&today<=p.to,remaining:daysLeft(today,p.end),items};
}
function ownedItem(db:DatabaseSync,project:string,item:string){
 const row=db.prepare('SELECT i.id,i.period_id period,i.mode,i.opening,i.platforms_json FROM assistant_period_items i JOIN assistant_periods p ON p.id=i.period_id WHERE i.id=? AND p.project_id=?').get(String(item),project) as {id:string;period:string;mode:string;opening:number;platforms_json:string}|undefined;
 if(!row)throw Error('Kalem bulunamadı.');return row;
}
/** Distinct connected, enabled channels that belong to this line. */
export function connectedCount(db:DatabaseSync,project:string,platforms:string[]){
 const have=new Set((db.prepare("SELECT DISTINCT identifier p FROM project_social_accounts WHERE project_id=? AND disabled=0").all(project) as {p:string}[]).map(r=>r.p));
 return platforms.filter(p=>have.has(p)).length;
}
function usedOf(db:DatabaseSync,project:string,item:{id:string;opening:number;mode?:string;platforms_json?:string}){return (item.mode==='accounts'?connectedCount(db,project,JSON.parse(item.platforms_json||'[]')):0)+item.opening+Number(db.prepare('SELECT coalesce(sum(amount),0) n FROM assistant_usage WHERE project_id=? AND item_id=?').get(project,item.id)?.n||0)}
export function adjustUsage(db:DatabaseSync,project:string,item:string,amount:number,note:string){
 const row=ownedItem(db,project,item);
 if(row.mode==='target'||!Number.isSafeInteger(amount)||!amount||Math.abs(amount)>100000||usedOf(db,project,row)+amount<0||typeof note!=='string'||!note.trim()||note.length>220)throw Error('Geçerli bir kullanım miktarı ve açıklama gerekli.');
 db.prepare('INSERT INTO assistant_usage(id,project_id,period_id,delivery_id,kind,amount,note,at,item_id) VALUES (?,?,?,?,?,?,?,?,?)').run(randomUUID(),project,row.period,null,-1,amount,note.trim(),new Date().toISOString(),row.id);
}
/** Sets "gerçekleşen" to an exact value by writing the difference as an auditable correction. */
export function setActual(db:DatabaseSync,project:string,item:string,value:number,note:string){
 const row=ownedItem(db,project,item);
 if(!count(value))throw Error('Gerçekleşen 0 veya daha büyük bir sayı olmalı.');
 const diff=value-usedOf(db,project,row);
 if(diff)adjustUsage(db,project,item,diff,typeof note==='string'&&note.trim()?note:`Panelden ${diff>0?'+':'−'}${Math.abs(diff)}`);
}
/** Follower+subscriber total at package start for a target line (0 allowed); null returns to the first measured package day. */
export function setBaseline(db:DatabaseSync,project:string,item:string,value:number|null){
 const row=ownedItem(db,project,item);
 if(row.mode!=='target')throw Error('Başlangıç değeri yalnızca hedef kalemlerinde girilir.');
 if(value!==null&&!count(value))throw Error('Başlangıç 0 veya daha büyük bir sayı olmalı.');
 db.prepare('UPDATE assistant_period_items SET baseline=? WHERE id=?').run(value,row.id);
}
export function addItem(db:DatabaseSync,project:string,period:string,input:ItemInput){
 if(!db.prepare('SELECT 1 FROM assistant_periods WHERE id=? AND project_id=?').get(String(period),project))throw Error('Paket dönemi bulunamadı.');
 const n=Number(db.prepare('SELECT count(*) n FROM assistant_period_items WHERE period_id=? AND archived=0').get(period)?.n||0);if(n>=30)throw Error('Bir pakette en fazla 30 kalem olabilir.');
 const pos=Number(db.prepare('SELECT coalesce(max(position),-1)+1 n FROM assistant_period_items WHERE period_id=?').get(period)?.n||0);
 const id=insertItem(db,period,pos,cleanItem({...input,opening:0}));recount(db,project);return id;
}
/** Opening usage is fixed at creation; corrections go through setActual so history stays auditable. */
export function updateItem(db:DatabaseSync,project:string,item:string,input:ItemInput){
 const row=ownedItem(db,project,item),i=cleanItem({...input,opening:0});
 const before=db.prepare('SELECT mode,auto_kind,platforms_json FROM assistant_period_items WHERE id=?').get(row.id) as {mode:string;auto_kind:string|null;platforms_json:string};
 db.prepare('UPDATE assistant_period_items SET title=?,note=?,platforms_json=?,mode=?,auto_kind=?,unit=?,grp=?,limit_value=?,opening=CASE WHEN ?=\'target\' THEN 0 ELSE opening END,baseline=CASE WHEN (?=\'target\')<>(mode=\'target\') THEN NULL ELSE baseline END WHERE id=?').run(i.title,i.note,JSON.stringify(i.platforms),i.mode,i.kind,i.unit,i.group,i.limit,i.mode,i.mode,row.id);
 // Matching rules changed: give this line's automatic claims back to the pool and count again.
 if(before.mode!==i.mode||before.auto_kind!==i.kind||before.platforms_json!==JSON.stringify(i.platforms)){
  db.prepare('UPDATE assistant_usage SET item_id=NULL WHERE item_id=? AND delivery_id IS NOT NULL').run(row.id);recount(db,project);
 }
}
export function archiveItem(db:DatabaseSync,project:string,item:string){const row=ownedItem(db,project,item);db.prepare('UPDATE assistant_period_items SET archived=1 WHERE id=?').run(row.id);db.prepare('UPDATE assistant_usage SET item_id=NULL WHERE item_id=? AND delivery_id IS NOT NULL').run(row.id);recount(db,project)}
export function moveItem(db:DatabaseSync,project:string,item:string,dir:number){
 const row=ownedItem(db,project,item),list=periodItems(db,row.period),i=list.findIndex(x=>x.id===row.id),j=i+(dir<0?-1:1);
 if(j<0||j>=list.length)return;[list[i],list[j]]=[list[j],list[i]];
 const set=db.prepare('UPDATE assistant_period_items SET position=? WHERE id=?');list.forEach((x,k)=>set.run(k,x.id));
}
/** Change package and service dates. Automatic counts of this period are released and counted again for the new window; manual entries stay. */
export function setPeriodDates(db:DatabaseSync,project:string,period:string,d:{start:string;end:string;from:string;to:string}){
 if(!d||![d.start,d.end,d.from,d.to].every(validDay)||d.start>d.from||d.from>d.to||d.to>d.end)throw Error('Tarih sırası: yönetim başlangıcı ≤ paket başlangıcı ≤ paket bitişi ≤ yönetim bitişi.');
 if(!db.prepare('SELECT 1 FROM assistant_periods WHERE id=? AND project_id=?').get(String(period),project))throw Error('Paket dönemi bulunamadı.');
 if(db.prepare('SELECT 1 FROM assistant_periods WHERE project_id=? AND id<>? AND period_start<=? AND period_end>=?').get(project,String(period),d.to,d.from))throw Error('Bu tarihler başka bir paket dönemiyle çakışıyor.');
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare('UPDATE assistant_periods SET start=?,end=?,period_start=?,period_end=?,cutoff=? WHERE id=?').run(d.start,d.end,d.from,d.to,periodStart(d.from),String(period));
  db.prepare('UPDATE assistant_usage SET item_id=NULL,period_id=NULL WHERE project_id=? AND period_id=? AND delivery_id IS NOT NULL').run(project,String(period));
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 recount(db,project);
}
export function renamePeriod(db:DatabaseSync,project:string,period:string,name:string){
 if(typeof name!=='string'||!name.trim()||name.length>80)throw Error('Paket adı 1–80 karakter olmalı.');
 if(!db.prepare('UPDATE assistant_periods SET name=? WHERE id=? AND project_id=?').run(name.trim(),String(period),project).changes)throw Error('Paket dönemi bulunamadı.');
}
// Even out-of-period deliveries have an idempotency record, so a later destination cannot spend another month's quota.
// A delivery first seen on a channel outside every line may still be claimed by a later matching channel.
export function deliver(db:DatabaseSync,project:string,id:string|null,kind:string,title:string,when:string,platform?:string|null){
 if(!id||!kinds.includes(kind)&&kind!=='pin'||!Number.isFinite(Date.parse(when)))return;
 const iso=new Date(when).toISOString(),day=dayTR(iso);
 const period=db.prepare('SELECT id FROM assistant_periods WHERE project_id=? AND ? BETWEEN period_start AND period_end AND cutoff<=?').get(project,day,iso)?.id as string|undefined;
 const item=period?matchItem(periodItems(db,period),kind,platform)?.id??null:null;
 db.prepare(`INSERT INTO assistant_usage(id,project_id,period_id,delivery_id,kind,amount,note,at,item_id) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id,delivery_id) DO UPDATE SET item_id=excluded.item_id,period_id=excluded.period_id,at=CASE WHEN assistant_usage.period_id IS NULL THEN excluded.at ELSE assistant_usage.at END WHERE assistant_usage.item_id IS NULL AND excluded.item_id IS NOT NULL AND (assistant_usage.period_id=excluded.period_id OR (assistant_usage.period_id IS NULL AND excluded.period_id IS NOT NULL))`).run(randomUUID(),project,period??null,id,Math.max(-1,kinds.indexOf(kind)),1,title.slice(0,160),iso,item);
}
/** One key per content: the same media sent to several channels spends one right. Older posts have no delivery_id, so the source media identifies them. */
export function contentKey(r:{id:string;delivery_id?:string|null;source_media_url?:string|null;media_url?:string|null},kind:string){
 const src=(r.source_media_url||'').trim(),media=(r.media_url||'').trim();
 return r.delivery_id||(src?`src:${kind}:${src}`:media?`media:${kind}:${media}`:`post:${r.id}`);
}
/** Re-applies every stored, verified publication. Idempotent; fills lines added or edited later. */
export function recount(db:DatabaseSync,project:string){
 const rows=db.prepare(`SELECT p.id,p.delivery_id,p.source_media_url,p.media_url,p.post_type,p.content_type,p.title,v.at,a.identifier platform FROM assistant_publications v JOIN content_posts p ON p.project_id=v.project_id AND p.id=v.post_id JOIN project_social_accounts a ON a.project_id=v.project_id AND a.integration_id=v.account_id WHERE v.project_id=? AND v.state='published' ORDER BY v.at,a.identifier`).all(project) as {id:string;delivery_id:string|null;source_media_url:string|null;media_url:string|null;post_type:string;content_type:string;title:string;at:string;platform:string}[];
 for(const r of rows){const kind=contentKind(r.post_type,r.content_type);deliver(db,project,contentKey(r,kind),kind,r.title||'İçerik',r.at,r.platform)}
 return rows.length;
}
export const contentKind=(postType:string|null,contentType:string|null)=>postType==='story'?'story':contentType==='video'||postType==='reel'?'reel':'post';
export type Remote={id:string;status:string;actual_run_at?:string|null;scheduled_at?:string|null;renditions?:Array<{social_account_id?:string;platform?:string;status?:string;external_url?:string}>};
export function reconcile(db:DatabaseSync,project:string,pubs:Remote[],now=new Date().toISOString()){
 const local=db.prepare(`SELECT p.id,p.delivery_id,p.post_type,p.content_type,p.title FROM content_posts p JOIN project_social_accounts a ON p.project_id=a.project_id AND p.integration_id=a.integration_id WHERE p.project_id=? AND p.postiz_post_id=? AND p.integration_id=? AND a.identifier=? AND a.disabled=0 AND a.service='openpost' AND p.status IN ('published','scheduled','failed')`);
 const write=db.prepare(`INSERT INTO assistant_publications VALUES (?,?,?,?,?,?,?) ON CONFLICT(project_id,post_id) DO UPDATE SET remote_id=excluded.remote_id,account_id=excluded.account_id,state=excluded.state,at=excluded.at,url=excluded.url`);
 db.exec('BEGIN IMMEDIATE');
 try{
 db.prepare("DELETE FROM assistant_publications WHERE project_id=? AND state='scheduled'").run(project);
 for(const pub of [...pubs].sort((a,b)=>(a.actual_run_at||'').localeCompare(b.actual_run_at||''))){
 const published=pub.status==='published';const when=published?pub.actual_run_at:pub.scheduled_at;
 if(!pub.id||(!published&&pub.status!=='scheduled')||!when||!(Date.parse(when)>0)||published!==(Date.parse(when)<=Date.parse(now)))continue;
 for(const r of pub.renditions||[]){
 if(!r.social_account_id||!r.platform||r.status!==pub.status)continue;
 const row=local.get(project,pub.id,r.social_account_id,r.platform) as {id:string;delivery_id:string|null;title:string;post_type:string;content_type:string}|undefined;
 if(!row)continue;
 const url=r.external_url&&/^https:\/\/(?:[\w-]+\.)*(?:instagram\.com|facebook\.com|youtube\.com|youtu\.be)\//i.test(r.external_url)?r.external_url:null;
 write.run(project,row.id,pub.id,r.social_account_id,pub.status,new Date(when).toISOString(),url);
 }}
 recount(db,project);
 db.prepare('INSERT OR REPLACE INTO assistant_runs VALUES (?,?)').run(project,now);
 db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error}
}
