"use client";
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {LayoutDashboard,ChartNoAxesCombined,Package,LogOut,FolderKanban,Sparkles,Menu,X,BadgeCheck} from 'lucide-react';
import {OverviewPage,pages as summaryPages} from './overview';
import {MessageCircle} from 'lucide-react';
import {Interactions} from './interactions';
const pages=[...summaryPages,'Etkileşimler'];
import {Welcome,BrandPage,BrandCards} from './brand';
import type {Overview,BrandKit,BrandCard} from '@/lib/server/asistan-data';
const paths=['','/kanallar','/paketim','/marka','/etkilesimler'];
const icons=[LayoutDashboard,ChartNoAxesCombined,Package,BadgeCheck,MessageCircle];
type Brand={id:string;name:string};
async function submit(data:object){const response=await fetch('/api/asistan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});if(!response.ok)throw Error((await response.json()).error||'İşlem tamamlanamadı.')}
function Login(){
 const [token,setToken]=useState(()=>new URLSearchParams(location.hash.slice(1)).get('davet'));
 const [notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(location.hash)history.replaceState(null,'','/giris')},[]);
 return <main className="ma-login"><form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget,fields=new FormData(form);setBusy(true);try{const password=String(fields.get('password'));if(token&&password!==fields.get('repeat'))throw Error('Şifreler uyuşmuyor.');await submit(token?{action:'redeem',token,password}:{action:'login',username:fields.get('username'),password});if(token){setToken(null);form.reset();setNotice('Şifreniz kaydedildi. Giriş yapabilirsiniz.')}else location.replace('/')}catch(err){setNotice(err instanceof Error?err.message:'Tekrar deneyin.')}finally{setBusy(false)}}}>
 <span className="brand-mark"><Sparkles size={21}/></span><h1>Marka Asistanı</h1><p>{token?'Hesabınız için bir şifre belirleyin.':'Markalarınızı takip etmek için giriş yapın.'}</p>
 {!token&&<label>Marka adı<input name="username" autoComplete="username" autoCapitalize="words" spellCheck={false} placeholder="Örn. Atölye Hanem" required/></label>}
 <label>{token?'Yeni şifre · en az 12 karakter':'Şifre'}<input name="password" autoComplete={token?'new-password':'current-password'} type="password" minLength={token?12:1} required/></label>
 {token&&<label>Şifre tekrarı<input name="repeat" autoComplete="new-password" type="password" required/></label>}
 {notice&&<p role="status">{notice}</p>}<button disabled={busy} className="button primary">{busy?'Bekleyin…':token?'Şifreyi kaydet':'Giriş yap'}</button><p>Yeni bağlantı için marka yöneticinize ulaşın.</p></form></main>
}
function Customer({path}:{path:string}){
 const [, ,id,section]=path.split('/');const page=Math.max(0,paths.indexOf('/'+section));
 const [days,setDays]=useState(30),[open,setOpen]=useState(false),[error,setError]=useState('');
 const [data,setData]=useState<{brands:Brand[];cards?:BrandCard[];view?:Overview;kit?:BrandKit|null}>();
 useEffect(()=>{
 const abort=new AbortController();const refresh=()=>fetch('/api/asistan?'+new URLSearchParams({project:id||'',days:String(days)}),{signal:abort.signal,cache:'no-store'}).then(async r=>{
 if(r.status===401){location.replace('/giris');return}if(!r.ok){location.replace('/markalar');return}
 const body=await r.json();if(abort.signal.aborted)return;
 if(path==='/'&&body.brands.length===1){location.replace('/markalar/'+encodeURIComponent(body.brands[0].id));return}setData(body);setError('');
 }).catch(()=>{if(!abort.signal.aborted)setError('Bağlantı kurulamadı. Sayfayı yenileyin.')});
 refresh();const onShow=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()};window.addEventListener('pageshow',onShow);window.addEventListener('focus',refresh);return()=>{abort.abort();window.removeEventListener('pageshow',onShow);window.removeEventListener('focus',refresh)}
 },[id,days,path]);
 const brands=data?.brands||[],brand=brands.find(b=>b.id===id);
 const go=(n:number)=>{location.assign(new URL('/markalar/'+id+paths[n],location.origin))};
 const nav=<><div className="brand-lockup"><div className="brand-mark"><Sparkles size={18}/></div><span>Marka Asistanı</span><button aria-label="Menüyü kapat" className="icon-button mobile-close" onClick={()=>setOpen(false)}><X/></button></div><nav className="sidebar-nav"><Link href="/markalar" prefetch={false} className={'nav-item '+(!id?'active':'')}><FolderKanban size={18}/>Markalarım</Link>{brand&&<><p className="nav-label">{brand.name}</p>{pages.map((label,i)=>{const Icon=icons[i];return <a className={'nav-item '+(i===page?'active':'')} key={label} href={'/markalar/'+id+paths[i]}><Icon size={19}/>{label}</a>})}</>}</nav><div className="sidebar-footer"><button className="nav-item ma-logout" onClick={async()=>{try{await submit({action:'logout'});location.replace('/giris')}catch{setError('Çıkış yapılamadı. Yeniden deneyin.')}}}><LogOut size={18}/>Çıkış yap</button></div></>;
 return <div className="app-shell ma-shell"><aside className="sidebar desktop-sidebar">{nav}</aside>{open&&<><button aria-label="Kapat" className="mobile-overlay" onClick={()=>setOpen(false)}/><aside className="sidebar mobile-sidebar">{nav}</aside></>}
 <div className="main-column"><header className="topbar"><div className="topbar-left"><button aria-label="Menü" className="menu-button icon-button" onClick={()=>setOpen(true)}><Menu/></button><div className="page-heading"><span>{brand?.name||'Marka Asistanı'}</span><h1>{id?pages[page]:'Markalarım'}</h1></div></div>{brand&&brands.length>1&&<select aria-label="Marka seçimi" className="project-switcher" value={id} onChange={e=>location.assign(new URL('/markalar/'+encodeURIComponent(e.target.value)+paths[page],location.origin))}>{brands.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select>}</header>
 <main className="content-area ma">{error?<p role="alert">{error}</p>:!data?<p>Yükleniyor…</p>:brand&&data.view?page===4?<Interactions key={id} project={id}/>:page===3?<BrandPage kit={data.kit??null} project={id}/>:<div className="ma-stack">{page===0&&data.kit&&<Welcome kit={data.kit} project={id} go={()=>go(3)}/>}<OverviewPage view={data.view} page={page} go={go} days={days} setDays={n=>{if(n!==days){setData(undefined);setDays(n)}}} project={id}/></div>:brands.length?<BrandCards cards={data.cards?.length?data.cards:brands.map(b=>({...b,logo:false,industry:'',color:null,platforms:[],followers:null,views:null,plan:null}))}/>:<p>Henüz size atanmış aktif bir marka yok. Yöneticinize ulaşın.</p>}</main></div></div>
}
export function Portal(){const pathname=usePathname();const [ready,setReady]=useState(false);useEffect(()=>{const timer=requestAnimationFrame(()=>setReady(true));return()=>cancelAnimationFrame(timer)},[]);if(!ready)return null;const path=pathname.replace(/\/$/,'')||'/';return path==='/giris'?<Login/>:<Customer key={path} path={path}/>}
