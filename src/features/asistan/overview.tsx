"use client";
import {useState} from 'react';
import Image from 'next/image';
import {ExternalLink,Instagram,Youtube,Facebook,ImageIcon,Video,CalendarDays,ChevronRight,ArrowUpRight} from 'lucide-react';
import type {Overview} from '@/lib/server/asistan-data';
import './asistan.css';
export const platforms=['instagram','youtube','facebook'];
export const titles=['Instagram','YouTube','Facebook'];
export const pages=['Genel Bakış','Kanallar','Paketim','Marka Kimliği'];
const icons=[Instagram,Youtube,Facebook];
type Channel=Overview['channels'][number];
type Post=Channel['posts'][number];
const number=(n?:number|null)=>n==null?'—':n.toLocaleString('tr-TR');
export const date=(s?:string|null)=>s?new Date(s).toLocaleDateString('tr-TR',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Istanbul'}):'—';
export function statusText(s?:string|null){return ({partial:'Kısmi ölçüm',ok:'Ölçüm alındı',failed:'Veri alınamadı',pending:'İlk ölçüm bekleniyor',accessNotConfigured:'YouTube Analytics erişimi gerekli',permission_required:'Hesap izni gerekli',feature_disabled:'OpenPost analitiği kapalı',rate_limited:'Güncelleme sınırına ulaşıldı'} as Record<string,string>)[s||'']||'Veri bağlantısı yok'}
function Account({a,index,project}:{a:Channel;index:number;project?:string}){
 const i=platforms.indexOf(a.platform),Icon=icons[i];const handle=(a.profile||a.name).replace(/^@/,'');
 const url=/^[\w.\-]+$/.test(handle)?['https://www.instagram.com/','https://www.youtube.com/@','https://www.facebook.com/'][i]+encodeURIComponent(handle):'';
 return <div className="ma-line"><span className={'ma-icon ma-avatar '+a.platform}><Icon size={20}/>{project&&a.avatar&&index>=0&&<Image width={44} height={44} unoptimized alt="" loading="lazy" src={`/api/asistan?project=${encodeURIComponent(project)}&avatar=${index}`} onError={e=>e.currentTarget.hidden=true}/>}{project&&a.avatar&&<i className={'ma-badge '+a.platform}><Icon size={11}/></i>}</span><div className="ma-grow"><strong>{titles[i]}</strong><small>{a.profile||a.name}</small></div>{url&&<a href={url} target="_blank" rel="noreferrer" aria-label={`${titles[i]} hesabını aç`}><ExternalLink size={16}/></a>}</div>
}
function Publication({p,project}:{p:Post;project?:string}){
 const Icon=p.format==='video'?Video:ImageIcon;
 return <div className="ma-line ma-post"><span className="ma-icon"><Icon size={18}/>{project&&<Image width={40} height={40} unoptimized alt="" loading="lazy" src={`/api/asistan?project=${encodeURIComponent(project)}&cover=${encodeURIComponent(p.id)}`} onError={e=>e.currentTarget.hidden=true}/>}</span><div className="ma-grow"><strong>{p.title||'Paylaşım'}</strong><small>{titles[platforms.indexOf(p.platform)]} · {new Date(p.at).toLocaleString('tr-TR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Istanbul'})}</small>{p.views!=null&&<small>{number(p.views)} görüntülenme {p.likes!=null&&` · ${number(p.likes)} beğeni`}</small>}</div>{p.url&&<a href={p.url} aria-label="Paylaşımı aç" target="_blank" rel="noreferrer"><ExternalLink size={16}/></a>}</div>
}
function ChannelCard({a,index,project}:{a:Channel;index:number;project?:string}){
 const s=a.stats,values=s?.series.map(t=>t.value)??[],min=Math.min(...values),range=Math.max(...values)-min;
 const recent=a.posts.filter(p=>p.state==='published').slice(0,2);
 const delta=s?.netChange;
 return <article className="ma-card"><Account a={a} index={index} project={project}/>{!s&&a.state==null?<p className="ma-hint">Veri kaynağı seçilmedi.</p>:<><div className="ma-number">{number(s?.views)} <small>{a.platform==='facebook'?'video görüntülenmesi':'görüntülenme'}</small></div>
 <small>Seçili dönemde yayımlanan içerikler{s?` · ${s.count} ölçüm`:''}.{s?.partial||a.state==='partial'?' Bazı ölçümler eksik.':''}</small>
 {([[a.platform==='youtube'?'Abone':'Takipçi',s?.followers],[a.platform==='facebook'?'Tepkiler':'Beğeni',s?.likes],['Yorum',s?.comments],['Kaydetme',s?.saves],['Paylaşım',s?.shares]] as const).map(([label,value])=>value==null&&['Kaydetme','Paylaşım'].includes(label)?null:<div className="ma-line ma-stat" key={label}><span>{label}</span><b>{number(value)}</b></div>)}
 {s?.watchMs!=null&&<div className="ma-line ma-stat"><span>İzlenme süresi</span><b>{Math.floor(s.watchMs/3600000)} sa {Math.floor(s.watchMs/60000)%60} dk</b></div>}
 {delta!=null?<small className={delta<0?'ma-down':'ma-up'}>{delta>0?'+':''}{number(delta)} {a.platform==='youtube'?'abone':'takipçi'} · {date(s?.series[0].date)} itibarıyla</small>:s?.followers==null&&<small>{statusText(a.state)}</small>}
 {values.length>1&&<svg className="ma-chart" viewBox="0 0 240 50" role="img" aria-label="Takipçi değişimi"><polyline fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" points={values.map((v,i)=>`${i*240/(values.length-1)},${range?46-(v-min)*42/range:25}`).join(' ')}/></svg>}</>}
 <h4>Son paylaşımlar</h4>{recent.length?recent.map(p=><Publication key={p.id} p={p} project={project}/>):<small>Doğrulanmış yayın yok.</small>}
 {s?.syncedAt&&<small className="ma-foot">{s.stale||a.state!=='ok'?'Önceki hesap ölçümü':'Hesap ölçümü'} · {date(s.syncedAt)}</small>}</article>
}
const DAY=864e5;
const span=(a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
type Item=NonNullable<Overview['plan']>['items'][number];
export const platformNames:Record<string,string>={instagram:'Instagram',facebook:'Facebook',youtube:'YouTube',pinterest:'Pinterest',tiktok:'TikTok',linkedin:'LinkedIn'};
export const groupNames:Record<string,string>={setup:'Kurulum ve strateji',content:'Aylık içerik',growth:'Büyüme ve rapor'};
const signedN=(n:number)=>`${n>0?'+':n<0?'−':''}${Math.abs(n).toLocaleString('tr-TR')}`;
function Chips({list}:{list:string[]}){return list.length?<span className="ma-chips">{list.map(p=><i key={p} className={p}>{platformNames[p]||p}</i>)}</span>:null}
function Quota({i,full,open,toggle}:{i:Item;full:boolean;open:boolean;toggle:()=>void}){
 if(i.mode==='target')return <div className="ma-quota"><div className="ma-line"><strong>{i.title}</strong><span>{signedN(i.limit)} hedef</span></div>{full&&<Chips list={i.platforms}/>}<progress value={Math.max(0,Math.min(i.limit,i.measured??0))} max={i.limit||1}/><small>Ölçülen net artış · {i.measured==null?'—':signedN(i.measured)} {i.unit}</small>{full&&i.note&&<small>{i.note}</small>}</div>;
 const used=i.used??0,done=i.limit>0&&used>=i.limit;
 return <div className="ma-quota"><div className="ma-line"><strong>{i.title}</strong><span>{done&&i.mode!=='auto'?<b className="ma-up">✓ </b>:null}{used} / {i.limit}</span></div>{full&&<Chips list={i.platforms}/>}<progress value={Math.min(i.limit,used)} max={i.limit||1}/><div className="ma-line"><small>{used>i.limit?`${used-i.limit} ek kullanım`:done?'Tamamlandı':`${i.limit-used} kalan`}{i.mode==='auto'&&` · ${i.planned} planlanan`}</small>{full&&used>0&&<button className="ma-link" onClick={toggle}>{open?'Kapat':'Kullanımı gör'}</button>}</div>
 {full&&i.note&&<small>{i.note}</small>}
 {open&&<div>{i.opening>0&&<p>Açılış kullanımı · {i.opening}</p>}{i.entries.map((e,j)=><p key={j}>{date(e.at)} · {e.title} ({e.amount>0?'+':''}{e.amount})</p>)}</div>}</div>;
}
function PackCard({i,open,toggle}:{i:Item;open:boolean;toggle:()=>void}){
 const target=i.mode==='target',used=target?i.measured:i.used??0,value=used??0;
 const done=!target&&i.limit>0&&value>=i.limit,state=target?(used==null?'Ölçülüyor':value>=i.limit?'Hedefe ulaşıldı':'Devam ediyor'):done?'Tamamlandı':value>0?'Devam ediyor':'Başlamadı';
 const tone=state==='Tamamlandı'||state==='Hedefe ulaşıldı'?'ok':state==='Başlamadı'||state==='Ölçülüyor'?'idle':'run';
 const pct=i.limit?Math.max(0,Math.min(100,Math.round(value*100/i.limit))):0;
 return <article className={'ma-card ma-pk-card '+tone}>
  <div className="ma-line ma-top"><strong className="ma-grow">{i.title}</strong><span className={'ma-state '+tone}>{state}</span></div>
  <Chips list={i.platforms}/>
  <div className="ma-pk-num">{target?<><b>{used==null?'—':signedN(value)}</b><small>/ {signedN(i.limit)} {i.unit}</small></>:<><b>{value}</b><small>/ {i.limit}</small>{value>i.limit&&<em>+{value-i.limit} ek</em>}</>}</div>
  <span className="ma-pk-bar"><i style={{width:pct+'%'}}/></span>
  <div className="ma-line"><small className="ma-grow">{target?'Ölçülen net artış':done?'Bu dönemin hakkı kullanıldı':`${Math.max(0,i.limit-value)} kalan`}{i.mode==='auto'&&i.planned?` · ${i.planned} planlanan`:''}</small>{(i.note||(!target&&(i.entries.length>0||i.opening>0)))&&<button className="ma-link" onClick={toggle}>{open?'Kapat':'Ayrıntı'}</button>}</div>
  {open&&<div className="ma-pk-more">{i.note&&<p>{i.note}</p>}{i.opening>0&&<p>Açılış kullanımı · {i.opening}</p>}{i.entries.map((e,j)=><p key={j}><span>{date(e.at)}</span> {e.title} <b>{e.amount>0?'+':''}{e.amount}</b></p>)}</div>}
 </article>;
}
function Plan({view,full,go}:{view:Overview;full:boolean;go?:()=>void}){
 const p=view.plan;const [detail,choose]=useState('');
 if(!p)return <article className="ma-card"><h3>Aylık paket teslimatları</h3><small>Henüz paket tanımlanmadı.</small></article>;
 const counted=p.items.filter(i=>i.mode!=='target'),used=counted.reduce((n,i)=>n+Math.min(i.used??0,i.limit),0),limit=counted.reduce((n,i)=>n+i.limit,0);
 const shown=full?p.items:p.items.filter(i=>i.group==='content');
 const row=(i:Item)=><Quota key={i.id} i={i} full={full} open={detail===i.id} toggle={()=>choose(detail===i.id?'':i.id)}/>;
 if(full){
  const left=p.active?Math.max(0,span(view.today,p.to)):null,done=counted.filter(i=>i.limit>0&&(i.used??0)>=i.limit).length,planned=counted.reduce((n,i)=>n+(i.planned||0),0);
  const pct=limit?Math.round(used*100/limit):0;
  return <div className="ma-stack">
   <section className="ma-card ma-pk-head"><div className="ma-ring" style={{['--p' as string]:pct}} role="img" aria-label={`Paketin yüzde ${pct} kadarı tamamlandı`}><b>%{pct}</b><small>tamamlandı</small></div>
    <div className="ma-grow"><h3>Bu dönemin hakları</h3><small>{date(p.from)} – {date(p.to)}{left!=null?` · ${left} gün kaldı`:view.today<p.from?' · Yaklaşan dönem':' · Dönem sona erdi'}</small>
     <div className="ma-pk-stats"><span><b>{used}</b><small>Tamamlanan</small></span><span><b>{Math.max(0,limit-used)}</b><small>Kalan</small></span><span><b>{planned}</b><small>Planlanan</small></span><span><b>{done}/{counted.length}</b><small>Biten kalem</small></span></div></div></section>
   {Object.keys(groupNames).map(g=>{const list=shown.filter(i=>i.group===g);return list.length?<section key={g}><h4 className="ma-pk-group">{groupNames[g]}</h4><div className="ma-pk-grid">{list.map(i=><PackCard key={i.id} i={i} open={detail===i.id} toggle={()=>choose(detail===i.id?'':i.id)}/>)}</div></section>:null})}
   {!shown.length&&<small>Bu pakette kalem yok.</small>}
   <small className="ma-muted">Paylaşımlar yayınlandıkça otomatik sayılır. Aynı içeriğin farklı kanallarda yayınlanması tek haktır. Planlanan yayınlar kalan haklardan düşülmez.</small></div>;
 }
 return <section className={'ma-card'+(full?'':' ma-compact')}><div className="ma-line ma-top"><div className="ma-grow"><h3>{full?p.name:'Aylık paket teslimatları'}</h3><small>{full?`Hak dönemi · ${date(p.from)} – ${date(p.to)}`:'1 aylık paket kapsamındaki içerik ilerlemesi'}</small></div><span className="ma-pill">{limit?`%${Math.round(used*100/limit)} tamamlandı`:p.active?'Aktif':view.today<p.from?'Yaklaşan dönem':'Dönem sona erdi'}</span></div>
 {full?Object.keys(groupNames).map(g=>{const list=shown.filter(i=>i.group===g);return list.length?<div key={g}><h4>{groupNames[g]}</h4>{list.map(row)}</div>:null}):shown.map(row)}
 {!shown.length&&<small>Bu pakette içerik kalemi yok.</small>}
 <small>Planlanan yayınlar kalan haklardan düşülmez. Aynı içeriğin farklı kanallarda yayınlanması tek haktır.</small>{go&&<button className="button ghost" onClick={go}>Paket ayrıntıları</button>}</section>;
}
function Countdown({view}:{view:Overview}){
 const p=view.plan;if(!p)return null;
 const total=span(p.start,p.end)+1,elapsed=Math.min(total,Math.max(0,span(p.start,view.today)+1));
 const state=view.today<p.start?'Henüz başlamadı':view.today>p.end?'Süre doldu':p.remaining?`${p.remaining} gün kaldı`:'Bugün sona eriyor';
 const live=view.today>=p.start&&view.today<=p.end;
 return <section className="ma-card ma-line ma-wrap"><span className="ma-icon"><CalendarDays size={21}/></span><div className="ma-grow"><small><b className={live?'ma-up':''}>● {live?'Aktif paket':view.today<p.start?'Yaklaşan paket':'Tamamlandı'}</b> · {date(p.start)} – {date(p.end)}</small><strong>{p.name} · Marka yönetimi</strong><progress value={elapsed} max={total}/><small>{elapsed} / {total} gün tamamlandı</small></div><div className={'ma-remain-box'+(live?' on':'')}><small>{live?'Paketin bitmesine':'Dönem durumu'}</small><b>{state}</b></div></section>;
}
const compact=(n:number)=>n>=1e6?`${(n/1e6).toLocaleString('tr-TR',{maximumFractionDigits:1})} Mn`:n>=1e4?`${(n/1e3).toLocaleString('tr-TR',{maximumFractionDigits:1})} B`:n.toLocaleString('tr-TR');
function LineChart({points}:{points:{label:string;value:number|null}[]}){
 const values=points.map(p=>p.value).filter((v):v is number=>v!=null);
 const top=Math.max(4,...values),stepY=Math.pow(10,Math.floor(Math.log10(top/4))),unit=Math.ceil(top/4/stepY)*stepY,max=unit*4;
 const n=points.length,x=(i:number)=>n>1?5+i*90/(n-1):50,y=(v:number)=>100-v*100/max;
 const runs:number[][]=[];points.forEach((p,i)=>{if(p.value==null)return;const last=runs.at(-1);if(last&&last.at(-1)===i-1)last.push(i);else runs.push([i])});
 return <div className="ma-line-chart" role="img" aria-label={points.map(p=>`${p.label}: ${number(p.value)}`).join(', ')}>
 <div className="ma-y">{[4,3,2,1,0].map(k=><small key={k}>{compact(unit*k)}</small>)}</div>
 <div className="ma-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
 {[0,25,50,75,100].map(v=><line key={v} x1="0" x2="100" y1={v} y2={v} className="ma-grid"/>)}
 {runs.map((r,k)=><g key={k}>{r.length>1&&<path className="ma-area" d={`M${x(r[0])},100 `+r.map(i=>`L${x(i)},${y(points[i].value!)}`).join(' ')+` L${x(r.at(-1)!)},100Z`}/>}{r.length>1&&<polyline className="ma-stroke" points={r.map(i=>`${x(i)},${y(points[i].value!)}`).join(' ')}/>}</g>)}
 </svg>{points.map((p,i)=>p.value==null?<em key={i} style={{left:`${x(i)}%`}}>—</em>:<b key={i} className="ma-dot" title={`${p.label}: ${number(p.value)}`} style={{left:`${x(i)}%`,top:`${y(p.value)}%`}}/>)}</div>
 <div className="ma-x">{points.map((p,i)=><small key={i} style={{left:`${x(i)}%`}}>{p.label}</small>)}</div></div>;
}
function Growth({view,days,setDays,done}:{view:Overview;days:number;setDays:(d:number)=>void;done:Post[]}){
 const sum=(f:(a:Channel)=>number|null|undefined)=>{const v=view.channels.map(f).filter((x):x is number=>typeof x==='number');return v.length?v.reduce((n,x)=>n+x,0):null};
 const views=sum(a=>a.stats?.views),likes=sum(a=>a.stats?.likes),comments=sum(a=>a.stats?.comments),net=sum(a=>a.stats?.netChange);
 const saves=sum(a=>a.stats?.saves),shares=sum(a=>a.stats?.shares);
 const step=days>7?7:1,count=Math.ceil(days/step),end=Date.parse(view.today)+DAY;
 const buckets=Array.from({length:count},(_,i)=>{const to=end-(count-1-i)*step*DAY,from=to-step*DAY;const rows=done.filter(r=>{const t=Date.parse(r.at);return t>=from&&t<to&&r.views!=null});return {label:step>1?`${i+1}. Hafta`:new Date(from).toLocaleDateString('tr-TR',{weekday:'short',timeZone:'Europe/Istanbul'}),value:rows.length?rows.reduce((n,r)=>n+(r.views??0),0):null}});
 const au=view.audience,week=au.week,up=week!=null?week>0:net!=null&&net>0,down=week!=null?week<0:net!=null&&net<0;
 const signed=(n:number)=>`${n>0?'+':n<0?'−':''}${number(Math.abs(n))}`;
 const peak=Math.max(1,...au.daily.map(d=>Math.abs(d.value??0)));
 const label=view.channels.some(a=>a.platform==='youtube')?'Takipçi & abone':'Takipçi';
 const partial=view.channels.some(a=>a.state&&(a.state!=='ok'||!a.stats||a.stats.partial||a.stats.stale));
 return <section className="ma-card ma-stack ma-growth"><div className="ma-line ma-wrap ma-head"><div className="ma-grow"><span className={'ma-tag'+(down?' down':'')}>{up?<ArrowUpRight size={14}/>:null}{up?'Marka bilinirliği artışta':'Marka bilinirliği'} · Son {days} gün</span><h3 className="ma-headline">{views!=null?`İçerikleriniz ${number(views)} kez görüntülendi`:'Görüntülenme ölçümü bekleniyor'}</h3></div></div>
 <small>{partial?'Kısmi veri · ':''}Seçili dönemde yayımlanan içeriklerin mevcut sayaçları</small>
 <div className="ma-metrics">{[['Görüntülenme',number(views)],['Beğeni ve tepkiler',number(likes)],['Yorum',number(comments)],...(saves==null?[]:[['Instagram kaydetme',number(saves)]]),...(shares==null?[]:[['Paylaşım',number(shares)]])].map(([l,value])=><div key={l}><small>{l}</small><b>{value}</b></div>)}
 <div className="ma-audience"><small>{label}</small><div className="ma-line ma-wrap"><b>{number(au.total)}</b>{week!=null?<span className={'ma-delta '+(week<0?'ma-down':'ma-up')}>{week>0?'▲':week<0?'▼':'•'} {signed(week)} <em>bu hafta</em></span>:au.total!=null&&<span className="ma-delta ma-wait">Haftalık değişim {au.weekFrom?new Date(au.weekFrom+'T12:00:00Z').toLocaleDateString('tr-TR',{day:'numeric',month:'long'})+"'dan itibaren":'birkaç gün içinde'}</span>}</div>
 {au.parts.length>1&&<small className="ma-parts">{au.parts.map(p=>`${platformNames[p.platform]||p.platform} ${number(p.value)}`).join(' · ')}</small>}
 {au.daily.some(d=>d.value!=null)&&<div className="ma-daily" aria-label="Son 7 günün günlük takipçi değişimi">{au.daily.map(d=><span key={d.date} title={`${new Date(d.date+'T12:00:00Z').toLocaleDateString('tr-TR',{day:'numeric',month:'short'})}: ${d.value==null?'ölçüm yok':signed(d.value)}`}><i className={d.value==null?'na':d.value<0?'dn':'up'} style={{height:d.value==null?'2px':`${Math.max(3,Math.abs(d.value)/peak*22)}px`}}/></span>)}<small>{au.yesterday!=null?`Dün ${signed(au.yesterday)}`:'Günlük'}</small></div>}</div></div>
 <div><div className="ma-line ma-wrap"><small className="ma-grow">{step>1?'Haftalık':'Günlük'} görüntülenme</small><div className="ma-segments">{[7,30].map(n=><button type="button" className={n===days?'on':''} key={n} onClick={()=>setDays(n)}>Son {n} gün</button>)}</div></div>
 {buckets.some(b=>b.value!=null)?<LineChart points={buckets}/>:<small>Grafik için ölçümü alınmış yayın bekleniyor.</small>}</div>
 <small>Yalnızca Marka Motoru üzerinden yayınlanan ve ölçümü alınabilen içerikler dahildir. “—” ölçüm olmadığını gösterir.</small></section>;
}
export function OverviewPage({view,page,go,days,setDays,project}:{view:Overview;page:number;go:(page:number)=>void;days:number;setDays:(d:number)=>void;project?:string}){
 const [which,setWhich]=useState(platforms.findIndex(key=>view.channels.some(a=>a.platform===key))<0?0:platforms.findIndex(key=>view.channels.some(a=>a.platform===key)));
 const [expanded,expand]=useState('');
 const all=view.channels.flatMap(a=>a.posts);const done=all.filter(i=>i.state==='published').sort((a,b)=>b.at.localeCompare(a.at));const pending=all.filter(i=>i.state==='scheduled').sort((a,b)=>a.at.localeCompare(b.at));
 const segments=<div className="ma-segments">{[7,30].map(n=><button type="button" className={n===days?'on':''} key={n} onClick={()=>setDays(n)}>Son {n} gün</button>)}</div>;
 const columns=(mobile:boolean)=><div className="ma-columns">{platforms.map((key,i)=>{const channels=view.channels.filter(a=>a.platform===key);return <div key={key} className={'ma-stack '+(mobile&&i!==which?'ma-hide':'')}>{channels.length?channels.map(a=><ChannelCard key={view.channels.indexOf(a)} a={a} index={view.channels.indexOf(a)} project={project}/>):<article className="ma-card"><h3>{titles[i]}</h3><small>Bağlı hesap yok.</small></article>}</div>})}</div>;
 const tabs=<div className="ma-segments ma-mobile">{titles.map((n,i)=><button type="button" key={n} className={i===which?'on':''} onClick={()=>setWhich(i)}>{n}</button>)}</div>;
 if(page===1)return <div className="ma-stack"><div className="ma-line ma-wrap"><h3>Kanal performansı</h3>{segments}</div>{tabs}{columns(true)}<small>Yalnızca Marka Motoru üzerinden yayınlanan ve ölçümü alınabilen içerikler dahildir. “—” ölçüm olmadığını gösterir.</small></div>;
 return <div className="ma-stack"><Countdown view={view}/>
 {page===2?<Plan view={view} full/>:<>
 <div className="ma-split"><Growth view={view} days={days} setDays={setDays} done={done}/><Plan view={view} full={false} go={()=>go(2)}/></div>
 <div className="ma-columns ma-counts">{['Bağlı hesap','Yayınlanan paylaşım','Planlanan paylaşım'].map((label,i)=><article className="ma-card" key={label}><small>{label}</small><div className="ma-number">{i&&!view.checked?'—':[view.channels.length,done.length,pending.length][i]}</div></article>)}</div>
 <section className="ma-stack"><div className="ma-line ma-wrap"><h3>Hesaplar · Son {days} gün</h3><button className="ma-link" onClick={()=>go(1)}>Kanallar <ChevronRight size={14}/></button></div>{tabs}{columns(true)}</section>
 <div className="ma-two">{[done,pending].map((rows,i)=>{const label=i?'Yaklaşan yayınlar':'Son yayınlar';return <article className="ma-card" key={label}><div className="ma-line"><h3>{label}</h3>{rows.length>3&&<button className="ma-link" onClick={()=>expand(expanded===label?'':label)}>{expanded===label?'Daralt':'Tümünü gör'}</button>}</div>{rows.length?rows.slice(0,expanded===label?undefined:3).map(row=><Publication p={row} key={row.id} project={project}/>):<small>{view.checked?'Bu bölümde paylaşım yok.':'İlk yayın kontrolü bekleniyor.'}</small>}</article>})}</div>
 {view.checked&&<small>Yayın kontrolü · {date(view.checked)} · Saatler Türkiye saatidir.</small>}</>}
 </div>;
}