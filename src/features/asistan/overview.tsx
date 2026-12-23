"use client";
import {useState} from 'react';
import Image from 'next/image';
import {ExternalLink,Instagram,Youtube,Facebook,ImageIcon,Video,CalendarDays,ChevronRight} from 'lucide-react';
import type {Overview} from '@/lib/server/asistan-data';
import './asistan.css';
export const platforms=['instagram','youtube','facebook'];
export const titles=['Instagram','YouTube','Facebook'];
export const services=['Gönderi','Reels / Shorts','Hikâye','Özel içerik'];
export const pages=['Genel Bakış','Kanallar','Paketim'];
const icons=[Instagram,Youtube,Facebook];
type Channel=Overview['channels'][number];
type Post=Channel['posts'][number];
const number=(n?:number|null)=>n==null?'—':n.toLocaleString('tr-TR');
export const date=(s?:string|null)=>s?new Date(s).toLocaleDateString('tr-TR',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Istanbul'}):'—';
export function statusText(s?:string|null){return ({ok:'Ölçüm alındı',failed:'Veri alınamadı',pending:'İlk ölçüm bekleniyor',accessNotConfigured:'YouTube Analytics erişimi gerekli',permission_required:'Hesap izni gerekli',feature_disabled:'OpenPost analitiği kapalı',rate_limited:'Güncelleme sınırına ulaşıldı'} as Record<string,string>)[s||'']||'Veri bağlantısı yok'}
function Account({a}:{a:Channel}){
 const i=platforms.indexOf(a.platform),Icon=icons[i];const handle=(a.profile||a.name).replace(/^@/,'');
 const url=/^[\w.\-]+$/.test(handle)?['https://www.instagram.com/','https://www.youtube.com/@','https://www.facebook.com/'][i]+encodeURIComponent(handle):'';
 return <div className="ma-line"><span className={'ma-icon '+a.platform}><Icon size={20}/></span><div className="ma-grow"><strong>{titles[i]}</strong><small>{a.profile||a.name}</small></div>{url&&<a href={url} target="_blank" rel="noreferrer" aria-label={`${titles[i]} hesabını aç`}><ExternalLink size={16}/></a>}</div>
}
function Publication({p,project}:{p:Post;project?:string}){
 const Icon=p.format==='video'?Video:ImageIcon;
 return <div className="ma-line ma-post"><span className="ma-icon"><Icon size={18}/>{project&&<Image width={40} height={40} unoptimized alt="" loading="lazy" src={`/api/asistan?project=${encodeURIComponent(project)}&cover=${encodeURIComponent(p.id)}`} onError={e=>e.currentTarget.hidden=true}/>}</span><div className="ma-grow"><strong>{p.title||'Paylaşım'}</strong><small>{titles[platforms.indexOf(p.platform)]} · {new Date(p.at).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'})}</small>{p.views!=null&&<small>{number(p.views)} görüntülenme {p.likes!=null&&` · ${number(p.likes)} beğeni`}</small>}</div>{p.url&&<a href={p.url} aria-label="Paylaşımı aç" target="_blank" rel="noreferrer"><ExternalLink size={16}/></a>}</div>
}
function ChannelCard({a,project}:{a:Channel;project?:string}){
 const s=a.stats,values=s?.series.map(t=>t.value)??[],min=Math.min(...values),range=Math.max(...values)-min;
 const recent=a.posts.filter(p=>p.state==='published').slice(0,2);
 const delta=s?.netChange;
 return <article className="ma-card"><Account a={a}/>{a.platform==='facebook'?<p className="ma-hint">Facebook için yalnızca yayınlar gösteriliyor.</p>:<><div className="ma-number">{number(s?.followers)} <small>{a.platform==='youtube'?'abone':'takipçi'}</small></div>
 {delta!=null?<small className={delta<0?'ma-down':'ma-up'}>{delta>0?'+':''}{number(delta)} net değişim · {date(s?.series[0].date)} itibarıyla</small>:<small>{s?.followers!=null?'Büyüme için ikinci ölçüm bekleniyor.':statusText(a.state)}</small>}
 {values.length>1&&<svg className="ma-chart" viewBox="0 0 240 50" role="img" aria-label="Takipçi değişimi"><polyline fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" points={values.map((v,i)=>`${i*240/(values.length-1)},${range?46-(v-min)*42/range:25}`).join(' ')}/></svg>}
 {(['views','likes','comments'] as const).map((field,i)=><div className="ma-line ma-stat" key={field}><span>{['Görüntülenme','Beğeni','Yorum'][i]}</span><b>{number(s?.[field])}</b></div>)}
 <small>Seçilen dönemde yayınlanan içeriklerin toplamı.{s?.partial?' Bazı ölçümler eksik.':''}</small></>}
 <h4>Son paylaşımlar</h4>{recent.length?recent.map(p=><Publication key={p.id} p={p} project={project}/>):<small>Doğrulanmış yayın yok.</small>}
 {s?.syncedAt&&<small className="ma-foot">{s.stale||a.state==='failed'?'Son başarılı ölçüm':'Güncellendi'} · {date(s.syncedAt)}</small>}</article>
}
const DAY=864e5;
const span=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
function Plan({view,full}:{view:Overview;full:boolean}){
 const p=view.plan;const [detail,choose]=useState(-1);
 if(!p)return <article className="ma-card"><h3>Aylık paket teslimatları</h3><small>Henüz paket tanımlanmadı.</small></article>;
 const used=p.used.reduce((n,x,i)=>n+Math.min(x,p.limits[i]),0),limit=p.limits.reduce((n,x)=>n+x,0);
 return <section className="ma-card"><div className="ma-line"><div className="ma-grow"><h3>{full?p.name:'Aylık paket teslimatları'}</h3><small>Hak dönemi · {date(p.from)} – {date(p.to)}</small></div><span className="ma-pill">{limit?`%${Math.round(used*100/limit)} tamamlandı`:p.active?'Aktif':view.today<p.from?'Yaklaşan dönem':'Dönem sona erdi'}</span></div>
 {services.map((label,i)=><div key={label} className="ma-quota"><div className="ma-line"><strong>{label}</strong><span>{p.used[i]} / {p.limits[i]}</span></div><progress value={Math.min(p.limits[i],p.used[i])} max={p.limits[i]||1}/><div className="ma-line"><small>{p.used[i]>p.limits[i]?`${p.used[i]-p.limits[i]} ek kullanım`:`${p.limits[i]-p.used[i]} kalan`} · {view.planned[i]} planlanan</small>{full&&p.used[i]>0&&<button className="ma-link" onClick={()=>choose(i===detail?-1:i)}>{i===detail?'Kapat':'Kullanımı gör'}</button>}</div>{i===detail&&<div>{p.opening[i]>0&&<p>Açılış kullanımı · {p.opening[i]}</p>}{p.entries.filter(e=>e.kind===i).map((e,j)=><p key={j}>{date(e.at)} · {e.title} ({e.amount})</p>)}</div>}</div>)}
 <small>Planlanan yayınlar kalan haklardan düşülmez. Aynı içeriğin farklı kanallarda yayınlanması tek haktır.</small></section>;
}
function Countdown({view}:{view:Overview}){
 const p=view.plan;if(!p)return null;
 const total=span(p.start,p.end)+1,elapsed=Math.min(total,Math.max(0,span(p.start,view.today)+1));
 const state=view.today<p.start?'Henüz başlamadı':view.today>p.end?'Süre doldu':p.remaining?`${p.remaining} gün kaldı`:'Bugün sona eriyor';
 const live=view.today>=p.start&&view.today<=p.end;
 return <section className="ma-card ma-line ma-wrap"><span className="ma-icon"><CalendarDays size={21}/></span><div className="ma-grow"><small><b className={live?'ma-up':''}>● {live?'Aktif paket':view.today<p.start?'Yaklaşan paket':'Tamamlandı'}</b> · {date(p.start)} – {date(p.end)}</small><strong>{p.name} · Marka yönetimi</strong><progress value={elapsed} max={total}/><small>{elapsed} / {total} gün tamamlandı</small></div><div className={'ma-remain-box'+(live?' on':'')}><small>{live?'Paketin bitmesine':'Dönem durumu'}</small><b>{state}</b></div></section>;
}
function Growth({view,days,setDays,done}:{view:Overview;days:number;setDays:(d:number)=>void;done:Post[]}){
 const sum=(f:(a:Channel)=>number|null|undefined)=>{const v=view.channels.map(f).filter((x):x is number=>typeof x==='number');return v.length?v.reduce((n,x)=>n+x,0):null};
 const views=sum(a=>a.stats?.views),likes=sum(a=>a.stats?.likes),comments=sum(a=>a.stats?.comments),net=sum(a=>a.stats?.netChange);
 const engage=likes==null&&comments==null?null:(likes??0)+(comments??0);
 const step=days>7?7:1,count=Math.ceil(days/step),end=Date.parse(view.today)+DAY;
 const buckets=Array.from({length:count},(_,i)=>{const to=end-(count-1-i)*step*DAY,from=to-step*DAY;const rows=done.filter(r=>{const t=Date.parse(r.at);return t>=from&&t<to&&r.views!=null});return {label:step>1?`${i+1}. hafta`:new Date(from).toLocaleDateString('tr-TR',{weekday:'short',timeZone:'Europe/Istanbul'}),value:rows.length?rows.reduce((n,r)=>n+(r.views??0),0):null}});
 const max=Math.max(1,...buckets.map(b=>b.value??0)),hasChart=buckets.some(b=>b.value);
 return <section className="ma-card ma-stack"><div className="ma-line ma-wrap ma-head"><div className="ma-grow"><span className="ma-tag">Marka bilinirliği · Son {days} gün</span><h3 className="ma-headline">{views!=null?`İçerikleriniz ${number(views)} kez görüntülendi`:'Görüntülenme ölçümü bekleniyor'}</h3></div><div className="ma-segments">{[7,30].map(n=><button type="button" className={n===days?'on':''} key={n} onClick={()=>setDays(n)}>Son {n} gün</button>)}</div></div>
 <div className="ma-metrics">{[['Görüntülenme',number(views)],['Etkileşim (beğeni + yorum)',number(engage)],[view.channels.some(a=>a.platform==='youtube')?'Takipçi & abone değişimi':'Takipçi değişimi',net==null?'—':`${net>0?'+':''}${number(net)}`]].map(([label,value],i)=><div key={label}><small>{label}</small><b className={i===2&&net!=null?(net<0?'ma-down':'ma-up'):''}>{value}</b></div>)}</div>
 {hasChart?<div><small>{step>1?'Haftalık':'Günlük'} görüntülenme</small><div className="ma-bars" role="img" aria-label="Görüntülenme dağılımı">{buckets.map((b,i)=><div key={i} title={`${b.label}: ${number(b.value)}`}>{b.value==null?<em>—</em>:<i style={{height:`${Math.max(4,b.value*100/max)}%`}}/>}<small>{b.label}</small></div>)}</div></div>:<small>Grafik için ölçümü alınmış yayın bekleniyor.</small>}
 <small>Yalnızca Marka Motoru üzerinden yayınlanan ve ölçümü alınabilen içerikler dahildir. — ölçüm olmadığını gösterir.</small></section>;
}
export function OverviewPage({view,page,go,days,setDays,project}:{view:Overview;page:number;go:(page:number)=>void;days:number;setDays:(d:number)=>void;project?:string}){
 const [which,setWhich]=useState(platforms.findIndex(key=>view.channels.some(a=>a.platform===key))<0?0:platforms.findIndex(key=>view.channels.some(a=>a.platform===key)));
 const [expanded,expand]=useState('');
 const all=view.channels.flatMap(a=>a.posts);const done=all.filter(i=>i.state==='published').sort((a,b)=>b.at.localeCompare(a.at));const pending=all.filter(i=>i.state==='scheduled').sort((a,b)=>a.at.localeCompare(b.at));
 const segments=<div className="ma-segments">{[7,30].map(n=><button type="button" className={n===days?'on':''} key={n} onClick={()=>setDays(n)}>Son {n} gün</button>)}</div>;
 const columns=(mobile:boolean)=><div className="ma-columns">{platforms.map((key,i)=>{const channels=view.channels.filter(a=>a.platform===key);return <div key={key} className={'ma-stack '+(mobile&&i!==which?'ma-hide':'')}>{channels.length?channels.map((a,j)=><ChannelCard key={j} a={a} project={project}/>):<article className="ma-card"><h3>{titles[i]}</h3><small>Bağlı hesap yok.</small></article>}</div>})}</div>;
 const tabs=<div className="ma-segments ma-mobile">{titles.map((n,i)=><button type="button" key={n} className={i===which?'on':''} onClick={()=>setWhich(i)}>{n}</button>)}</div>;
 if(page===1)return <div className="ma-stack"><div className="ma-line ma-wrap"><h3>Kanal performansı</h3>{segments}</div>{tabs}{columns(true)}<small>Yalnızca Marka Motoru üzerinden yayınlanan ve ölçümü alınabilen içerikler dahildir. — ölçüm olmadığını gösterir.</small></div>;
 return <div className="ma-stack"><Countdown view={view}/>
 {page===2?<Plan view={view} full/>:<>
 <Growth view={view} days={days} setDays={setDays} done={done}/>
 <div className="ma-columns ma-counts">{['Bağlı hesap','Yayınlanan paylaşım','Planlanan paylaşım'].map((label,i)=><article className="ma-card" key={label}><small>{label}</small><div className="ma-number">{i&&!view.checked?'—':[view.channels.length,done.length,pending.length][i]}</div></article>)}</div>
 <div className="ma-two"><div className="ma-stack"><Plan view={view} full={false}/><button className="button ghost" onClick={()=>go(2)}>Paket ayrıntıları</button></div>
 <div className="ma-stack">{[done,pending].map((rows,i)=>{const label=i?'Yaklaşan yayınlar':'Son yayınlar';return <article className="ma-card" key={label}><div className="ma-line"><h3>{label}</h3>{rows.length>3&&<button className="ma-link" onClick={()=>expand(expanded===label?'':label)}>{expanded===label?'Daralt':'Tümünü gör'}</button>}</div>{rows.length?rows.slice(0,expanded===label?undefined:3).map(row=><Publication p={row} key={row.id} project={project}/>):<small>{view.checked?'Bu bölümde paylaşım yok.':'İlk yayın kontrolü bekleniyor.'}</small>}</article>})}</div></div>
 <section className="ma-stack"><div className="ma-line ma-wrap"><h3>Kanal performansı · Son {days} gün</h3><button className="ma-link" onClick={()=>go(1)}>Kanallar <ChevronRight size={14}/></button></div>{tabs}{columns(true)}</section>
 {view.checked&&<small>Yayın kontrolü · {date(view.checked)} · Saatler Türkiye saatidir.</small>}</>}
 </div>;
}
