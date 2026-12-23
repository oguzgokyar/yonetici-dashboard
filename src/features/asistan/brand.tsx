"use client";
import {useState} from 'react';
import Image from 'next/image';
import {BadgeCheck,Palette,ImageIcon,Target,CalendarRange,Download,ChevronRight,Instagram,Youtube,Facebook,ArrowRight} from 'lucide-react';
import type {BrandKit,BrandCard} from '@/lib/server/asistan-data';
const src=(project:string,key:string,size?:'s')=>`/api/asistan?project=${encodeURIComponent(project)}&visual=${key}${size?'&size=s':''}`;
function Logo({kit,project}:{kit:BrandKit;project:string}){
 const [broken,setBroken]=useState(false);
 return <span className="ma-logo">{kit.logo&&!broken?<Image width={64} height={64} unoptimized alt={kit.name+' logosu'} src={src(project,'logo','s')} onError={()=>setBroken(true)}/>:<b>{kit.name.slice(0,1).toLocaleUpperCase('tr-TR')}</b>}</span>;
}
const channelIcon:Record<string,typeof Instagram>={instagram:Instagram,youtube:Youtube,facebook:Facebook};
const channelName:Record<string,string>={instagram:'Instagram',youtube:'YouTube',facebook:'Facebook'};
const num=(n:number|null)=>n==null?'—':n.toLocaleString('tr-TR');
const shortDate=(s:string)=>new Date(s+'T12:00:00Z').toLocaleDateString('tr-TR',{day:'numeric',month:'short'});
function CardLogo({c}:{c:BrandCard}){
 const [broken,setBroken]=useState(false);
 return <span className="ma-bc-logo">{c.logo&&!broken?<Image width={56} height={56} unoptimized alt={c.name+' logosu'} src={src(c.id,'logo','s')} onError={()=>setBroken(true)}/>:<b>{c.name.slice(0,1).toLocaleUpperCase('tr-TR')}</b>}</span>;
}
export function BrandCards({cards}:{cards:BrandCard[]}){
 return <div className="ma-bc-grid">{cards.map(c=>{
  const p=c.plan,pct=p&&p.limit?Math.min(100,Math.round(p.used/p.limit*100)):0;
  return <a key={c.id} className="ma-bc" href={'/markalar/'+encodeURIComponent(c.id)} style={c.color?{['--bc' as string]:c.color}:undefined}>
   <span className="ma-bc-band" aria-hidden/>
   <div className="ma-bc-head"><CardLogo c={c}/><div className="ma-grow"><h3>{c.name}</h3>{c.industry&&<p>{c.industry}</p>}</div>
    {c.platforms.length>0&&<span className="ma-bc-ch">{c.platforms.map(x=>{const I=channelIcon[x];return I?<I key={x} size={15} aria-label={channelName[x]}/>:null})}</span>}</div>
   <div className="ma-bc-stats"><div><strong>{num(c.followers)}</strong><span>Takipçi & abone</span></div><div><strong>{num(c.views)}</strong><span>Görüntülenme · 30 gün</span></div></div>
   {p?<div className="ma-bc-plan"><div><span>{p.name}</span><small>{p.active?`${Math.round(p.remaining)} gün kaldı`:`${shortDate(p.from)} – ${shortDate(p.to)}`}</small></div>
    {p.limit>0&&<><div className="ma-bc-bar"><i style={{width:pct+'%'}}/></div><small>{p.used} / {p.limit} içerik hazır</small></>}</div>
    :<div className="ma-bc-plan"><small>Aktif paket yok</small></div>}
   <span className="ma-bc-open">Markayı aç <ArrowRight size={15}/></span>
  </a>})}</div>;
}
export function Welcome({kit,project,go}:{kit:BrandKit;project:string;go:()=>void}){
 const hour=Number(new Date().toLocaleString('en-US',{hour:'numeric',hour12:false,timeZone:'Europe/Istanbul'}));
 const greet=hour<6?'İyi geceler':hour<12?'Günaydın':hour<18?'İyi günler':'İyi akşamlar';
 const promise=kit.value.find(v=>/Değer/.test(v.label))?.value;
 return <section className="ma-card ma-welcome"><div className="ma-line ma-wrap"><Logo kit={kit} project={project}/><div className="ma-grow"><small>{greet}, hoş geldiniz</small><h2>{kit.name}</h2>{kit.industry&&<span className="ma-tag">{kit.industry}</span>}</div>{kit.colors.length>0&&<div className="ma-swatches" aria-label="Marka renkleri">{kit.colors.map(c=><i key={c.value} title={`${c.label} ${c.value}`} style={{background:c.value}}/>)}</div>}</div>
 {(promise||kit.description)&&<p className="ma-clamp">{promise||kit.description}</p>}
 <button className="ma-link" onClick={go}>Marka kimliğini gör <ChevronRight size={14}/></button></section>;
}
function Empty({children}:{children:string}){return <p className="ma-empty">{children}</p>}
function Long({text}:{text:string}){
 const [open,setOpen]=useState(false);const long=text.length>420;
 return <><p className={'ma-pre'+(long&&!open?' ma-clamp6':'')}>{text}</p>{long&&<button className="ma-link" onClick={()=>setOpen(!open)}>{open?'Daralt':'Devamını oku'}</button>}</>;
}
export function BrandPage({kit,project}:{kit:BrandKit|null;project:string}){
 const [zoom,setZoom]=useState<BrandKit['gallery'][number]|null>(null);
 if(!kit)return <Empty>Marka bilgileri bulunamadı.</Empty>;
 const groups=[...new Set(kit.gallery.map(g=>g.category))];
 const head=(Icon:typeof Palette,title:string,note?:string)=><div className="ma-line ma-sec"><span className="ma-icon"><Icon size={19}/></span><div className="ma-grow"><h3>{title}</h3>{note&&<small>{note}</small>}</div></div>;
 return <div className="ma-stack">
 <section className="ma-card ma-welcome ma-line ma-wrap ma-idhead"><Logo kit={kit} project={project}/><div className="ma-grow"><small>Marka kimliği</small><h2>{kit.name}</h2></div><span className="ma-pill ma-readonly"><BadgeCheck size={14}/> Ajansınız tarafından hazırlanır</span></section>
 <div className="ma-two">
 <section className="ma-card">{head(BadgeCheck,'Marka Bilgileri')}{kit.info.length?<dl className="ma-dl">{kit.info.map(x=><div key={x.label}><dt>{x.label}</dt><dd className="ma-pre">{x.label==='Web sitesi'&&/^https?:\/\//i.test(x.value)?<a href={x.value} target="_blank" rel="noreferrer noopener">{x.value.replace(/^https?:\/\//,'')}</a>:x.value}</dd></div>)}</dl>:<Empty>Marka bilgileri henüz girilmedi.</Empty>}
 {kit.colors.length>0&&<><h4>Renk paleti</h4><div className="ma-palette">{kit.colors.map(c=><div key={c.value}><i style={{background:c.value}}/><small>{c.label}</small><b>{c.value.toUpperCase()}</b></div>)}</div></>}</section>
 <section className="ma-card">{head(Target,'Marka Değer Vaadi & Niş Özeti','Marka stratejisi')}{kit.value.length?<div className="ma-stack">{kit.value.map(x=><div key={x.label}><h4>{x.label}</h4><Long text={x.value}/></div>)}</div>:<Empty>Marka stratejisi hazırlandığında burada görünecek.</Empty>}</section>
 </div>
 <section className="ma-card">{head(ImageIcon,'Marka Görselleri',kit.gallery.length?`${kit.gallery.length} görsel`:undefined)}{kit.gallery.length?groups.map(g=><div key={g}><h4>{g}</h4><div className="ma-gallery">{kit.gallery.filter(x=>x.category===g).map(x=><button key={x.type} className="ma-visual" title={x.title} onClick={()=>setZoom(x)}><span><Image fill unoptimized sizes="240px" alt={x.title} src={src(project,x.type,'s')}/></span><small>{x.title}</small></button>)}</div></div>):<Empty>Marka görselleri hazırlandığında burada görünecek.</Empty>}</section>
 <section className="ma-card">{head(CalendarRange,'7 Günlük Örnek İçerik Akış Rutini')}<Empty>Haftalık içerik rutini hazırlanıyor. Yakında burada görünecek.</Empty></section>
 {zoom&&<div className="ma-modal" role="dialog" aria-modal="true" aria-label={zoom.title} onClick={()=>setZoom(null)}><figure onClick={e=>e.stopPropagation()}><Image width={1200} height={1200} unoptimized alt={zoom.title} src={src(project,zoom.type)}/><figcaption className="ma-line ma-wrap"><span className="ma-grow"><b>{zoom.title}</b><small>{zoom.size}</small></span><a className="button ghost" href={src(project,zoom.type)} download={`${kit.name}-${zoom.type}.webp`}><Download size={15}/> İndir</a><button className="button primary" onClick={()=>setZoom(null)}>Kapat</button></figcaption></figure></div>}
 </div>;
}
