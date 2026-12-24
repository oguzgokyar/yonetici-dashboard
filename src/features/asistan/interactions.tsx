"use client";
import {useEffect,useState} from 'react';
import type {InteractionPage} from '@/lib/server/asistan-interactions';
const labels:Record<string,string>={all:'Tümü',instagram:'Instagram',facebook:'Facebook',youtube:'YouTube'};
const notices:Record<string,string>={pending:'Henüz ölçülen yayın yok.',permission_required:'OpenPost hesap izni gerekli.',partial:'Bazı kayıtlar alınamadı.',rate_limited:'İstek sınırına ulaşıldı. Daha sonra tekrar deneyin.',unavailable:'Veri şu an alınamıyor.'};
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
 const rows=data?.rows.filter(r=>filter==='all'||r.platform===filter)??[];
 return <section className="ma-stack"><h2>Etkileşimler</h2>
 <div className="ma-line ma-wrap"><div className="ma-segments">{[false,true].map(m=>m&&!dm&&!data?.canReadMessages?null:<button key={String(m)} aria-pressed={dm===m} className={dm===m?'on':''} onClick={()=>{if(m!==dm){setData(undefined);select(m);setFilter('all')}}}>{m?'Mesajlar':'Yorumlar'}</button>)}</div>
 <select value={filter} aria-label="Platform" onChange={e=>setFilter(e.target.value)}>{Object.entries(labels).map(([k,v])=>dm&&k==='youtube'?null:<option key={k} value={k}>{v}</option>)}</select></div>
 <small>{dm?'Son 30 günün konuşmaları · Yanıtlamak için gelen kutusunu açın.':'Son 30 günde tüm gönderilere gelen yorumlar · Yanıtlamak için gönderiyi açın.'}</small>
 {!data?<p role="status">Yükleniyor…</p>:notices[data.state]?<p role="status">{notices[data.state]}</p>:!rows.length?<p>Bu seçimde {dm?'mesaj':'yorum'} yok.</p>:null}
 {rows.map((r,i)=><article key={i} className="ma-card ma-stack" style={{overflowWrap:'anywhere'}}>
 <div className="ma-line ma-wrap"><b>{r.author||'Kullanıcı'}</b><small>{labels[r.platform]} · {new Date(r.at).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',dateStyle:'medium',timeStyle:'short'})}</small>{r.unread>0&&<b>{r.unread} okunmamış</b>}</div>
 <p>{r.text||'Önizleme yok'}</p>{r.title&&<small>{r.title}</small>}
 {r.href?<a className="ma-link" href={r.href} target="_blank" rel="noopener noreferrer">{dm?'Gelen kutusunu aç':'Gönderiyi aç'} ↗</a>:<small>Gönderi bağlantısı yok.</small>}
 </article>)}
 </section>;
}
