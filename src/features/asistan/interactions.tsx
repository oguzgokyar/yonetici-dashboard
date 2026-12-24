"use client";
import {useEffect,useState} from 'react';
import {Instagram,Youtube,Facebook,MessageCircle,Mail,ArrowUpRight,Inbox} from 'lucide-react';
import type {InteractionPage} from '@/lib/server/asistan-interactions';
const labels:Record<string,string>={all:'Tümü',instagram:'Instagram',facebook:'Facebook',youtube:'YouTube'};
const icons={instagram:Instagram,facebook:Facebook,youtube:Youtube} as const;
const notices:Record<string,string>={pending:'Henüz bağlı kanal yok.',permission_required:'OpenPost hesap izni gerekli.',partial:'Bazı kayıtlar alınamadı.',rate_limited:'İstek sınırına ulaşıldı. Biraz sonra tekrar deneyin.',unavailable:'Veri şu an alınamıyor.'};
const ago=(at:string)=>{
 const m=Math.max(0,Math.round((Date.now()-Date.parse(at))/60000));
 if(m<60)return m<1?'şimdi':`${m} dk`;const h=Math.round(m/60);if(h<24)return `${h} sa`;const d=Math.round(h/24);
 return d<7?`${d} g`:new Date(at).toLocaleDateString('tr-TR',{timeZone:'Europe/Istanbul',day:'numeric',month:'short'});
};
export function Interactions({project}:{project:string}){
 const [dm,select]=useState(false),[filter,setFilter]=useState('all');
 const [data,setData]=useState<InteractionPage>();
 useEffect(()=>{
  const abort=new AbortController();let busy=false;
  async function refresh(){
   if(document.hidden||busy)return;
   busy=true;
   try{
    const query=new URLSearchParams({project,interactions:dm?'messages':'comments'});
    const r=await fetch('/api/asistan?'+query,{cache:'no-store',signal:abort.signal});
    if(r.status===403&&dm&&!abort.signal.aborted){select(false);setData(undefined);return}
    if(!r.ok)throw Error();
    const page=await r.json();if(!abort.signal.aborted)setData(page);
   }catch{if(!abort.signal.aborted)setData({state:'unavailable',rows:[],canReadMessages:false})}
   finally{busy=false}
  }
  void refresh();const timer=setInterval(refresh,(dm?5:15)*60000);
  window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);
  return()=>{abort.abort();clearInterval(timer);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh)};
 },[project,dm]);
 const all=data?.rows??[];
 const rows=all.filter(r=>filter==='all'||r.platform===filter);
 const platforms=['all',...(dm?['instagram','facebook']:['instagram','facebook','youtube'])].filter(p=>p==='all'||all.some(r=>r.platform===p));
 const tab=(m:boolean)=>{if(m!==dm){setData(undefined);select(m);setFilter('all')}};
 const notice=data&&notices[data.state];
 return <section className="ma-ix">
 <header className="ma-ix-head"><div><h2>Etkileşimler</h2><small>{dm?'Son 30 günün konuşmaları':'Son 30 günde gönderilere gelen yorumlar'} · Yanıtlar platform uygulamasından verilir</small></div>
 <div className="ma-ix-tabs" role="tablist">
  <button role="tab" aria-selected={!dm} className={!dm?'on':''} onClick={()=>tab(false)}><MessageCircle size={15}/>Yorumlar</button>
  {(dm||data?.canReadMessages)&&<button role="tab" aria-selected={dm} className={dm?'on':''} onClick={()=>tab(true)}><Mail size={15}/>Mesajlar</button>}
 </div></header>
 {platforms.length>2&&<nav className="ma-ix-chips" aria-label="Platform">{platforms.map(p=>{const Icon=p==='all'?null:icons[p as keyof typeof icons];const n=p==='all'?all.length:all.filter(r=>r.platform===p).length;
  return <button key={p} aria-pressed={filter===p} className={filter===p?'on':''} onClick={()=>setFilter(p)}>{Icon&&<Icon size={14}/>}{labels[p]}<span>{n}</span></button>})}</nav>}
 {notice&&data.state!=='pending'&&<p className="ma-ix-note" role="status">{notice}</p>}
 {!data?<div className="ma-ix-list" aria-busy="true">{[0,1,2].map(i=><div key={i} className="ma-ix-row ma-ix-skel"><i/><div><b/><span/></div></div>)}</div>
 :!rows.length?<div className="ma-ix-empty"><Inbox size={28}/><strong>{data.state==='pending'?notices.pending:`Henüz ${dm?'mesaj':'yorum'} yok`}</strong><small>{dm?'Yeni konuşmalar burada görünür.':'Son 30 günde gelen yorumlar burada görünür.'}</small></div>
 :<ul className="ma-ix-list">{rows.map((r,i)=>{const Icon=icons[r.platform as keyof typeof icons]??MessageCircle;const name=r.author||'Kullanıcı';
  const body=<><span className={'ma-ix-avatar '+r.platform}>{name.trim().charAt(0).toLocaleUpperCase('tr-TR')}<i><Icon size={10}/></i></span>
   <div className="ma-ix-body"><div className="ma-ix-meta"><strong>{name}</strong><time dateTime={r.at} title={new Date(r.at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul'})}>{ago(r.at)}</time>{r.unread>0&&<em>{r.unread}</em>}</div>
   <p>{r.text||'Önizleme yok'}</p>{r.title&&<small>{r.title}</small>}</div>
   {r.href&&<ArrowUpRight className="ma-ix-go" size={16}/>}</>;
  return <li key={i}>{r.href?<a className="ma-ix-row" href={r.href} target="_blank" rel="noopener noreferrer" aria-label={`${name}: ${dm?'gelen kutusunu':'gönderiyi'} aç`}>{body}</a>:<div className="ma-ix-row">{body}</div>}</li>})}</ul>}
 </section>;
}
