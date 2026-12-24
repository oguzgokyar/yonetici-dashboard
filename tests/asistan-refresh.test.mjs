import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function load(name, deps={}){
 const source=readFileSync(new URL('../src/lib/server/'+name+'.ts',import.meta.url),'utf8');
 const api={};new Function('exports','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(api,key=>deps[key]??{});return api;
}
function setup(t,fetchProjectAnalytics){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY);INSERT INTO projects VALUES('a');
 CREATE TABLE content_posts(id TEXT PRIMARY KEY,project_id TEXT,integration_id TEXT,postiz_post_id TEXT,status TEXT);
 CREATE TABLE project_social_accounts(project_id TEXT,integration_id TEXT,identifier TEXT,name TEXT,profile TEXT,picture TEXT,disabled INTEGER,service TEXT, UNIQUE(project_id,integration_id));
 INSERT INTO project_social_accounts VALUES('a','fb','facebook','Test','','',0,'openpost');`);
 const store=load('asistan-store');store.migrateAssistantStore(db);
 const data=load('asistan-data',{'./database':{getDatabase:()=>db},'./openpost-client':{fetchProjectAnalytics,getOpenPostStoredConfig:()=>({enabled:false})},'./asistan-store':store});
 return {db,data};
}
test('comments require an exact local published post and omit provider identifiers',async t=>{
 const {db,data}=setup(t);data.selectSource(db,'a','facebook','fb');
 db.exec(`ALTER TABLE content_posts ADD COLUMN title TEXT;
 INSERT INTO content_posts(id,project_id,integration_id,postiz_post_id,status,title) VALUES('post','a','fb','remote','published','Başlık');
 INSERT INTO assistant_publications VALUES('a','post','remote','fb','published',datetime('now'),'https://www.facebook.com/reel/123');`);
 db.prepare('INSERT INTO assistant_daily_metrics VALUES(?,?,date(\'now\'),30,?)').run('a','fb',JSON.stringify({measured:[{renditionId:'r1',publicationId:'remote'},{renditionId:'r2',publicationId:'other'}]}));
 const calls=[];
 const {interactions}=load('asistan-interactions',{'./asistan-data':data,'./openpost-client':{readComments:async id=>{calls.push(id);return [{id:'hidden-id',text:'nice',at:'2026-12-01'}]}}});
 const result=await interactions(db,'a','brand:a','comments');
 assert.deepEqual(calls,['r1']);assert.equal(result.rows[0].title,'Başlık');assert.equal(JSON.stringify(result).includes('hidden-id'),false);
});
test('message preview requires personal grant and an exclusive active account; cached reads recheck it',async t=>{
 const {db,data}=setup(t);data.selectSource(db,'a','facebook','fb');
 db.exec(`CREATE TABLE assistant_memberships(user_id,project_id,enabled); CREATE TABLE assistant_message_access(user_id,project_id);
 INSERT INTO assistant_memberships VALUES('u','a',1),('brand:a','a',1);INSERT INTO assistant_message_access VALUES('brand:a','a')`);
 let calls=0;
 const {interactions,destination}=load('asistan-interactions',{'./asistan-data':data,'./openpost-client':{readConversations:async()=>{calls++;return []}}});
 assert.equal(destination('instagram','https://instagram.com.evil.invalid/p/x'),null);
 assert.equal(destination('instagram','https://instagram.com/p/x?ref=a'),'https://instagram.com/p/x');
 const get=(uid='u')=>interactions(db,'a',uid,'messages');
 assert.equal(await get(),null);assert.equal(await get('brand:a'),null);assert.equal(calls,0);
 db.exec("INSERT INTO assistant_message_access VALUES('u','a')");
 assert.equal((await get()).state,'ok');await get();assert.equal(calls,1);
 db.exec("INSERT INTO project_social_accounts SELECT 'b',integration_id,identifier,name,profile,picture,disabled,service FROM project_social_accounts");
 assert.equal(await get(),null);assert.equal(calls,1);
});
test('Facebook source, independent periods, overlapping refreshes and 3-hour interval',async t=>{
 const calls=[];const {db,data}=setup(t,async(p,a,d)=>{calls.push(d);if(d===7)throw Error();return {state:'ok',followers:7,series:[],measured:[{publishedAt:'2026-12-01',likes:3,shares:2,views:4,comments:1}]}});
 data.selectSource(db,'a','facebook','fb');await Promise.all([data.refreshAssistant('a'),data.refreshAssistant('a')]);
 assert.deepEqual(calls,[7,30]);assert.equal(data.sources(db,'a')[0].state,'partial');
 assert.equal(data.snapshot(db,'a','fb',30,'2026-01-01','2026-12-31').shares,2);
 const stamp='2026-12-24T00:02:00Z';assert.equal(data.due(stamp,true,Date.parse(stamp)+10799999),false);assert.equal(data.due(stamp,true,Date.parse(stamp)+10800000),true);
});
