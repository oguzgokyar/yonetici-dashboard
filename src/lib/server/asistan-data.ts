import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {getDatabase} from './database';
import {fetchProjectAnalytics,listOpenPostPublications,getOpenPostStoredConfig} from './openpost-client';
import {dayTR,packageView,reconcile} from './asistan-store';
import {brandLogin} from './asistan-access';
import {readBrief} from './strategy-brand-store';
import {DOCUMENT_FIELDS} from '@/lib/strategy-brand-brief';
import {BRAND_VISUAL_SPECS,VISUAL_CATEGORIES,type BrandVisualType} from '@/lib/brand-visuals';

type Stats=Awaited<ReturnType<typeof fetchProjectAnalytics>>;
export type Source={platform:string;id:string;name:string;profile:string;picture:string;selected:number;state:string|null;checked:string|null};
export function sources(db:DatabaseSync,project:string){
 return db.prepare(`SELECT a.integration_id id,a.identifier platform,a.name,a.profile,a.picture,s.state,s.checked_at checked,s.account_id IS NOT NULL selected FROM project_social_accounts a LEFT JOIN assistant_sources s ON s.project_id=a.project_id AND s.account_id=a.integration_id AND s.platform=a.identifier WHERE a.project_id=? AND a.identifier IN ('instagram','youtube','facebook') AND a.service='openpost' AND a.disabled=0 ORDER BY a.identifier, selected DESC,a.name`).all(project) as Source[];
}
export function selectSource(db:DatabaseSync,project:string,platform:string,id:string){
 if(!['instagram','youtube'].includes(platform))throw Error('Kanal desteklenmiyor.');
 if(!id){db.prepare('DELETE FROM assistant_sources WHERE project_id=? AND platform=?').run(project,platform);return}
 if(!sources(db,project).some(a=>a.id===id&&a.platform===platform))throw Error('Bağlı hesap bulunamadı.');
 db.prepare(`INSERT INTO assistant_sources(project_id,platform,account_id) VALUES(?,?,?) ON CONFLICT(project_id,platform) DO UPDATE SET account_id=excluded.account_id, checked_at=NULL,state='pending'`).run(project,platform,id);
}
async function collect(db:DatabaseSync,project:string,a:Source){
 const update=db.prepare('UPDATE assistant_sources SET state=?,checked_at=? WHERE project_id=? AND platform=? AND account_id=?');
 try{
 for(const days of [7,30] as const){
 const value=await fetchProjectAnalytics(project,a.id,days);
 if(!sources(db,project).some(s=>s.selected&&s.id===a.id))return;
 db.prepare('INSERT OR REPLACE INTO assistant_daily_metrics VALUES (?,?,?,?,?)').run(project,a.id,dayTR(),days,JSON.stringify(value));
 update.run(value.state||'pending',new Date().toISOString(),project,a.platform,a.id);
 }
 }catch{update.run('failed',new Date().toISOString(),project,a.platform,a.id)}
}
export async function refreshAssistant(project:string,channel?:string,automatic=false){
 const db=getDatabase();const now=new Date().toISOString();
 const selected=sources(db,project).filter(a=>a.selected&&(!channel||channel===a.platform));
 for(const a of selected){if(!automatic||!a.checked||dayTR(a.checked)!==dayTR()||(a.state!=='ok'&&Date.now()-Date.parse(a.checked)>3600000))await collect(db,project,a)}
 if(!getOpenPostStoredConfig().enabled)return false;
 try{
 const published=await listOpenPostPublications('published');
 const scheduled=await listOpenPostPublications('scheduled');
 reconcile(db,project,[...published,...scheduled],now);return true;
 }catch{return false}
}
export async function syncEnabled(){
 const db=getDatabase();const rows=db.prepare(`SELECT project_id FROM assistant_settings WHERE enabled=1 UNION SELECT project_id FROM assistant_periods WHERE ? BETWEEN period_start AND period_end UNION SELECT project_id FROM assistant_sources`).all(dayTR());
 for(const row of rows)await refreshAssistant(String(row.project_id),undefined,true);
}
function snapshot(db:DatabaseSync,project:string,id:string,days:number,start:string,end:string){
 const row=db.prepare('SELECT payload FROM assistant_daily_metrics WHERE project_id=? AND account_id=? AND days=? ORDER BY day DESC LIMIT 1').get(project,id,days);
 if(!row)return null;
 const data:Stats=JSON.parse(String(row.payload));
 const measures=data.measured.filter(i=>dayTR(i.publishedAt)>=start&&dayTR(i.publishedAt)<=end);
 const total=(key:'views'|'likes'|'comments')=>{const values=measures.flatMap(i=>typeof i[key]==='number'?[i[key]]:[]);return values.length?values.reduce((n,x)=>n+x,0):null};
 const series=data.series.filter(s=>s.date>=start&&s.date<=end);
 return {state:data.state,stale:data.stale,syncedAt:data.syncedAt,followers:data.followers,series,netChange:series.length>1?series[series.length-1].value-series[0].value:null,views:total('views'),likes:total('likes'),comments:total('comments'),partial:data.incomplete||measures.some(i=>i.views===null||i.likes===null||i.comments===null),measures};
}
export function overview(db:DatabaseSync,project:string,days:7|30){
 const today=dayTR(),plan=packageView(db,project,today);
 const start=plan?.start||'0001-01-01',end=plan?.end||'9999-12-31';
 const accounts=sources(db,project);
 const rows=db.prepare(`SELECT p.id,p.title,p.post_type kind,p.content_type format,p.integration_id account,p.postiz_post_id remote,p.delivery_id delivery,v.at,v.state,v.url FROM assistant_publications v JOIN content_posts p ON p.project_id=v.project_id AND p.id=v.post_id AND p.postiz_post_id=v.remote_id AND p.integration_id=v.account_id WHERE p.project_id=? AND p.status!='draft' AND (v.state='published' OR (p.status='scheduled' AND v.at>?)) ORDER BY v.at DESC`).all(project,new Date().toISOString()) as {id:string;title:string;kind:string;format:string;account:string;remote:string;delivery:string|null;at:string;state:string;url:string|null}[];
 const visible=rows.filter(r=>accounts.some(a=>a.id===r.account)&&dayTR(r.at)>=start&&dayTR(r.at)<=end);
 const channels=accounts.map(a=>{
 const stats=a.selected&&today>=start&&today<=end?snapshot(db,project,a.id,days,start,end):null;
 const posts=visible.filter(r=>r.account===a.id).map(r=>{const m=stats?.measures.find(i=>i.publicationId===r.remote);return {id:r.id,title:r.title,format:r.format,platform:a.platform,at:r.at,state:r.state,url:r.url,views:m?.views??null,likes:m?.likes??null,comments:m?.comments??null}});
 return {platform:a.platform,name:a.name,profile:a.profile,avatar:/^https?:\/\//i.test(a.picture||''),posts,state:a.state,checked:a.checked,stats:stats?{...stats,measures:undefined}:null};
 });
 const checked=db.prepare('SELECT checked_at FROM assistant_runs WHERE project_id=?').get(project)?.checked_at;
 const spent=new Set(db.prepare('SELECT delivery_id FROM assistant_usage WHERE project_id=? AND delivery_id IS NOT NULL').all(project).map(row=>row.delivery_id));
 const upcoming=visible.filter(r=>r.state==='scheduled'&&r.delivery&&!spent.has(r.delivery)&&plan&&dayTR(r.at)>=plan.from&&dayTR(r.at)<=plan.to);
 const planned=['post','reel','story','custom'].map(k=>new Set(upcoming.filter(r=>(r.kind==='story'?'story':r.format==='video'||r.kind==='reel'?'reel':'post')===k).map(r=>r.delivery)).size);
 return {channels,plan,today,planned,checked:checked?String(checked):null};
}
export type Overview=ReturnType<typeof overview>;
export function avatarUrl(db:DatabaseSync,project:string,index:number){const a=sources(db,project)[index];return a&&/^https?:\/\//i.test(a.picture||'')?a.picture:null}
export function adminData(db:DatabaseSync,project:string){
 const enabled=Boolean(db.prepare('SELECT enabled FROM assistant_settings WHERE project_id=?').get(project)?.enabled);
 const members=db.prepare(`SELECT u.id,u.email,u.password_hash IS NOT NULL activated,m.enabled FROM assistant_users u JOIN assistant_memberships m ON m.user_id=u.id WHERE m.project_id=? AND u.id NOT LIKE 'brand:%' ORDER BY u.email`).all(project) as {id:string;email:string;activated:number;enabled:number}[];
 const templates=db.prepare('SELECT DISTINCT name,limits_json FROM assistant_periods ORDER BY name').all().map(row=>({name:String(row.name),limits:JSON.parse(String(row.limits_json)) as number[]}));
 const review=db.prepare(`SELECT count(*) n FROM assistant_publications v JOIN content_posts p ON p.id=v.post_id JOIN assistant_periods b ON b.project_id=v.project_id WHERE v.project_id=? AND v.state='published' AND v.at>=b.cutoff AND date(v.at,'+3 hours') BETWEEN b.period_start AND b.period_end AND p.delivery_id IS NULL`).get(project);
 const periods=db.prepare(`SELECT name,period_start AS 'from',period_end AS 'to' FROM assistant_periods WHERE project_id=? ORDER BY period_start DESC`).all(project) as {name:string;from:string;to:string}[];
 return {enabled,login:brandLogin(db,project),members,accounts:sources(db,project),templates,review:Number(review?.n||0),periods,view:overview(db,project,30)};
}
export type AdminData=ReturnType<typeof adminData>;

type Row={name:string;brand_json:string|null;brand_concept_json:string|null;brand_visuals_json:string|null};
const obj=(raw:string|null|undefined):Record<string,unknown>=>{try{const v=JSON.parse(raw||'{}');return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch{return {}}};
const text=(v:unknown):string=>typeof v==='string'?v.trim():Array.isArray(v)?v.map(text).filter(Boolean).join(', '):'';
const brandFields:[string,string][]=[['brandName','Marka adı'],['industry','Sektör'],['description','Marka açıklaması'],['audience','Hedef kitle'],['tone','İletişim tonu'],['defaultCta','Varsayılan çağrı metni'],['website','Web sitesi'],['phone','Telefon'],['email','E-posta'],['address','Adres']];
const conceptFields:[string,string][]=[['summary','Marka konsepti'],['personality','Marka kişiliği'],['visualStyle','Görsel stil'],['photographyStyle','Fotoğraf dili'],['typographyStyle','Tipografi'],['layoutGuidelines','Yerleşim kuralları']];
const colorFields:[string,string,string][]=[['brand','primaryColor','Ana renk'],['brand','secondaryColor','İkincil renk'],['concept','groundColor','Zemin rengi'],['concept','accentColor','Vurgu rengi']];
function brandRow(db:DatabaseSync,project:string){return db.prepare('SELECT name,brand_json,brand_concept_json,brand_visuals_json FROM projects WHERE id=?').get(project) as Row|undefined}
export function brandKit(db:DatabaseSync,project:string){
 const row=brandRow(db,project);if(!row)return null;
 const brand=obj(row.brand_json),concept=obj(row.brand_concept_json),visuals=obj(row.brand_visuals_json),items=obj(JSON.stringify(visuals.items??{}));
 const info=[...brandFields.map(([k,label])=>({label,value:text(brand[k])})),...conceptFields.map(([k,label])=>({label,value:text(concept[k])}))].filter(x=>x.value);
 const colors=colorFields.map(([from,k,label])=>({label,value:text((from==='brand'?brand:concept)[k])})).filter((c,i,a)=>/^#[0-9a-f]{3,8}$/i.test(c.value)&&a.findIndex(x=>x.value.toLowerCase()===c.value.toLowerCase())===i);
 const gallery=Object.entries(items).filter(([type,item])=>Object.hasOwn(BRAND_VISUAL_SPECS,type)&&text((item as Record<string,unknown>)?.url)).map(([type])=>{const spec=BRAND_VISUAL_SPECS[type as BrandVisualType];return {type,title:spec.title,category:VISUAL_CATEGORIES.find(c=>c.id===spec.category)?.label||'',ratio:spec.aspectRatio,size:spec.dimensions}});
 const brief=readBrief(db,project)?.state.approvedDocument;
 const value=brief?DOCUMENT_FIELDS.map(([k,label])=>({label:label.replace(/^\d+\.\s*/,''),value:text(brief[k])})).filter(x=>x.value):[];
 return {name:text(brand.brandName)||row.name,logo:!!text(brand.logo),industry:text(brand.industry),description:text(brand.description)||text(concept.summary),info,colors,gallery,value};
}
export type BrandKit=NonNullable<ReturnType<typeof brandKit>>;
export function brandVisualUrl(db:DatabaseSync,project:string,key:string){
 const row=brandRow(db,project);if(!row)return null;
 if(key==='logo')return text(obj(row.brand_json).logo)||null;
 if(!Object.hasOwn(BRAND_VISUAL_SPECS,key))return null;
 const item=obj(JSON.stringify(obj(row.brand_visuals_json).items??{}))[key] as Record<string,unknown>|undefined;
 return text(item?.url)||null;
}
