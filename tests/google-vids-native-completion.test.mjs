import test from 'node:test';
import assert from 'node:assert/strict';
import {loader} from './growth-test-loader.mjs';
import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync(':memory:');
db.exec(`CREATE TABLE generation_jobs(id TEXT, project_id TEXT, type TEXT, status TEXT, request_json TEXT,error TEXT,response_json TEXT,progress_json TEXT,completed_at TEXT)`);
db.prepare('INSERT INTO generation_jobs VALUES (?,?,?,?,?,?,?,?,?)').run('fixture','project','google-vids','running','{}','old timeout',null,null,null);
import path from 'node:path';
import fs from 'node:fs';
const route=loader({'node:path':{...path,default:path},'node:fs':{...fs,default:fs},'@/lib/server/database':{getDatabase:()=>db},'@/lib/server/canva-config':{getCanvaConfig:()=>({callbackToken:''})}})('src/app/api/internal/google-vids/jobs/[jobId]/complete/route.ts');
// Resolve source helper before callback runs in an isolated scratch cwd.
test('rejects video lacking native completion evidence before writing or completing',async()=>{
 const form=new FormData();form.set('video',new Blob(['not-native']),'video.mp4');
 const res=await route.POST(new Request('http://local',{method:'POST',body:form}),{params:Promise.resolve({jobId:'fixture'})});
 assert.equal(res.status,422);
 assert.equal(db.prepare('SELECT status FROM generation_jobs').get().status,'running');
});
test('actual native callback clears late timeout and persists evidence',async()=>{
 const mp4='/opt/data/cache/scratch/vids_repaired_04b6f724-97c8-4776-a1a0-bac0dae3a441.mp4';
 const meta=JSON.parse(fs.readFileSync(mp4+'.native.json'));meta.jobId='fixture';
 const scenes=JSON.parse(fs.readFileSync('/opt/data/cache/scratch/vids_scenes_04b6f724-97c8-4776-a1a0-bac0dae3a441.json'));scenes[0].voiceoverTr='Gelecek bilimciler açıkladı.';
 db.prepare('UPDATE generation_jobs SET request_json=?').run(JSON.stringify({aspectRatio:'9:16',scenes,musicSpec:{musicPromptEn:'native'}}));
 const form=new FormData();form.set('video',new Blob([fs.readFileSync(mp4)]),'native.mp4');form.set('nativeMetadata',JSON.stringify(meta));
 const scratch=fs.mkdtempSync('/opt/data/cache/scratch/vids-callback-');const old=process.cwd();process.chdir(scratch);
 try { const res=await route.POST(new Request('http://local',{method:'POST',body:form}),{params:Promise.resolve({jobId:'fixture'})});assert.equal(res.status,200);const row=db.prepare('SELECT * FROM generation_jobs').get();assert.equal(row.error,null);assert.equal(row.status,'complete');assert.equal(JSON.parse(row.response_json).nativeMetadata.sha256,meta.sha256);assert.deepEqual(fs.readFileSync('.data/video-renders/fixture.mp4'),fs.readFileSync(mp4)); }
 finally {process.chdir(old);fs.rmSync(scratch,{recursive:true,force:true});}
});
test('explicit user cancellation cannot be revived by late callback',async()=>{
 db.prepare("UPDATE generation_jobs SET status='failed', error='Kullanıcı tarafından iptal edildi.'").run();
 const form=new FormData();form.set('video',new Blob(['bytes']),'native.mp4');form.set('nativeMetadata',JSON.stringify({exportSource:'google-vids-native',jobId:'fixture',downloadState:'completed'}));
 const res=await route.POST(new Request('http://local',{method:'POST',body:form}),{params:Promise.resolve({jobId:'fixture'})});assert.equal(res.status,409);
});
