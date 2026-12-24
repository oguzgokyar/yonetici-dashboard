import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {getDatabase} from './database';
import {fetchProjectAnalytics,listOpenPostPublications,getOpenPostStoredConfig} from './openpost-client';
import {dayTR,packageView,reconcile,contentKind,contentKey,periodItems,matchItem,defaultTemplate,type ItemInput} from './asistan-store';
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
 if(!['instagram','youtube','facebook'].includes(platform))throw Error('Kanal desteklenmiyor.');
 if(!id){db.prepare('DELETE FROM assistant_sources WHERE project_id=? AND platform=?').run(project,platform);return}
 if(!sources(db,project).some(a=>a.id===id&&a.platform===platform))throw Error('Bağlı hesap bulunamadı.');
 db.prepare(`INSERT INTO assistant_sources(project_id,platform,account_id) VALUES(?,?,?) ON CONFLICT(project_id,platform) DO UPDATE SET account_id=excluded.account_id, checked_at=NULL,state='pending'`).run(project,platform,id);
}
async function collect(db:DatabaseSync,project:string,a:Source){
 const update=db.prepare('UPDATE assistant_sources SET state=?,checked_at=? WHERE project_id=? AND platform=? AND account_id=?');
 const states:string[]=[];
 for(const days of [7,30] as const){
  try{
   const value=await fetchProjectAnalytics(project,a.id,days);
   if(!sources(db,project).some(s=>s.selected&&s.id===a.id&&s.platform===a.platform))return;
   if(value.state!=='ok'){states.push(value.state||'pending');continue}
   const missing=!value.measured.some(m=>m.views!=null||m.comments!=null||m.likes!=null)&&db.prepare(`SELECT 1 FROM assistant_publications WHERE project_id=? AND account_id=? AND state='published' AND julianday(at)>=julianday('now')-? LIMIT 1`).get(project,a.id,days);
   if(missing){
    value.incomplete=true;
    const previous=snapshot(db,project,a.id,days,'0001-01-01','9999-12-31');
    if(previous?.views!=null){states.push('partial');continue}
   }
   db.prepare('INSERT OR REPLACE INTO assistant_daily_metrics VALUES (?,?,?,?,?)').run(project,a.id,dayTR(),days,JSON.stringify(value));
   states.push(value.incomplete||value.stale?'partial':'ok');
  }catch{states.push('failed')}
 }
 update.run(states[0]===states[1]?states[0]:'partial',new Date().toISOString(),project,a.platform,a.id);
}
const collecting=new Map<string,Promise<void>>();
export function due(checked:string|null,automatic:boolean,now=Date.now()){
 const last=Date.parse(checked??'');
 return !automatic||!Number.isFinite(last)||last>now||now-last>=3*60*60*1000;
}
export async function refreshAssistant(project:string,channel?:string,automatic=false){
 const db=getDatabase();const now=new Date().toISOString();
 const selected=sources(db,project).filter(a=>a.selected&&(!channel||channel===a.platform));
 for(const a of selected){
  if(!due(a.checked,automatic))continue;
  const key=JSON.stringify([project,a.platform,a.id]);
  const task=collecting.get(key)??collect(db,project,a).finally(()=>collecting.delete(key));
  collecting.set(key,task);await task;
 }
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
export function snapshot(db:DatabaseSync,project:string,id:string,days:number,start:string,end:string){
 const row=db.prepare('SELECT day,payload FROM assistant_daily_metrics WHERE project_id=? AND account_id=? AND days=? ORDER BY day DESC LIMIT 1').get(project,id,days);
 if(!row)return null;
 const data:Stats=JSON.parse(String(row.payload));
 const measures=data.measured.filter(i=>dayTR(i.publishedAt)>=start&&dayTR(i.publishedAt)<=end);
 const total=(key:'views'|'likes'|'comments'|'saves'|'shares')=>{const values=measures.flatMap(i=>typeof i[key]==='number'?[i[key]]:[]);return values.length?values.reduce((n,x)=>n+x,0):null};
 const series=data.series.filter(s=>s.date>=start&&s.date<=end);
 const watches=measures.flatMap(m=>m.watch?[m.watch]:[]),period=watches[0];
 const watchMs=period&&watches.every(w=>w.from===period.from&&w.to===period.to)&&period.to-period.from<=days*86400000&&period.from>=Date.parse(String(row.day))-(days+1)*86400000?watches.reduce((n,w)=>n+w.ms,0):null;
 const stale=data.stale||row.day!==dayTR()||!data.syncedAt||dayTR(data.syncedAt)!==dayTR();
 const partial=data.incomplete||measures.some(i=>i.stale||i.views==null||i.likes==null||i.comments==null||
  (watchMs!=null&&!i.watch)||(i.saves==null&&measures.some(m=>m.saves!=null))||(i.shares==null&&measures.some(m=>m.shares!=null)));
 return {state:data.state,stale,syncedAt:data.syncedAt,followers:data.followers,series,netChange:series.length>1?series[series.length-1].value-series[0].value:null,
  views:total('views'),likes:total('likes'),comments:total('comments'),saves:total('saves'),shares:total('shares'),watchMs,count:measures.length,partial,measures};
}
export function overview(db:DatabaseSync,project:string,days:7|30){
 const today=dayTR(),plan=packageView(db,project,today);
 const start=plan?.start||'0001-01-01',end=plan?.end||'9999-12-31';
 const accounts=sources(db,project);
 const rows=db.prepare(`SELECT p.id,p.title,p.post_type kind,p.content_type format,p.integration_id account,p.postiz_post_id remote,p.delivery_id delivery,p.source_media_url src,p.media_url media,v.at,v.state,v.url FROM assistant_publications v JOIN content_posts p ON p.project_id=v.project_id AND p.id=v.post_id AND p.postiz_post_id=v.remote_id AND p.integration_id=v.account_id WHERE p.project_id=? AND p.status!='draft' AND (v.state='published' OR (p.status='scheduled' AND v.at>?)) ORDER BY v.at DESC`).all(project,new Date().toISOString()) as {id:string;title:string;kind:string;format:string;account:string;remote:string;delivery:string|null;src:string|null;media:string|null;at:string;state:string;url:string|null}[];
 const visible=rows.filter(r=>accounts.some(a=>a.id===r.account)&&dayTR(r.at)>=start&&dayTR(r.at)<=end);
 const channels=accounts.map(a=>{
 const stats=a.selected&&today>=start&&today<=end?snapshot(db,project,a.id,days,start,end):null;
 const posts=visible.filter(r=>r.account===a.id).map(r=>{const m=stats?.measures.find(i=>i.publicationId===r.remote);return {id:r.id,title:r.title,format:r.format,platform:a.platform,at:r.at,state:r.state,url:r.url,views:m?.views??null,likes:m?.likes??null,comments:m?.comments??null}});
 return {platform:a.platform,name:a.name,profile:a.profile,avatar:/^https?:\/\//i.test(a.picture||''),posts,state:a.state,checked:a.checked,stats:stats?{...stats,measures:undefined}:null};
 });
 const checked=db.prepare('SELECT checked_at FROM assistant_runs WHERE project_id=?').get(project)?.checked_at;
 const spent=new Set(db.prepare('SELECT delivery_id FROM assistant_usage WHERE project_id=? AND delivery_id IS NOT NULL').all(project).map(row=>row.delivery_id));
 const keyOf=(r:typeof rows[number])=>contentKey({id:r.id,delivery_id:r.delivery,source_media_url:r.src,media_url:r.media},contentKind(r.kind,r.format));
 const upcoming=visible.filter(r=>r.state==='scheduled'&&!spent.has(keyOf(r))&&plan&&dayTR(r.at)>=plan.from&&dayTR(r.at)<=plan.to);
 const platformOf=new Map(accounts.map(a=>[a.id,a.platform]));
 const planned=new Map<string,Set<string>>();
 for(const r of upcoming){const item=plan&&matchItem(plan.items,contentKind(r.kind,r.format),platformOf.get(r.account));if(item){if(!planned.has(item.id))planned.set(item.id,new Set());planned.get(item.id)!.add(keyOf(r))}}
 const au=audience(db,project,today);
 const growthOf=(i:{mode:string;baseline:number|null})=>plan&&i.mode==='target'?periodGrowth(db,project,plan.from,plan.to<today?plan.to:today,i.baseline):null;
 const pkg=plan?{...plan,items:plan.items.map(i=>{const g=growthOf(i);return {...i,planned:planned.get(i.id)?.size??0,measured:g?.value??null,growth:g}})}:null;
 return {channels,plan:pkg,today,checked:checked?String(checked):null,audience:au};
}
export type Overview=ReturnType<typeof overview>;
export type Growth={value:number|null;start:number|null;current:number|null;day:string|null};
/**
 * Follower+subscriber growth inside the package window, on the same total as the overview card
 * (all selected channels, a day counts only when every channel was measured).
 * start: admin-set baseline (0 allowed) or, when null, the first fully measured package day.
 * current: latest fully measured day up to the package end, so a finished package stays frozen.
 */
export function periodGrowth(db:DatabaseSync,project:string,from:string,to:string,baseline:number|null=null):Growth|null{
 const ids=sources(db,project).filter(a=>a.selected&&a.platform!=='facebook').map(a=>a.id);if(!ids.length)return null;
 const rows=db.prepare('SELECT account_id id,day,payload FROM assistant_daily_metrics WHERE project_id=? AND days=30 AND day>=? AND day<=?').all(project,from,to) as {id:string;day:string;payload:string}[];
 const at=new Map<string,Map<string,number>>();
 for(const r of rows){if(!ids.includes(r.id))continue;let v:unknown;try{v=JSON.parse(r.payload).followers}catch{continue}if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)continue;if(!at.has(r.day))at.set(r.day,new Map());at.get(r.day)!.set(r.id,v)}
 const full=[...at.entries()].filter(([,m])=>ids.every(id=>m.has(id))).map(([day,m])=>({day,total:ids.reduce((n,id)=>n+m.get(id)!,0)})).sort((x,y)=>x.day.localeCompare(y.day));
 const last=full[full.length-1]??null,start=baseline??full[0]?.total??null,current=last?.total??null;
 return {value:start!=null&&current!=null?current-start:null,start,current,day:last?.day??null};
}
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
/** Daily follower+subscriber totals from stored snapshots. A day counts only when every selected channel was measured that day; gaps stay null. */
export function audience(db:DatabaseSync,project:string,today:string){
 const ids=sources(db,project).filter(a=>a.selected).map(a=>({id:a.id,platform:a.platform}));
 const from=shift(today,-14);
 const rows=db.prepare('SELECT account_id id,day,payload FROM assistant_daily_metrics WHERE project_id=? AND days=30 AND day>=? AND day<=?').all(project,from,today) as {id:string;day:string;payload:string}[];
 const at=new Map<string,number>();
 for(const r of rows){try{const v=JSON.parse(r.payload).followers;if(typeof v==='number'&&Number.isSafeInteger(v)&&v>=0)at.set(r.id+'|'+r.day,v)}catch{}}
 const total=(day:string)=>{if(!ids.length)return null;let n=0;for(const a of ids){const v=at.get(a.id+'|'+day);if(v==null)return null;n+=v}return n};
 const latest=[0,1].map(n=>shift(today,-n)).find(d=>total(d)!=null)??null;
 const now=latest?total(latest):null;
 const diff=(a:string,b:string)=>{const x=total(a),y=total(b);return x==null||y==null?null:x-y};
 const daily=Array.from({length:7},(_,i)=>{const d=shift(today,i-6);return {date:d,value:diff(d,shift(d,-1))}});
 const first=(db.prepare('SELECT min(day) d FROM assistant_daily_metrics WHERE project_id=? AND days=30').get(project)?.d as string|null)??null;
 return {total:now,day:latest,parts:ids.map(a=>({platform:a.platform,value:latest?at.get(a.id+'|'+latest)??null:null})),
  week:latest?diff(latest,shift(latest,-7)):null,yesterday:latest?diff(latest,shift(latest,-1)):null,daily,
  weekFrom:first?shift(first,7):null};
}
export function avatarUrl(db:DatabaseSync,project:string,index:number){const a=sources(db,project)[index];return a&&/^https?:\/\//i.test(a.picture||'')?a.picture:null}
export function adminData(db:DatabaseSync,project:string){
 const settings=db.prepare('SELECT enabled,messages FROM assistant_settings WHERE project_id=?').get(project);
 const enabled=Boolean(settings?.enabled),messages=Boolean(settings?.messages);
 const members=db.prepare(`SELECT u.id,u.email,u.password_hash IS NOT NULL activated,m.enabled,g.user_id IS NOT NULL messages FROM assistant_users u JOIN assistant_memberships m ON m.user_id=u.id LEFT JOIN assistant_message_access g ON g.user_id=m.user_id AND g.project_id=m.project_id WHERE m.project_id=? AND u.id NOT LIKE 'brand:%' ORDER BY u.email`).all(project) as {id:string;email:string;activated:number;enabled:number;messages:number}[];
 const strip=(i:ItemInput):ItemInput=>({title:i.title,note:i.note,platforms:i.platforms,mode:i.mode,kind:i.kind,unit:i.unit,group:i.group,limit:i.limit});
 const previous=db.prepare('SELECT id,name FROM assistant_periods WHERE project_id=? ORDER BY period_start DESC LIMIT 3').all(project) as {id:string;name:string}[];
 const templates=[{name:defaultTemplate.name+' · teklif',items:defaultTemplate.items.map(strip)},...previous.map(p=>({name:p.name+' · önceki dönem',items:periodItems(db,p.id).map(i=>strip({...i,kind:i.kind}))}))];
 const view=overview(db,project,30),plan=view.plan;
 // Shown under the package: how many verified channel publications became how many counted contents.
 const counted=plan?{posts:Number(db.prepare(`SELECT count(*) n FROM assistant_publications WHERE project_id=? AND state='published' AND date(at,'+3 hours') BETWEEN ? AND ?`).get(project,plan.from,plan.to)?.n||0),contents:Number(db.prepare(`SELECT count(*) n FROM assistant_usage WHERE project_id=? AND period_id=? AND delivery_id IS NOT NULL AND item_id IS NOT NULL`).get(project,plan.id)?.n||0),checked:view.checked}:null;
 const periods=db.prepare(`SELECT name,period_start AS 'from',period_end AS 'to' FROM assistant_periods WHERE project_id=? ORDER BY period_start DESC`).all(project) as {name:string;from:string;to:string}[];
 return {enabled,messages,login:brandLogin(db,project),members,accounts:sources(db,project),templates,counted,periods,view};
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
 let value=brief?DOCUMENT_FIELDS.map(([k,label])=>({label:label.replace(/^\d+\.\s*/,''),value:text(brief[k])})).filter(x=>x.value):[];
 if(!value.length){
  let raw:string|null=null;try{raw=(db.prepare('SELECT brand_identity_json j FROM project_brand_strategies WHERE project_id=?').get(project) as {j:string|null}|undefined)?.j??null}catch{}
  const identity=obj(raw);
  value=([['valueProposition','Marka Değer Vaadi'],['positioning','Stratejik Niş ve Konumlandırma'],['keyMessaging','Ana Mesajlar'],['brandArchetype','Marka Arketipi']] as const).map(([k,label])=>({label,value:text(identity[k])||(k==='valueProposition'?text(brand.valueProposition):'')})).filter(x=>x.value);
 }
 return {name:text(brand.brandName)||row.name,logo:!!text(brand.logo),industry:text(brand.industry),description:text(brand.description)||text(concept.summary),info,colors,gallery,value};
}
export type BrandKit=NonNullable<ReturnType<typeof brandKit>>;
/** Brand colour is used for text/bars on white, so skip very light ones. */
function readable(hex:string){let h=hex.slice(1);if(h.length<6)h=h.slice(0,3).split('').map(c=>c+c).join('');const [r,g,b]=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b<0.45}
/** Compact summary for the "Markalarım" cards: only measured values, missing ones stay null. */
export function brandCard(db:DatabaseSync,brand:{id:string;name:string}){
 const kit=brandKit(db,brand.id),view=overview(db,brand.id,30),plan=view.plan;
 const measured=view.channels.filter(c=>c.stats?.views!=null);
 const views=measured.length?measured.reduce((n,c)=>n+(c.stats?.views??0),0):null;
 const delivered=plan?plan.items.filter(i=>i.mode!=='target'&&i.mode!=='accounts').reduce((a,i)=>({used:a.used+Math.min(i.used??0,i.limit),limit:a.limit+i.limit}),{used:0,limit:0}):null;
 return {...brand,name:kit?.name||brand.name,logo:!!kit?.logo,industry:kit?.industry||'',color:kit?.colors.find(c=>readable(c.value))?.value||null,
  platforms:[...new Set(view.channels.map(c=>c.platform))],followers:view.audience.total,views,
  plan:plan?{name:plan.name,from:plan.from,to:plan.to,active:plan.active,remaining:plan.remaining,used:delivered?.used??0,limit:delivered?.limit??0}:null};
}
export type BrandCard=ReturnType<typeof brandCard>;
export function brandVisualUrl(db:DatabaseSync,project:string,key:string){
 const row=brandRow(db,project);if(!row)return null;
 if(key==='logo')return text(obj(row.brand_json).logo)||null;
 if(!Object.hasOwn(BRAND_VISUAL_SPECS,key))return null;
 const item=obj(JSON.stringify(obj(row.brand_visuals_json).items??{}))[key] as Record<string,unknown>|undefined;
 return text(item?.url)||null;
}
