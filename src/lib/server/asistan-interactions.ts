import 'server-only';
import type {DatabaseSync} from 'node:sqlite';
import {sources} from './asistan-data';
import {readComments,readConversations} from './openpost-client';

const targets:Record<string,RegExp>={
 instagram:/^https:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[\w-]+\/?$/,
 youtube:/^https:\/\/(?:(?:www\.)?youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[\w-]+\/?$/,
 facebook:/^https:\/\/(?:www\.)?facebook\.com\/(?:reel\/|[\w.-]+\/(?:posts|videos)\/)[\w.-]+\/?$/
};
export function destination(platform:string,raw:string){
 try{
  const u=new URL(raw);
  if(u.username||u.password||u.port||!Object.hasOwn(targets,platform))return null;
  const id=platform==='youtube'&&u.pathname==='/watch'?u.searchParams.get('v'):null;
  const url=u.origin+u.pathname+(id?'?v='+encodeURIComponent(id):'');
  return targets[platform].test(url)?url:null;
 }catch{return null}
}
type Task={account:string;platform:string;rendition:string;title:string;href:string|null};
type Row={platform:string;author:string;text:string;at:string;unread:number;title:string;href:string|null};
export type InteractionPage={canReadMessages:boolean;state:string;rows:Row[]};
function scope(db:DatabaseSync,project:string,user:string,dm:boolean){
 const accounts=sources(db,project).filter(a=>a.selected);
 const allowed=!user.startsWith('brand:')&&db.prepare(`SELECT 1 FROM assistant_message_access JOIN assistant_memberships USING(user_id,project_id) WHERE user_id=? AND project_id=? AND enabled=1`).get(user,project);
 const exclusive=allowed?accounts.filter(a=>a.platform!=='youtube'&&!db.prepare(`SELECT 1 FROM project_social_accounts WHERE service='openpost' AND integration_id=? AND project_id<>?`).get(a.id,project)):[];
 const tasks:Task[]=[];
 for(const a of dm?exclusive:accounts){
  const {platform,id:account}=a;
  if(dm){tasks.push({account,platform,rendition:'',title:'',href:platform==='instagram'?'https://www.instagram.com/direct/inbox/':'https://business.facebook.com/latest/inbox/all'});continue}
  const rows=db.prepare(`WITH latest AS (SELECT payload FROM assistant_daily_metrics WHERE project_id=? AND account_id=? AND days=30 ORDER BY day DESC LIMIT 1)
    SELECT DISTINCT json_extract(m.value,'$.renditionId') rendition,p.title,v.url FROM latest,json_each(latest.payload,'$.measured') m
    JOIN assistant_publications v ON v.remote_id=json_extract(m.value,'$.publicationId')
    JOIN content_posts p ON p.project_id=v.project_id AND p.id=v.post_id AND p.postiz_post_id=v.remote_id AND p.integration_id=v.account_id
    WHERE v.project_id=? AND v.account_id=? AND v.state='published' AND p.status='published' AND rendition IS NOT NULL AND julianday(v.at)>=julianday('now')-30 ORDER BY v.at DESC LIMIT 5`).all(project,account,project,account);
  for(const r of rows)tasks.push({account,platform,rendition:String(r.rendition),title:String(r.title??''),href:destination(platform,String(r.url))});
 }
 return {tasks,canReadMessages:exclusive.length>0};
}
async function collect(tasks:Task[],dm:boolean):Promise<Pick<InteractionPage,'rows'|'state'>>{
 const rows=new Map<string,Row>();const errors:string[]=[];let next=0;
 async function worker(){
  while(next<tasks.length&&!errors.includes('rate_limited')){
   const {account,platform,rendition,title,href}=tasks[next++];
   try{
    const list=dm?await readConversations(account,platform):await readComments(rendition);
    for(const {id,...item} of list)rows.set(JSON.stringify([account,rendition,id]),{...item,title,href,platform});
   }catch(e){errors.push(e instanceof Error&&['permission_required','rate_limited'].includes(e.message)?e.message:'unavailable')}
  }
 }
 await Promise.all([worker(),worker()]);
 const state=!tasks.length?'pending':!errors.length?'ok':rows.size?'partial':errors[0];
 return {state,rows:[...rows.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,30)};
}
const cache=new Map<string,{until:number;promise:ReturnType<typeof collect>}>();
export async function interactions(db:DatabaseSync,project:string,user:string,kind:'comments'|'messages'):Promise<InteractionPage|null>{
 const dm=kind==='messages';
 const current=scope(db,project,user,dm);
 if(dm&&!current.canReadMessages)return null;
 const key=JSON.stringify([project,user,kind,current]);
 const ttl=(dm?5:15)*60000;
 let entry=cache.get(key);
 if(!entry||entry.until<=Date.now()){
  if(cache.size>=100)cache.delete(cache.keys().next().value!);
  entry={until:Date.now()+ttl,promise:collect(current.tasks,dm)};
  cache.set(key,entry);
  setTimeout(()=>{if(cache.get(key)===entry)cache.delete(key)},ttl).unref();
 }
 const page=await entry.promise;
 if(page.state!=='ok'&&cache.get(key)===entry)cache.delete(key);
 if(JSON.stringify(scope(db,project,user,dm))!==JSON.stringify(current)){cache.delete(key);return null}
 return {...page,canReadMessages:current.canReadMessages};
}
