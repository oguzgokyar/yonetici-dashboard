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
 `)
}
const tr=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Istanbul',year:'numeric',month:'2-digit',day:'2-digit'});
export function dayTR(when=new Date().toISOString()){return tr.format(new Date(when))}
export function daysLeft(today:string,end:string){return Math.max(0,(Date.parse(end)-Date.parse(today))/86400000)}
export const kinds=['post','reel','story','custom'];
export type Plan={name:string;start:string;end:string;from:string;to:string;limits:number[];opening:number[]};
function validDay(s:string){return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s}
function validCounts(a:number[]){return Array.isArray(a)&&a.length===4&&a.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000)}
export function savePeriod(db:DatabaseSync,project:string,p:Plan,now=new Date().toISOString()){
 if(!p||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||![p.start,p.end,p.from,p.to].every(validDay)||p.start>p.from||p.from>p.to||p.to>p.end||!validCounts(p.limits)||!validCounts(p.opening))throw Error('Paket tarihleri ve hakları geçersiz.');
 const result=db.prepare(`INSERT INTO assistant_periods SELECT ?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS
 (SELECT 1 FROM assistant_periods WHERE project_id=? AND period_start<=? AND period_end>=?)`).run(randomUUID(),project,p.name.trim(),p.start,p.end,p.from,p.to,JSON.stringify(p.limits),JSON.stringify(p.opening),new Date(now).toISOString(),project,p.to,p.from);
 if(!result.changes)throw Error('Bu tarihlerde zaten bir paket dönemi var.');
}
export function packageView(db:DatabaseSync,project:string,today=dayTR()){
 const p=db.prepare(`SELECT id,name,start,end,period_start AS 'from',period_end AS 'to',limits_json,opening_json FROM assistant_periods WHERE project_id=? ORDER BY CASE WHEN period_start<=? AND period_end>=? THEN 0 WHEN period_end<? THEN 1 ELSE 2 END, abs(julianday(period_start)-julianday(?)) LIMIT 1`).get(project,today,today,today,today) as {id:string;name:string;start:string;end:string;from:string;to:string;limits_json:string;opening_json:string}|undefined;
 if(!p)return null;
 const {limits_json,opening_json,...period}=p;
 const used:number[]=JSON.parse(opening_json);
 const entries=db.prepare(`SELECT kind,amount,CASE WHEN delivery_id IS NULL THEN 'Yönetici düzeltmesi' ELSE note END AS title,at FROM assistant_usage WHERE project_id=? AND period_id=? ORDER BY at DESC`).all(project,p.id) as {kind:number;amount:number;title:string;at:string}[];
 for(const row of entries)used[row.kind]+=row.amount;
 return {...period,active:p.from<=today&&today<=p.to,remaining:daysLeft(today,p.end),limits:JSON.parse(limits_json) as number[],opening:JSON.parse(opening_json) as number[],used,entries};
}
export function adjustUsage(db:DatabaseSync,project:string,kind:number,amount:number,note:string){
 const period=packageView(db,project);
 if(!period?.active||!Number.isInteger(kind)||kind<0||kind>3||!Number.isSafeInteger(amount)||!amount||Math.abs(amount)>100000||period.used[kind]+amount<0||!note.trim()||note.length>220)throw Error('Geçerli bir kullanım miktarı ve açıklama gerekli.');
 db.prepare('INSERT INTO assistant_usage VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),project,period.id,null,kind,amount,note.trim(),new Date().toISOString());
}
// Even out-of-period deliveries have an idempotency record, so a later destination cannot spend another month's quota.
export function deliver(db:DatabaseSync,project:string,id:string|null,kind:string,title:string,when:string){
 if(!id||!kinds.includes(kind)||!Number.isFinite(Date.parse(when)))return;
 const iso=new Date(when).toISOString(),day=dayTR(iso);
 db.prepare(`INSERT INTO assistant_usage VALUES(?,?,(SELECT id FROM assistant_periods WHERE project_id=? AND ? BETWEEN period_start AND period_end AND cutoff<=?),?,?,?,?,?) ON CONFLICT(project_id,delivery_id) DO NOTHING`).run(randomUUID(),project,project,day,iso,id,kinds.indexOf(kind),1,title.slice(0,160),iso);
}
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
 if(published)deliver(db,project,row.delivery_id,row.post_type==='story'?'story':row.content_type==='video'||row.post_type==='reel'?'reel':'post',row.title,when);
 }}
 db.prepare('INSERT OR REPLACE INTO assistant_runs VALUES (?,?)').run(project,now);
 db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error}
}
