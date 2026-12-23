"use client";
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowUp,ArrowDown,Trash2,Plus,Minus,X,Pencil,Check,CalendarPlus,RefreshCw,Hand,Target,Link2,FileStack,Copy,FilePlus2,ChevronRight} from 'lucide-react';
import type {AdminData} from '@/lib/server/asistan-data';
import {platformNames,groupNames,date} from './overview';

export type Draft={title:string;note?:string;platforms?:string[];mode:string;kind?:string|null;unit?:string;group?:string;limit:number;opening?:number};
type Save=(action:string,body?:object)=>Promise<boolean|undefined>;
type Plan=NonNullable<AdminData['view']['plan']>;
type Item=Plan['items'][number];
const modes:{key:string;title:string;hint:string;icon:typeof RefreshCw}[]=[
 {key:'auto',title:'Paylaşımlardan',hint:'Yayınlanınca kendiliğinden düşer',icon:RefreshCw},
 {key:'accounts',title:'Bağlı hesaplardan',hint:'Bağlanan her kanal 1 sayılır',icon:Link2},
 {key:'manual',title:'Elle',hint:'Tamamlayınca siz işaretlersiniz',icon:Hand},
 {key:'target',title:'Hedef',hint:'Takipçi gibi ölçülür',icon:Target},
];
const modeLabel:Record<string,string>={auto:'Otomatik',accounts:'Otomatik',manual:'Elle',target:'Hedef'};
const kinds:[string,string][]=[['reel','Reels / Shorts'],['story','Story'],['post','Gönderi']];
export const blank:Draft={title:'',note:'',platforms:[],mode:'manual',kind:null,group:'content',limit:1,opening:0};
const addDays=(day:string,n:number)=>{const d=new Date(day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const short=(s:string)=>new Date(s).toLocaleDateString('tr-TR',{day:'numeric',month:'short',timeZone:'Europe/Istanbul'});
const fields=(d:Draft)=>JSON.stringify([d.title,d.note||'',d.platforms||[],d.mode,d.kind||null,d.group||'content',d.limit,d.opening||0]);

/** Right-side panel; bottom sheet on phones. Escape and backdrop close it, unsaved edits ask first. */
function Drawer({title,onClose,dirty,children,foot}:{title:string;onClose:()=>void;dirty?:boolean;children:ReactNode;foot?:ReactNode}){
 const close=()=>{if(!dirty||confirm('Kaydedilmemiş değişiklikler silinsin mi?'))onClose()};
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};document.addEventListener('keydown',key);ref.current?.querySelector<HTMLElement>('input,textarea,button')?.focus();const o=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.removeEventListener('keydown',key);document.body.style.overflow=o}});
 return <div className="ma-drawer-back" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}>
  <div className="ma-drawer" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
   <header><h3>{title}</h3><button type="button" className="ma-icon-btn" aria-label="Kapat" onClick={close}><X size={18}/></button></header>
   <div className="ma-drawer-body">{children}</div>
   {foot&&<footer>{foot}</footer>}
  </div></div>;
}
function Stepper({value,set,min=0,label}:{value:number;set:(n:number)=>void;min?:number;label:string}){
 return <div className="ma-stepper"><button type="button" aria-label={label+' azalt'} disabled={value<=min} onClick={()=>set(value-1)}><Minus size={15}/></button><input type="number" inputMode="numeric" aria-label={label} min={min} max={100000} value={value} onChange={e=>set(Math.max(min,Number(e.target.value)||0))}/><button type="button" aria-label={label+' artır'} onClick={()=>set(value+1)}><Plus size={15}/></button></div>;
}
function Pills({list}:{list:string[]}){return list.length?<span className="ma-chips">{list.map(p=><i key={p} className={p}>{platformNames[p]||p}</i>)}</span>:null}

/** All fields of one package line, in the order a person decides them. */
export function ItemFields({value,set}:{value:Draft;set:(d:Draft)=>void}){
 const on=(p:string)=>(value.platforms||[]).includes(p);
 const mode=(m:string)=>set({...value,mode:m,kind:m==='auto'?value.kind&&value.kind!=='pin'?value.kind:'reel':null,unit:m==='target'?'takipçi':'adet',opening:m==='target'?0:value.opening});
 return <div className="ma-form">
  <label>Kalem adı<input value={value.title} maxLength={80} required placeholder="Ör. Reels / Shorts" onChange={e=>set({...value,title:e.target.value})}/></label>
  <fieldset><legend>Nasıl sayılır?</legend><div className="ma-modes">{modes.map(m=>{const Icon=m.icon;return <button type="button" key={m.key} aria-pressed={value.mode===m.key} className={value.mode===m.key?'on':''} onClick={()=>mode(m.key)}><Icon size={17}/><b>{m.title}</b><small>{m.hint}</small></button>})}</div></fieldset>
  {value.mode==='auto'&&<fieldset><legend>İçerik türü</legend><div className="ma-seg">{kinds.map(([k,l])=><button type="button" key={k} aria-pressed={value.kind===k} className={value.kind===k?'on':''} onClick={()=>set({...value,kind:k})}>{l}</button>)}</div></fieldset>}
  <fieldset><legend>Platformlar <small>{value.mode==='auto'?'(boş: tüm kanallar)':value.mode==='accounts'?'(bağlanması gerekenler)':''}</small></legend><div className="ma-toggles">{Object.entries(platformNames).map(([k,l])=><button type="button" key={k} aria-pressed={on(k)} className={(on(k)?'on ':'')+k} onClick={()=>set({...value,platforms:on(k)?value.platforms!.filter(p=>p!==k):[...(value.platforms||[]),k]})}>{on(k)&&<Check size={13}/>}{l}</button>)}</div></fieldset>
  <div className="ma-two"><label>{value.mode==='target'?'Hedef artış':'Paket hakkı'}<Stepper label={value.mode==='target'?'Hedef':'Hak'} value={value.limit} set={n=>set({...value,limit:n})}/></label>
  <label>Bölüm<select value={value.group||'content'} onChange={e=>set({...value,group:e.target.value})}>{Object.entries(groupNames).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label></div>
  <label>Müşteriye görünen açıklama<textarea maxLength={300} rows={2} placeholder="Ör. Haftada 5, Instagram ve YouTube’da yayınlanır" value={value.note||''} onChange={e=>set({...value,note:e.target.value})}/></label>
 </div>;
}

function ItemPanel({item,plan,save,onClose,index}:{item?:Item;plan:Plan;save:Save;onClose:()=>void;index:number}){
 const [d,setD]=useState<Draft>(item?{...item}:{...blank});
 const [actual,setActual]=useState(item?.used??0),[note,setNote]=useState('');
 const g=item?.growth,[base,setBase]=useState(g?.start??0);
 const baseDirty=!!item&&item.mode==='target'&&!!g&&base!==(g.start??0);
 const dirty=item?fields(d)!==fields({...item}):!!d.title.trim();
 const actualDirty=!!item&&item.mode!=='target'&&actual!==item.used;
 const submit=async()=>{
  if(!d.title.trim())return;
  if(item){if(dirty&&!await save('itemUpdate',{id:item.id,item:d}))return;if(actualDirty&&!await save('actual',{item:item.id,value:actual,note}))return;if(baseDirty&&!await save('baseline',{item:item.id,value:base}))return}
  else if(!await save('itemAdd',{period:plan.id,item:d}))return;
  onClose();
 };
 return <Drawer title={item?'Kalemi düzenle':'Yeni kalem'} dirty={dirty||actualDirty||baseDirty} onClose={onClose} foot={<>
  {item&&<div className="ma-line"><button type="button" className="ma-icon-btn" aria-label="Yukarı taşı" disabled={index===0} onClick={()=>save('itemMove',{id:item.id,dir:-1})}><ArrowUp size={16}/></button><button type="button" className="ma-icon-btn" aria-label="Aşağı taşı" disabled={index===plan.items.length-1} onClick={()=>save('itemMove',{id:item.id,dir:1})}><ArrowDown size={16}/></button><button type="button" className="ma-icon-btn danger" aria-label="Kalemi kaldır" onClick={async()=>{if(confirm(`"${item.title}" kaldırılsın mı? Geçmiş kayıtlar korunur.`)&&await save('itemArchive',{id:item.id}))onClose()}}><Trash2 size={16}/></button></div>}
  <span className="ma-grow"/><button type="button" className="button ghost" onClick={onClose}>Vazgeç</button><button type="button" className="button primary" disabled={!(dirty||actualDirty||baseDirty)||!d.title.trim()} onClick={submit}>{item?'Kaydet':'Kalemi ekle'}</button></>}>
  {item&&item.mode!=='target'&&<section className="ma-actual">
   <div className="ma-line"><div className="ma-grow"><b>Gerçekleşen</b><small>{item.mode==='auto'?'Paylaşımlardan sayıldı. Gerekirse düzeltin.':item.mode==='accounts'?'Bağlı hesaplardan sayıldı. Gerekirse düzeltin.':'Tamamlananları işaretleyin.'}</small></div><Stepper label="Gerçekleşen" value={actual} set={setActual}/></div>
   {actualDirty&&<input placeholder="Açıklama (isteğe bağlı)" maxLength={220} value={note} onChange={e=>setNote(e.target.value)}/>}
   {item.entries.length>0&&<ul className="ma-history">{item.entries.slice(0,5).map((e,j)=><li key={j}><span>{short(e.at)}</span><span className="ma-grow">{e.title}</span><b className={e.amount<0?'neg':''}>{e.amount>0?'+':''}{e.amount}</b></li>)}{item.entries.length>5&&<li><small>+{item.entries.length-5} kayıt daha</small></li>}</ul>}
  </section>}
  {item&&item.mode==='target'&&g&&<section className="ma-actual">
   <div className="ma-line"><div className="ma-grow"><b>Başlangıç</b><small>Takipçi & abone toplamı</small></div><Stepper label="Başlangıç" value={base} set={setBase}/></div>
   <div className="ma-line"><div className="ma-grow"><b>Güncel</b><small>{g.day?short(g.day):'Ölçüm bekleniyor'}</small></div><b>{g.current==null?'—':g.current.toLocaleString('tr-TR')}</b></div>
   <div className="ma-line"><div className="ma-grow"><b>Artış</b></div><b>{g.current==null?'—':`${g.current-base>0?'+':''}${(g.current-base).toLocaleString('tr-TR')}`}</b></div>
  </section>}
  <ItemFields value={d} set={setD}/>
 </Drawer>;
}

function Row({item,save,open,undo}:{item:Item;save:Save;open:()=>void;undo:(item:Item,before:number,n:number)=>void}){
 const target=item.mode==='target',used=target?item.measured??null:item.used??0;
 const pct=item.limit?Math.max(0,Math.min(100,Math.round(((used??0)*100)/item.limit))):0,done=!target&&item.limit>0&&(used??0)>=item.limit,extra=!target&&(used??0)>item.limit;
 const step=async(n:number)=>{const before=item.used??0;if(await save('actual',{item:item.id,value:before+n,note:''}))undo(item,before,n)};
 return <li className={'ma-row'+(done?' done':'')}>
  <button type="button" className="ma-row-main" onClick={open} aria-label={`${item.title} düzenle`}>
   <span className="ma-row-title"><b>{item.title}</b><Pills list={item.platforms}/></span>
   <span className="ma-row-bar"><i style={{width:pct+'%'}}/></span>
   <span className="ma-row-count">{target?<>{used==null?'—':(used>0?'+':'')+used.toLocaleString('tr-TR')} <small>/ +{item.limit}</small></>:<>{done?<Check size={14}/>:null}{used} <small>/ {item.limit}</small></>}{extra&&<em>+{(used??0)-item.limit} ek</em>}</span>
  </button>
  {item.mode==='manual'?<span className="ma-quick"><button type="button" aria-label={item.title+' bir azalt'} disabled={!item.used} onClick={()=>step(-1)}><Minus size={15}/></button><button type="button" aria-label={item.title+' bir artır'} onClick={()=>step(1)}><Plus size={15}/></button></span>
  :<span className={'ma-tag '+item.mode}>{modeLabel[item.mode]}</span>}
  <ChevronRight className="ma-row-go" size={16} aria-hidden/>
 </li>;
}

function Summary({plan,save,counted,newPeriod}:{plan:Plan;save:Save;counted:AdminData['counted'];newPeriod:()=>void}){
 const [name,setName]=useState(plan.name),[edit,setEdit]=useState(false),[dates,setDates]=useState(false);
 const [dd,setDd]=useState({from:plan.from,to:plan.to,start:plan.start,end:plan.end}),set=(k:keyof typeof dd,v:string)=>setDd({...dd,[k]:v});
 const okDates=dd.start<=dd.from&&dd.from<=dd.to&&dd.to<=dd.end,changed=dd.from!==plan.from||dd.to!==plan.to||dd.start!==plan.start||dd.end!==plan.end;
 const list=plan.items.filter(i=>i.mode!=='target'),used=list.reduce((n,i)=>n+Math.min(i.used??0,i.limit),0),limit=list.reduce((n,i)=>n+i.limit,0),pct=limit?Math.round(used*100/limit):0;
 const left=Math.max(0,Math.round((Date.parse(plan.to)-Date.parse(new Date().toISOString().slice(0,10)))/864e5));
 return <section className="ma-card ma-sum">
  <div className="ma-line ma-wrap ma-sum-top">
   <div className="ma-grow ma-sum-title">{edit?<form className="ma-line" onSubmit={async e=>{e.preventDefault();if(await save('periodName',{period:plan.id,name}))setEdit(false)}}><input autoFocus aria-label="Paket adı" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/><button className="ma-icon-btn" aria-label="Adı kaydet"><Check size={16}/></button><button type="button" className="ma-icon-btn" aria-label="Vazgeç" onClick={()=>{setName(plan.name);setEdit(false)}}><X size={16}/></button></form>
    :<h3 className="ma-line">{plan.name}<button type="button" className="ma-icon-btn" aria-label="Paket adını düzenle" onClick={()=>setEdit(true)}><Pencil size={14}/></button></h3>}
    <small>{short(plan.from)} – {date(plan.to)} · {plan.active?`${left} gün kaldı`:'Dönem aktif değil'} · Yönetim {short(plan.start)} – {date(plan.end)}</small></div>
   <span className="ma-line ma-sum-actions"><button type="button" className="button ghost" onClick={()=>{setDd({from:plan.from,to:plan.to,start:plan.start,end:plan.end});setDates(!dates)}}><CalendarPlus size={15}/> Tarihleri düzenle</button>
   <button type="button" className="button ghost" onClick={newPeriod}><FilePlus2 size={15}/> Yeni dönem</button></span>
  </div>
  {dates&&<form className="ma-form ma-inline" onSubmit={async e=>{e.preventDefault();if(okDates&&changed&&await save('periodDates',{period:plan.id,dates:dd}))setDates(false)}}>
   <div className="ma-two"><label>Paket başlangıcı<input type="date" value={dd.from} required onChange={e=>set('from',e.target.value)}/></label><label>Paket bitişi<input type="date" min={dd.from} value={dd.to} required onChange={e=>set('to',e.target.value)}/></label></div>
   <div className="ma-two"><label>Yönetim başlangıcı<input type="date" max={dd.from} value={dd.start} required onChange={e=>set('start',e.target.value)}/></label><label>Yönetim bitişi<input type="date" min={dd.to} value={dd.end} required onChange={e=>set('end',e.target.value)}/></label></div>
   {!okDates&&<small className="ma-warn">Tarih sırası: yönetim başlangıcı ≤ paket başlangıcı ≤ paket bitişi ≤ yönetim bitişi.</small>}
   <div className="ma-line"><span className="ma-grow"/><button type="button" className="button ghost" onClick={()=>setDates(false)}>Vazgeç</button><button className="button primary" disabled={!okDates||!changed}>Kaydet</button></div>
  </form>}
  <div className="ma-sum-bar"><span><i style={{width:pct+'%'}}/></span><b>%{pct}</b></div>
  {counted&&<small className="ma-muted"><RefreshCw size={12}/> Paylaşımlardan otomatik · bu dönem {counted.posts} kanal yayını → {counted.contents} içerik{counted.checked?` · son kontrol ${new Date(counted.checked).toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}`:''}</small>}
 </section>;
}

/** Three steps: pick a starting list, set dates, review lines. Detailed edits happen after the period exists. */
function NewPeriod({data,plan,save,onClose}:{data:AdminData;plan:Plan|null;save:Save;onClose:()=>void}){
 const today=data.view.today,first=plan?addDays(plan.to,1):today;
 const [step,setStep]=useState(0),[name,setName]=useState(''),[items,setItems]=useState<Draft[]>([]);
 const [from,setFrom]=useState(first),[to,setTo]=useState(addDays(first,27));
 const [start,setStart]=useState(plan?.start||first),[end,setEnd]=useState(plan&&plan.end>addDays(first,27)?plan.end:addDays(first,27));
 const pick=(t:{name:string;items:Draft[]}|null)=>{setName(t?t.name.replace(/ · (teklif|önceki dönem)$/,''):'');setItems(t?t.items.map(i=>({...i,opening:0})):[]);setStep(1)};
 const icons=[FileStack,Copy];
 const ok=from<=to&&start<=from&&to<=end&&!!name.trim();
 return <Drawer title={plan?'Yeni dönem başlat':'Paket tanımla'} dirty={step>0} onClose={onClose} foot={<>
  <span className="ma-steps">{['Başlangıç','Tarihler','Kalemler'].map((s,i)=><i key={s} className={i===step?'on':i<step?'ok':''}>{i+1}. {s}</i>)}</span><span className="ma-grow"/>
  {step>0&&<button type="button" className="button ghost" onClick={()=>setStep(step-1)}>Geri</button>}
  {step===1&&<button type="button" className="button primary" disabled={!ok} onClick={()=>setStep(2)}>Devam</button>}
  {step===2&&<button type="button" className="button primary" disabled={!items.length||!ok} onClick={async()=>{if(await save('period',{plan:{name,items,start,end,from,to}}))onClose()}}>Dönemi başlat</button>}</>}>
  {step===0&&<div className="ma-choices">{data.templates.map((t,i)=>{const Icon=icons[Math.min(i,1)];return <button type="button" key={i} onClick={()=>pick(t)}><Icon size={20}/><b>{t.name.replace(/ · (teklif|önceki dönem)$/,'')}</b><small>{i===0?'Teklifteki kalemler':'Önceki dönemin kalemleri'} · {t.items.length} kalem</small></button>})}
   <button type="button" onClick={()=>pick(null)}><FilePlus2 size={20}/><b>Boş başla</b><small>Kalemleri kendiniz ekleyin</small></button></div>}
  {step===1&&<div className="ma-form">
   <label>Paket adı<input value={name} maxLength={80} required onChange={e=>setName(e.target.value)}/></label>
   <div className="ma-two"><label>Hak dönemi başlangıcı<input type="date" value={from} onChange={e=>{const v=e.target.value;setFrom(v);setTo(addDays(v,27));if(start>v)setStart(v);if(end<addDays(v,27))setEnd(addDays(v,27))}}/></label><label>Hak dönemi bitişi<input type="date" min={from} value={to} onChange={e=>setTo(e.target.value)}/></label></div>
   <small className="ma-muted">Bitiş 4 hafta sonrası olarak önerildi. Haklar bu aralıkta kullanılır, devretmez.</small>
   <div className="ma-two"><label>Yönetim başlangıcı<input type="date" max={from} value={start} onChange={e=>setStart(e.target.value)}/></label><label>Yönetim bitişi<input type="date" min={to} value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
   {!ok&&<small className="ma-warn">Tarih sırası: yönetim başlangıcı ≤ hak dönemi ≤ yönetim bitişi.</small>}
  </div>}
  {step===2&&<div className="ma-form">
   <small className="ma-muted">Hakları gözden geçirin. Ayrıntılar dönem başladıktan sonra da düzenlenebilir. Dönem başındaki paylaşımlar otomatik sayılır.</small>
   <ul className="ma-rows compact">{items.map((it,i)=><li className="ma-row" key={i}><span className="ma-row-title ma-grow"><b>{it.title}</b><small>{modeLabel[it.mode]}{it.kind?` · ${kinds.find(k=>k[0]===it.kind)?.[1]||it.kind}`:''}</small></span><Stepper label={it.title+' hakkı'} value={it.limit} set={n=>setItems(items.map((x,j)=>j===i?{...x,limit:n}:x))}/><button type="button" className="ma-icon-btn danger" aria-label={it.title+' çıkar'} onClick={()=>setItems(items.filter((_,j)=>j!==i))}><Trash2 size={15}/></button></li>)}</ul>
   <AddInline add={d=>setItems([...items,d])}/>
  </div>}
 </Drawer>;
}
function AddInline({add}:{add:(d:Draft)=>void}){
 const [d,setD]=useState<Draft|null>(null);
 if(!d)return <button type="button" className="button ghost" onClick={()=>setD({...blank})}><Plus size={15}/> Kalem ekle</button>;
 return <div className="ma-card ma-form"><ItemFields value={d} set={setD}/><div className="ma-line"><span className="ma-grow"/><button type="button" className="button ghost" onClick={()=>setD(null)}>Vazgeç</button><button type="button" className="button primary" disabled={!d.title.trim()} onClick={()=>{add(d);setD(null)}}>Listeye ekle</button></div></div>;
}

export function PackageEditor({data,save}:{data:AdminData;save:Save}){
 const plan=data.view.plan;
 const [panel,setPanel]=useState<string|null>(null),[wizard,setWizard]=useState(false);
 const [toast,setToast]=useState<{text:string;item?:string;before?:number}|null>(null);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(null),5000);return()=>clearTimeout(t)},[toast]);
 if(!plan)return <section className="ma-card ma-empty"><FileStack size={26}/><h3>Henüz paket yok</h3><small>Teklif şablonuyla birkaç adımda tanımlayın.</small><button type="button" className="button primary" onClick={()=>setWizard(true)}>Paket tanımla</button>{wizard&&<NewPeriod data={data} plan={null} save={save} onClose={()=>setWizard(false)}/>}</section>;
 const index=plan.items.findIndex(i=>i.id===panel),item=index>=0?plan.items[index]:undefined;
 return <>
  <Summary key={plan.id+plan.name+plan.from+plan.to+plan.start+plan.end} plan={plan} save={save} counted={data.counted} newPeriod={()=>setWizard(true)}/>
  <section className="ma-card ma-pkg">
   {Object.keys(groupNames).map(g=>{const list=plan.items.filter(i=>(i.group||'content')===g);return list.length?<div key={g}><h4>{groupNames[g]}</h4><ul className="ma-rows">{list.map(i=><Row key={i.id} item={i} save={save} open={()=>setPanel(i.id)} undo={(it,before,n)=>setToast({text:`${it.title}: ${before} → ${before+n}`,item:it.id,before})}/>)}</ul></div>:null})}
   {!plan.items.length&&<small className="ma-muted">Bu dönemde kalem yok.</small>}
   <button type="button" className="button ghost ma-add" onClick={()=>setPanel('new')}><Plus size={15}/> Kalem ekle</button>
  </section>
  {toast&&<div className="ma-toast" role="status"><span>{toast.text}</span>{toast.item&&<button type="button" onClick={async()=>{const t=toast;setToast(null);await save('actual',{item:t.item,value:t.before,note:'Geri alındı'})}}>Geri al</button>}</div>}
  {(item||panel==='new')&&<ItemPanel key={panel+JSON.stringify(item?[item.used,item.position,item.title,item.growth?.start]:[])} item={item} index={index} plan={plan} save={save} onClose={()=>setPanel(null)}/>}
  {wizard&&<NewPeriod data={data} plan={plan} save={save} onClose={()=>setWizard(false)}/>}
 </>;
}
