import {randomUUID} from 'node:crypto';
import {NextRequest} from 'next/server';
import {assistantHost,isAssistant,sameOrigin} from '@/lib/asistan-host';
import {AUTH_COOKIE_NAME,verifySessionToken} from '@/lib/auth-token';
import {getDatabase} from '@/lib/server/database';
import {issueAssistantLink,setBrandLoginEnabled,setBrandPassword} from '@/lib/server/asistan-access';
import {adjustUsage,savePeriod,dayTR,setActual,setBaseline,setPeriodDates,addItem,updateItem,archiveItem,moveItem,renamePeriod} from '@/lib/server/asistan-store';
import {adminData,refreshAssistant,selectSource,overview} from '@/lib/server/asistan-data';

type Context={params:Promise<{projectId:string}>};
function reply(body:object,status=200){return Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}})}
async function admin(req:NextRequest){return !isAssistant(req.headers.get('host')) && await verifySessionToken(req.cookies.get(AUTH_COOKIE_NAME)?.value)}
export async function GET(req:NextRequest,ctx:Context){
 if(!await admin(req))return reply({error:'Giriş gerekli.'},403);
 const {projectId:id}=await ctx.params;const db=getDatabase();
 if(!db.prepare('SELECT 1 FROM projects WHERE id=?').get(id))return reply({error:'Marka bulunamadı.'},404);
 const params=req.nextUrl.searchParams;
 if(params.has('preview'))return reply(overview(db,id,params.get('days')==='7'?7:30));
 return reply(adminData(db,id));
}
export async function POST(req:NextRequest,ctx:Context){
 if(!await admin(req)||!sameOrigin(req.headers))return reply({error:'Yetkisiz işlem.'},403);
 const {projectId:id}=await ctx.params;const db=getDatabase();
 if(!db.prepare('SELECT 1 FROM projects WHERE id=?').get(id))return reply({error:'Marka bulunamadı.'},404);
 const body=await req.json().catch(()=>null);if(!body)return reply({error:'Eksik talep.'},400);
 let link='',message='Kaydedildi.';
 try{
 switch(body.action){
 case 'enabled':{
 if(typeof body.enabled!=='boolean')throw Error('Erişim durumunu seçin.');
 db.prepare('INSERT INTO assistant_settings(project_id,enabled) VALUES(?,?) ON CONFLICT(project_id) DO UPDATE SET enabled=excluded.enabled').run(id,Number(body.enabled));break;
 }
 case 'member':{
 const email=String(body.email).trim().toLowerCase();if(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Geçerli e-posta girin.');
 db.prepare('INSERT INTO assistant_users(id,email) VALUES(?,?) ON CONFLICT(email) DO NOTHING').run(randomUUID(),email);
 db.prepare('INSERT INTO assistant_memberships(user_id,project_id) SELECT id,? FROM assistant_users WHERE email=? ON CONFLICT(user_id,project_id) DO UPDATE SET enabled=1').run(id,email);break;
 }
 case 'messageAccess':case 'remove':case 'toggle':case 'link':{
 const user=String(body.userId);const row=db.prepare('SELECT u.password_hash IS NOT NULL activated,m.enabled FROM assistant_users u JOIN assistant_memberships m ON m.user_id=u.id WHERE u.id=? AND m.project_id=?').get(user,id);
 if(!row)throw Error('Üye bulunamadı.');
 if(body.action==='messageAccess'){
  if(!row.enabled||!row.activated||user.startsWith('brand:')||typeof body.enabled!=='boolean')throw Error('Etkin kişisel üyelik gerekli.');
  if(body.enabled)db.prepare('INSERT OR IGNORE INTO assistant_message_access(user_id,project_id) VALUES(?,?)').run(user,id);
  else db.prepare('DELETE FROM assistant_message_access WHERE user_id=? AND project_id=?').run(user,id);
  break;
 }
 if(body.action!=='link')db.prepare('DELETE FROM assistant_message_access WHERE user_id=? AND project_id=?').run(user,id);
 if(body.action==='remove')db.prepare('DELETE FROM assistant_memberships WHERE user_id=? AND project_id=?').run(user,id);
 else if(body.action==='toggle')db.prepare('UPDATE assistant_memberships SET enabled=1-enabled WHERE user_id=? AND project_id=?').run(user,id);
 else {
 if(!row.enabled)throw Error('Erişim kapalı.');
 const origin=process.env.NODE_ENV==='development'?`http://asistan.localhost:${req.nextUrl.port}`:`https://${assistantHost}`;
 link=origin+'/giris#davet='+issueAssistantLink(db,user,row.activated?'reset':'invite');
 message=row.activated?'Şifre yenileme bağlantısı 30 dakika geçerli.':'Davet 24 saat geçerli.';
 }break;
 }
 case 'brandLogin':{
 if(typeof body.enabled!=='boolean')throw Error('Giriş durumunu seçin.');
 setBrandLoginEnabled(db,id,body.enabled);message=body.enabled?'Marka girişi açıldı.':'Marka girişi kapatıldı, açık oturumlar sonlandı.';break;
 }
 case 'brandPassword':{
 if(body.password!==null&&typeof body.password!=='string')throw Error('Şifre girin.');
 await setBrandPassword(db,id,body.password);message=body.password===null?'Varsayılan şifreye dönüldü.':'Marka şifresi kaydedildi. Açık oturumlar sonlandı.';break;
 }
 case 'source':selectSource(db,id,String(body.platform),String(body.accountId));break;
 case 'refresh':{
 if(body.platform&&!['instagram','youtube','facebook'].includes(body.platform))throw Error('Geçersiz kanal.');
 const ok=await refreshAssistant(id,body.platform);message=ok?'OpenPost kontrol edildi. Kanal durumlarını inceleyin.':'Yayınlar alınamadı. Önceki kayıtlar korundu.';break;
 }
 case 'period':savePeriod(db,id,body.plan);break;
 case 'extend':{
 const end=String(body.end);if(!/^\d{4}-\d{2}-\d{2}$/.test(end)||!Number.isFinite(Date.parse(end))||new Date(end).toISOString().slice(0,10)!==end||end<dayTR())throw Error('Geçersiz tarih.');
 if(!db.prepare('UPDATE assistant_periods SET end=? WHERE project_id=? AND id=? AND end<?').run(end,id,String(body.period),end).changes)throw Error('Daha ileri bir tarih girin.');break;
 }
 case 'adjust':adjustUsage(db,id,String(body.item),body.amount,String(body.note||''));break;
 case 'actual':setActual(db,id,String(body.item),body.value,String(body.note||''));message='Gerçekleşen güncellendi.';break;
 case 'baseline':setBaseline(db,id,String(body.item),body.value);message='Başlangıç güncellendi.';break;
 case 'itemAdd':addItem(db,id,String(body.period),body.item);message='Kalem eklendi.';break;
 case 'itemUpdate':updateItem(db,id,String(body.id),body.item);message='Kalem güncellendi.';break;
 case 'itemArchive':archiveItem(db,id,String(body.id));message='Kalem kaldırıldı. Geçmiş kayıtlar korunur.';break;
 case 'itemMove':moveItem(db,id,String(body.id),Number(body.dir));message='Sıra güncellendi.';break;
 case 'periodDates':setPeriodDates(db,id,String(body.period),body.dates);message='Tarihler güncellendi.';break;
 case 'periodName':renamePeriod(db,id,String(body.period),body.name);break;
 default:throw Error('Geçersiz işlem.');
 }
 return reply({data:adminData(db,id),message,link});
 }catch(e){return reply({error:e instanceof Error&&e.constructor===Error&&!('code' in e)?e.message:'İşlem tamamlanamadı.'},400)}
}
