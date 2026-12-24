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
 INSERT INTO project_social_accounts VALUES('a','fb','facebook','Test','','',0,'openpost');
 CREATE TABLE assistant_settings(project_id TEXT PRIMARY KEY,enabled INTEGER,messages INTEGER NOT NULL DEFAULT 0);INSERT INTO assistant_settings VALUES('a',1,0);`);
 const store=load('asistan-store');store.migrateAssistantStore(db);
 const data=load('asistan-data',{'./database':{getDatabase:()=>db},'./openpost-client':{fetchProjectAnalytics,getOpenPostStoredConfig:()=>({enabled:false})},'./asistan-store':store});
 return {db,data};
}
const comment=(id,publication)=>({id,author:'Ayşe',text:'nice',at:new Date().toISOString(),unread:0,title:'Başlık',url:'https://www.facebook.com/reel/123',publication});
test('comments cover every post on an exclusive channel, only own posts on a shared one, and omit provider identifiers',async t=>{
 const {db,data}=setup(t);data.selectSource(db,'a','facebook','fb');
 db.exec(`INSERT INTO content_posts(id,project_id,integration_id,postiz_post_id,status) VALUES('post','a','fb','own','published')`);
 const calls=[];
 const {interactions}=load('asistan-interactions',{'./asistan-data':data,'./openpost-client':{readComments:async(account,platform,since)=>{calls.push([account,platform,Date.now()-since]);return {complete:true,items:[comment('c1','own'),comment('c2','external')]}}}});
 const result=await interactions(db,'a','comments');
 assert.deepEqual(calls.map(c=>c.slice(0,2)),[['fb','facebook']]);assert.ok(Math.abs(calls[0][2]-30*864e5)<5000);
 assert.equal(result.rows.length,2);assert.equal(result.rows[0].href,'https://www.facebook.com/reel/123');
 assert.equal(/c1|c2|own|external/.test(JSON.stringify(result)),false);
 db.exec("INSERT INTO project_social_accounts SELECT 'b',integration_id,identifier,name,profile,picture,disabled,service FROM project_social_accounts");
 assert.equal((await interactions(db,'a','comments')).rows.length,1);
});
test('message preview follows the admin brand switch and an exclusive account; cached reads recheck it',async t=>{
 const {db,data}=setup(t);data.selectSource(db,'a','facebook','fb');
 let calls=0;
 const {interactions,destination}=load('asistan-interactions',{'./asistan-data':data,'./openpost-client':{readConversations:async()=>{calls++;return {complete:true,items:[]}}}});
 assert.equal(destination('instagram','https://instagram.com.evil.invalid/p/x'),null);
 assert.equal(destination('instagram','https://instagram.com/p/x?ref=a'),'https://instagram.com/p/x');
 const get=()=>interactions(db,'a','messages');
 assert.equal(await get(),null);assert.equal((await interactions(db,'a','comments')).canReadMessages,false);assert.equal(calls,0);
 db.exec("UPDATE assistant_settings SET messages=1");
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
