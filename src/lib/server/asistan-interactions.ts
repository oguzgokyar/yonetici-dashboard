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
const inbox:Record<string,string>={instagram:'https://www.instagram.com/direct/inbox/',facebook:'https://business.facebook.com/latest/inbox/all'};
const windowMs=30*864e5;
type Task={account:string;platform:string;exclusive:boolean};
type Row={platform:string;author:string;text:string;at:string;unread:number;title:string;href:string|null};
export type InteractionPage={canReadMessages:boolean;state:string;rows:Row[]};
/** Admin-only brand switch: when on, everyone signed in to this brand sees message previews. */
export function messagesEnabled(db:DatabaseSync,project:string){
 return Boolean(db.prepare('SELECT messages FROM assistant_settings WHERE project_id=? AND enabled=1').get(project)?.messages);
}
function scope(db:DatabaseSync,project:string,dm:boolean){
 const shared=db.prepare(`SELECT 1 FROM project_social_accounts WHERE service='openpost' AND integration_id=? AND project_id<>?`);
 const accounts:Task[]=sources(db,project).filter(a=>a.selected).map(a=>({account:a.id,platform:a.platform,exclusive:!shared.get(a.id,project)}));
 // Messages never come from a channel another brand also uses: the inbox cannot be split per brand.
 const inboxes=messagesEnabled(db,project)?accounts.filter(a=>a.exclusive&&Object.hasOwn(inbox,a.platform)):[];
 return {tasks:dm?inboxes:accounts,canReadMessages:inboxes.length>0};
}
async function collect(db:DatabaseSync,project:string,tasks:Task[],dm:boolean):Promise<Pick<InteractionPage,'rows'|'state'>>{
 const rows:Row[]=[];const errors:string[]=[];let partial=false;
 const since=Date.now()-windowMs;
 // On a channel shared with another brand only this brand's own Marka Motoru publications are shown.
 const own=db.prepare(`SELECT 1 FROM content_posts WHERE project_id=? AND integration_id=? AND postiz_post_id=? AND status='published'`);
 await Promise.all(tasks.map(async({account,platform,exclusive})=>{
  try{
   const page=dm?await readConversations(account,platform,since):await readComments(account,platform,since);
   partial||=!page.complete;
   for(const item of page.items){
    if(!dm&&!exclusive&&!own.get(project,account,item.publication))continue;
    rows.push({platform,author:item.author,text:item.text,at:item.at,unread:item.unread,title:item.title,href:dm?inbox[platform]:destination(platform,item.url)});
   }
  }catch(e){errors.push(e instanceof Error&&['permission_required','rate_limited'].includes(e.message)?e.message:'unavailable')}
 }));
 const state=!tasks.length?'pending':!errors.length&&!partial?'ok':rows.length?'partial':errors[0]??'partial';
 return {state,rows:rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))};
}
const cache=new Map<string,{until:number;promise:ReturnType<typeof collect>}>();
export async function interactions(db:DatabaseSync,project:string,kind:'comments'|'messages'):Promise<InteractionPage|null>{
 const dm=kind==='messages';
 const current=scope(db,project,dm);
 if(dm&&!current.canReadMessages)return null;
 const key=JSON.stringify([project,kind,current]);
 const ttl=(dm?5:15)*60000;
 let entry=cache.get(key);
 if(!entry||entry.until<=Date.now()){
  if(cache.size>=100)cache.delete(cache.keys().next().value!);
  entry={until:Date.now()+ttl,promise:collect(db,project,current.tasks,dm)};
  cache.set(key,entry);
  setTimeout(()=>{if(cache.get(key)===entry)cache.delete(key)},ttl).unref();
 }
 const page=await entry.promise;
 if(page.state!=='ok'&&cache.get(key)===entry)cache.delete(key);
 if(JSON.stringify(scope(db,project,dm))!==JSON.stringify(current)){cache.delete(key);return null}
 return {...page,canReadMessages:current.canReadMessages};
}
