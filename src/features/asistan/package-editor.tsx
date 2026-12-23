"use client";
import {useState} from 'react';
import {ArrowUp,ArrowDown,Trash2,Plus} from 'lucide-react';
import type {AdminData} from '@/lib/server/asistan-data';
import {platformNames,groupNames,date} from './overview';

export type Draft={title:string;note?:string;platforms?:string[];mode:string;kind?:string|null;unit?:string;group?:string;limit:number;opening?:number};
type Save=(action:string,body?:object)=>Promise<boolean|undefined>;
type Plan=NonNullable<AdminData['view']['plan']>;
const modes:[string,string][]=[['auto','Otomatik (yayından sayılır)'],['manual','Elle girilir'],['target','Hedef (takipçi vb.)']];
const kinds:[string,string][]=[['reel','Reels / Shorts'],['story','Story'],['post','Gönderi'],['pin','Pinterest pin']];
export const blank:Draft={title:'',note:'',platforms:[],mode:'manual',kind:null,group:'content',limit:1,opening:0};

/** Shared fields for one package line. Pinterest pins stay manual until Pinterest publishing is connected. */
export function ItemFields({value,set,opening}:{value:Draft;set:(d:Draft)=>void;opening?:boolean}){
 const on=(p:string)=>(value.platforms||[]).includes(p);
 return <>
 <label>Kalem adı<input value={value.title} maxLength={80} required onChange={e=>set({...value,title:e.target.value})}/></label>
 <label>Sayım<select value={value.mode} onChange={e=>set({...value,mode:e.target.value,kind:e.target.value==='auto'?value.kind||'reel':value.kind,unit:e.target.value==='target'?'takipçi':'adet'})}>{modes.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>
 {value.mode==='auto'?<label>İçerik türü<select value={value.kind||'reel'} onChange={e=>set({...value,kind:e.target.value})}>{kinds.map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>:<label>Grup<select value={value.group||'content'} onChange={e=>set({...value,group:e.target.value})}>{Object.entries(groupNames).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label>}
 <label>{value.mode==='target'?'Hedef':'Limit'}<input type="number" min={0} max={100000} required value={value.limit} onChange={e=>set({...value,limit:Number(e.target.value)})}/></label>
 {opening&&value.mode!=='target'&&<label>Önceki kullanım<input type="number" min={0} max={100000} value={value.opening||0} onChange={e=>set({...value,opening:Number(e.target.value)})}/></label>}
 <fieldset className="ma-chips" aria-label="Platformlar">{Object.entries(platformNames).map(([k,l])=><label key={k}><input type="checkbox" checked={on(k)} onChange={()=>set({...value,platforms:on(k)?value.platforms!.filter(p=>p!==k):[...(value.platforms||[]),k]})}/>{l}</label>)}</fieldset>
 <textarea aria-label="Açıklama" placeholder="Müşteriye görünen açıklama (ör. haftada 5, hangi kanallarda yayınlanır)" maxLength={300} value={value.note||''} onChange={e=>set({...value,note:e.target.value})}/>
 </>;
}
function Row({item,save,first,last,active}:{item:Plan['items'][number];save:Save;first:boolean;last:boolean;active:boolean}){
 const [d,setD]=useState<Draft>({...item});
 const [actual,setActual]=useState(String(item.used??0)),[note,setNote]=useState('');
 const dirty=JSON.stringify([d.title,d.note,d.platforms,d.mode,d.kind,d.group,d.limit])!==JSON.stringify([item.title,item.note,item.platforms,item.mode,item.kind,item.group,item.limit]);
 return <div className="ma-item">
 <ItemFields value={d} set={setD}/>
 <div className="ma-item-actions" style={{gridColumn:'1/-1'}}>
  {item.mode==='target'?<small className="ma-grow">Ölçülen net artış: {item.measured==null?'—':item.measured}</small>:<form className="ma-line ma-wrap ma-grow" onSubmit={async e=>{e.preventDefault();if(await save('actual',{item:item.id,value:Number(actual),note}))setNote('')}}>
   <small>Gerçekleşen <b>{item.used} / {item.limit}</b>{item.mode==='auto'?' · yayınlardan otomatik':''}</small>
   {active&&<><input type="number" min={0} aria-label="Gerçekleşen" value={actual} onChange={e=>setActual(e.target.value)} style={{width:90}}/><input placeholder="Düzeltme nedeni" required maxLength={220} value={note} onChange={e=>setNote(e.target.value)}/><button className="button ghost" disabled={Number(actual)===item.used}>Gerçekleşeni kaydet</button></>}
  </form>}
  <button className="button ghost" type="button" aria-label="Yukarı" disabled={first} onClick={()=>save('itemMove',{id:item.id,dir:-1})}><ArrowUp size={15}/></button>
  <button className="button ghost" type="button" aria-label="Aşağı" disabled={last} onClick={()=>save('itemMove',{id:item.id,dir:1})}><ArrowDown size={15}/></button>
  <button className="button ghost" type="button" aria-label="Kaldır" onClick={()=>confirm(`"${item.title}" kalemi kaldırılsın mı? Geçmiş kayıtlar korunur.`)&&save('itemArchive',{id:item.id})}><Trash2 size={15}/></button>
  <button className="button primary" type="button" disabled={!dirty} onClick={()=>save('itemUpdate',{id:item.id,item:d})}>Kaydet</button>
 </div></div>;
}
export function PackageEditor({plan,save}:{plan:Plan;save:Save}){
 const [name,setName]=useState(plan.name),[add,setAdd]=useState<Draft|null>(null);
 return <section className="ma-card ma-stack">
 <div className="ma-line ma-wrap"><label className="ma-grow">Paket adı<input value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>{name!==plan.name&&<button className="button ghost" onClick={()=>save('periodName',{period:plan.id,name})}>Adı kaydet</button>}</div>
 <small>Hak dönemi {date(plan.from)} – {date(plan.to)} · Yönetim süresi {date(plan.start)} – {date(plan.end)}</small>
 <div className="ma-items">{plan.items.map((item,i)=><Row key={item.id+JSON.stringify([item.used,item.limit,item.title,item.position])} item={item} save={save} active={plan.active} first={i===0} last={i===plan.items.length-1}/>)}</div>
 {add?<form className="ma-item" onSubmit={async e=>{e.preventDefault();if(await save('itemAdd',{period:plan.id,item:add}))setAdd(null)}}><ItemFields value={add} set={setAdd}/><div className="ma-item-actions" style={{gridColumn:'1/-1'}}><button type="button" className="button ghost" onClick={()=>setAdd(null)}>Vazgeç</button><button className="button primary">Kalemi ekle</button></div></form>
 :<button className="button ghost" onClick={()=>setAdd({...blank})}><Plus size={15}/> Kalem ekle</button>}
 <small>Otomatik kalemler OpenPost’ta doğrulanan yayınlardan sayılır; aynı içerik birden çok kanala gitse de tek hak düşer. Gerçekleşen değişiklikleri açıklamayla kayda geçer.</small>
 </section>;
}
