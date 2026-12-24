"use client";
import {useEffect,useState} from 'react';
import {Users,ChartNoAxesCombined,Package,Eye} from 'lucide-react';
import type {AdminData,Overview} from '@/lib/server/asistan-data';
import {OverviewPage,pages,platforms,titles,date,statusText} from './overview';
import {PackageEditor} from './package-editor';
const tabs=[['Erişim','Marka girişi'],['Veri','Instagram, YouTube ve Facebook'],['Paket ve Süre','Hizmet ve kullanım hakları']];
const icons=[Users,ChartNoAxesCombined,Package];
export function AssistantSettings({projectId}:{projectId:string}){
 const url=`/api/projects/${encodeURIComponent(projectId)}/asistan`;
 const [tab,setTab]=useState(0),[data,setData]=useState<AdminData>(),[message,notify]=useState(''),[busy,setBusy]=useState(false);
 const [preview,setPreview]=useState<Overview>(),[page,go]=useState(0),[days,setDays]=useState(30);
 useEffect(()=>{const abort=new AbortController();fetch(url,{signal:abort.signal,cache:'no-store'}).then(async r=>{if(!r.ok)throw Error();setData(await r.json())}).catch(()=>{if(!abort.signal.aborted)notify('Ayarlar alınamadı.')});return()=>abort.abort()},[url]);
 async function save(action:string,body:object={}){
 if(busy)return;setBusy(true);notify('');
 try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})});const result=await r.json();if(!r.ok)throw Error(result.error||'İşlem tamamlanamadı.');setData(result.data);notify(result.message);return true}catch(e){notify(e instanceof Error?e.message:'Bağlantı hatası.');return false}finally{setBusy(false)}
 }
 async function view(n:number){setBusy(true);try{const r=await fetch(url+'?preview=1&days='+n);if(!r.ok)throw Error();setPreview(await r.json());setDays(n)}catch{notify('Önizleme alınamadı.')}finally{setBusy(false)}}
 if(!data)return <p>{message||'Ayarlar yükleniyor…'}</p>;
 if(preview)return <div className="ma ma-stack"><div className="ma-line ma-wrap"><b>Müşteri önizlemesi</b><div className="ma-segments">{pages.map((label,i)=><button key={i} className={page===i?'on':''} onClick={()=>go(i)}>{label}</button>)}</div><button className="button ghost" disabled={busy} onClick={()=>setPreview(undefined)}>Ayarlara dön</button></div><OverviewPage view={preview} page={page} go={go} days={days} setDays={view}/></div>;
 return <div className="ma ma-stack system-settings"><div className="ma-line ma-wrap"><label className="ma-line"><input type="checkbox" role="switch" checked={data.enabled} disabled={busy} onChange={e=>save('enabled',{enabled:e.target.checked})}/>Asistan {data.enabled?'açık':'kapalı'}</label><button className="button ghost" disabled={busy} onClick={()=>view(30)}><Eye size={16}/> Müşteri gibi görüntüle</button></div>
 <div className="settings-tabs" role="tablist" aria-label="Asistan ayarları">{tabs.map(([title,hint],i)=>{const Icon=icons[i];return <button key={title} role="tab" type="button" className={tab===i?'active':''} aria-selected={tab===i} onClick={()=>{setTab(i);notify('')}}><Icon className="tab-icon" size={18}/><span><strong>{title}</strong><small>{hint}</small></span></button>})}</div>
 {(busy||message)&&<div className="ma-hint" role="status">{busy?'İşlem sürüyor…':message}</div>}
 <fieldset role="tabpanel" disabled={busy} className="ma-stack">
 {tab===0&&<><section className="ma-card ma-stack"><h3>Müşteri girişi</h3><p>Müşteri <b>asistan.markamotoru.com</b> adresinde markanın sistemdeki adı ve şifreyle giriş yapar. E-posta gerekmez.</p>
<div className="ma-line ma-wrap"><div className="ma-grow"><small>Kullanıcı adı</small><strong>{data.login.username}</strong></div><div className="ma-grow"><small>Şifre</small><strong>{data.login.isDefault?'Varsayılan şifre':'Markaya özel şifre'}</strong></div>
<label className="ma-line"><input type="checkbox" role="switch" checked={data.login.enabled} onChange={e=>save('brandLogin',{enabled:e.target.checked})}/>Giriş {data.login.enabled?'açık':'kapalı'}</label></div>
{!data.enabled&&<p className="ma-hint">Asistan kapalıyken müşteri giriş yapamaz. Üstteki anahtarı açın.</p>}
<form className="ma-line ma-wrap" onSubmit={async e=>{e.preventDefault();const f=e.currentTarget;if(await save('brandPassword',{password:String(new FormData(f).get('password'))}))f.reset()}}><input className="ma-grow" type="password" name="password" autoComplete="new-password" minLength={8} maxLength={256} placeholder="Markaya özel yeni şifre" aria-label="Yeni şifre" required/><button className="button ghost">Şifreyi değiştir</button></form>
{!data.login.isDefault&&<button className="ma-link" onClick={()=>confirm('Varsayılan şifreye dönülsün mü? Açık oturumlar sonlanır.')&&save('brandPassword',{password:null})}>Varsayılan şifreye dön</button>}
<small>Şifre değişince müşterinin açık oturumları kapanır.</small></section>
<section className="ma-card ma-stack"><h3>Mesaj önizlemesi</h3><small>Yalnızca etkin kişisel üyeler ve bu markaya özel Instagram veya Facebook hesapları içindir. Ortak marka girişinde mesajlar görünmez.</small>
{data.members.filter(m=>m.enabled&&m.activated).map(m=><label key={m.id} className="ma-line"><input type="checkbox" checked={!!m.messages} onChange={e=>save('messageAccess',{userId:m.id,enabled:e.target.checked})}/>{m.email}</label>)}
{!data.members.some(m=>m.enabled&&m.activated)&&<small>Etkin kişisel üye bulunamadı.</small>}</section></>}
{tab===1&&<><section className="ma-card ma-line ma-wrap"><div className="ma-grow"><h3>Yayın ve veri kontrolü</h3><small>Son yayın kontrolü: {date(data.view.checked)}. Güncelleme mevcut OpenPost verisini okur, paylaşım yapmaz.</small></div><button className="button primary" onClick={()=>save('refresh')}>Şimdi güncelle</button></section>
 <div className="ma-two">{platforms.map((platform,i)=>{const accounts=data.accounts.filter(a=>a.platform===platform),current=accounts.find(a=>a.selected);return <section className="ma-card ma-stack" key={platform}><h3>{titles[i]}</h3><small>Veri kaynağı · OpenPost Analytics</small>{accounts.length?<><label>Bağlı hesap<select value={current?.id||''} onChange={e=>save('source',{platform,accountId:e.target.value})}><option value="">Veri toplama kapalı</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.profile||a.name}</option>)}</select></label>
 {!current&&accounts.length===1&&<button className="ma-link" onClick={()=>save('source',{platform,accountId:accounts[0].id})}>{accounts[0].name} hesabını kullan</button>}
 {current&&<><strong>{statusText(current.state)}</strong><small>Son kontrol: {date(current.checked)} · Son ölçüm: {date(data.view.channels.find(a=>a.platform===platform)?.stats?.syncedAt)}</small><button className="button ghost" onClick={()=>save('refresh',{platform})}>Bağlantıyı test et ve güncelle</button></>}</>:<a className="ma-link" href={`/projects/${projectId}/accounts`}>Hesap bağla →</a>}</section>})}</div><small>Veri bağlantısını kaldırmak yayın hesabını silmez. Facebook görüntülenmeleri video ve Reels kapsamındadır.</small></>}
 {tab===2&&<div className="ma-stack"><PackageEditor data={data} save={save}/>
 {data.periods.length>1&&<details className="ma-card ma-past"><summary>Geçmiş dönemler ({data.periods.length})</summary>{data.periods.map(p=><p key={p.from}>{p.name} · {date(p.from)} – {date(p.to)}</p>)}</details>}</div>}
 </fieldset></div>
}
