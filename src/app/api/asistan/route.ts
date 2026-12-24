import { NextRequest, NextResponse } from 'next/server';
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import sharp from 'sharp';
import {resolvePostPreviewSource,type PostMediaRow} from '@/lib/server/post-media';
import {createHash} from 'node:crypto';
import {getDatabase} from '@/lib/server/database';
import {interactions} from '@/lib/server/asistan-interactions';
import {isAssistant,sameOrigin} from '@/lib/asistan-host';
import {assistantSessionSeconds,assistantSessionUser,loginAssistant,logoutAssistant,listAssistantBrands,requireAssistantBrand,redeemAssistantLink,normalizeBrandName} from '@/lib/server/asistan-access';
import {overview,avatarUrl,brandKit,brandVisualUrl,brandCard} from '@/lib/server/asistan-data';

const production=process.env.NODE_ENV!=='development';
const cookie=production?'__Host-marka-asistani':'mm-asistan-local';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
function reply(body:object,status=200){return NextResponse.json(body,{status,headers})}
function session(value:string){const res=reply({ok:true});res.cookies.set(cookie,value,{maxAge:value?assistantSessionSeconds:0,path:'/',httpOnly:true,secure:production,sameSite:'lax'});return res}
const forbidden=()=>reply({error:'Erişim yok.'},403);
export async function GET(req:NextRequest){
 if(!isAssistant(req.headers.get('host')))return forbidden();
 const db=getDatabase(),uid=assistantSessionUser(db,req.cookies.get(cookie)?.value||'');
 if(!uid)return reply({error:'Giriş gerekli.'},401);
 const q=req.nextUrl.searchParams,id=q.get('project');
 const brands=listAssistantBrands(db,uid);
 if(q.has('interactions')&&!id)return forbidden();
 if(!id)return reply({brands,cards:brands.map(b=>{try{return brandCard(db,b)}catch{return null}}).filter(Boolean)});
 try{requireAssistantBrand(db,uid,id)}catch{return forbidden()}
 if(q.has('interactions')){
  const kind=q.get('interactions');
  if((kind!=='comments'&&kind!=='messages')||q.size!==2)return reply({error:'Geçersiz istek.'},400);
  try{
   const page=await interactions(db,id,uid,kind);
   if(!page||assistantSessionUser(db,req.cookies.get(cookie)?.value||'')!==uid)return forbidden();
   requireAssistantBrand(db,uid,id);
   return reply(page);
  }catch{return forbidden()}
 }
 const visual=q.get('visual');
 if(visual!=null){
 const missing=()=>new Response(null,{status:404,headers});
 const url=/^[a-z_]{2,40}$/.test(visual)?brandVisualUrl(db,id,visual):null;
 if(!url)return missing();
 try{
 let bytes:Buffer;
 const asset=url.match(/^\/api\/assets\/([a-f0-9-]{36})(?:[?#]|$)/i);
 if(asset){
 const base=path.join(process.cwd(),'.data','assets',asset[1]);
 const {extension}=JSON.parse(await readFile(base+'.json','utf8'));
 if(!/^(png|jpe?g|webp|svg|gif)$/i.test(extension))return missing();
 bytes=await readFile(base+'.'+extension);
 }else if(/^data:image\/(png|jpe?g|webp|svg\+xml|gif);base64,/i.test(url))bytes=Buffer.from(url.slice(url.indexOf(',')+1),'base64');
 else if(/^https:\/\//i.test(url)){
 const res=await fetch(url,{signal:AbortSignal.timeout(8000),redirect:'follow'});
 if(!res.ok||!/^image\//i.test(res.headers.get('content-type')||''))return missing();
 bytes=Buffer.from(await res.arrayBuffer());
 }else return missing();
 if(bytes.length>15e6)return missing();
 const size=q.get('size')==='s'?160:1200;
 const buffer=await sharp(bytes,{density:200}).resize(size,size,{fit:'inside',withoutEnlargement:true}).webp({quality:88}).toBuffer();
 return new Response(new Uint8Array(buffer),{headers:{...headers,'Content-Type':'image/webp'}});
 }catch{return missing()}
 }
 const view=overview(db,id,q.get('days')==='7'?7:30);
 const avatar=q.get('avatar');
 if(avatar!=null){
 const url=/^\d{1,2}$/.test(avatar)?avatarUrl(db,id,Number(avatar)):null;
 if(!url)return new Response(null,{status:404,headers});
 try{
 const res=await fetch(url,{signal:AbortSignal.timeout(8000),redirect:'follow'});
 if(!res.ok||!/^image\//i.test(res.headers.get('content-type')||''))throw Error();
 const bytes=Buffer.from(await res.arrayBuffer());if(bytes.length>5e6)throw Error();
 const buffer=await sharp(bytes).resize(96,96,{fit:'cover'}).webp().toBuffer();
 return new Response(new Uint8Array(buffer),{headers:{...headers,'Content-Type':'image/webp'}});
 }catch{return new Response(null,{status:404,headers})}
 }
 const cover=q.get('cover');
 if(cover){
 const missing=()=>new Response(null,{status:404,headers});
 if(!view.channels.some(c=>c.posts.some(p=>p.id===cover)))return missing();
 const post=db.prepare('SELECT id,project_id,content_type,source_media_url,media_url,media_package_id FROM content_posts WHERE project_id=? AND id=?').get(id,cover) as PostMediaRow|undefined;
 if(!post)return missing();
 const source=resolvePostPreviewSource(db,post);
 if(source?.kind!=='app')return missing();
 const match=source.url.match(/^\/api\/(assets|videos)\/([a-z0-9_-]{1,64})(?:\?|$)/i);if(!match)return missing();
 const [,type,key]=match;
 const root=path.join(process.cwd(),'.data');
 try{
 let bytes:Buffer;
 if(type==='videos'){
 if(!db.prepare("SELECT 1 FROM generation_jobs WHERE id=? AND project_id=? AND status='complete'").get(key,id))return missing();
 bytes=await readFile(path.join(root,'video-renders',key+'_thumb.webp'));
 }else{
 if(!/^[a-f0-9-]{36}$/i.test(key))return missing();
 const owns=db.prepare(`SELECT 1 FROM media_packages m JOIN media_package_items i ON i.package_id=m.id WHERE m.project_id=? AND i.asset_id=? UNION ALL SELECT 1 FROM generation_jobs WHERE project_id=? AND type='image' AND response_json LIKE ? LIMIT 1`).get(id,key,id,`%"id":"${key}"%`);
 if(!owns)return missing();
 const base=path.join(root,'assets',key);
 const {extension}=JSON.parse(await readFile(base+'.json','utf8'));
 if(!/^(png|jpeg|jpg|webp)$/i.test(extension))return missing();
 bytes=await readFile(base+'.'+extension);
 }
 const buffer=await sharp(bytes).resize(180,180,{fit:'cover'}).webp().toBuffer();
 return new Response(new Uint8Array(buffer),{headers:{...headers,'Content-Type':'image/webp'}});
 }catch{return missing()}
 }
 return reply({brands,view,kit:brandKit(db,id)});
}
function limited(bucket:string,limit:number){
 const db=getDatabase(),now=Date.now();
 db.prepare('DELETE FROM assistant_attempts WHERE expires<=?').run(now);
 const row=db.prepare('INSERT INTO assistant_attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET n=n+1 RETURNING n').get(createHash('sha256').update(bucket).digest('hex'),now+600000);
 return Number(row?.n)>limit;
}
export async function POST(req:NextRequest){
 if(!isAssistant(req.headers.get('host'))||!sameOrigin(req.headers))return forbidden();
 if(!req.headers.get('content-type')?.startsWith('application/json')||Number(req.headers.get('content-length'))>4096)return reply({error:'Geçersiz istek.'},400);
 const body=await req.json().catch(()=>null);const db=getDatabase();
 if(body?.action==='logout'){logoutAssistant(db,req.cookies.get(cookie)?.value||'');return session('')}
 if(typeof body?.password!=='string'||body.password.length>256)return forbidden();
 const login=String(body.username??body.email??'').trim();
 if(limited('all',80)||limited(body.action==='redeem'?'redeem:'+String(body.token):'login:'+normalizeBrandName(login),8))return reply({error:'Çok fazla deneme. 10 dakika sonra tekrar deneyin.'},429);
 if(body.action==='redeem'){
 try{await redeemAssistantLink(db,String(body.token),body.password);return session('')}
 catch{return reply({error:'Bağlantı geçersiz veya süresi dolmuş. Şifre 12–256 karakter olmalı.'},400)}
 }
 if(body.action!=='login'||!login||login.length>254)return forbidden();
 const token=await loginAssistant(db,login,body.password);
 return token?session(token):reply({error:'Marka adı veya şifre hatalı.'},401);
}
