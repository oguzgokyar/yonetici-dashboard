import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { loader, request, result } from './growth-test-loader.mjs';
export function fixture(){const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY); INSERT INTO projects VALUES ('p'),('other'); CREATE TABLE project_strategy_ideas(id TEXT PRIMARY KEY,project_id TEXT,column_type TEXT,title TEXT,hook TEXT,description TEXT,structure_json TEXT,target_channel TEXT,skill_source TEXT,status TEXT,created_at TEXT,updated_at TEXT);`);return db;}
test('migration, scoped idempotency, atomic lease, partial versions and reset fence',()=>{
 const {GrowthStore}=loader()('src/lib/server/platform-growth-store.ts');const db=fixture();const s=new GrowthStore(db);new GrowthStore(db);
 const run=s.enqueue('p',request,{brandName:'Marka'},'hash'); assert.equal(s.enqueue('p',request,{brandName:'Marka'},'hash').id,run.id);
 assert.throws(()=>s.enqueue('p',{...request,objective:'other'},{},'hash'),/409/);assert.throws(()=>s.enqueue('missing',request,{},'hash'),/404/);
 const claimed=s.claim('a',1000);assert.equal(claimed.id,run.id);assert.equal(s.claim('b',1001),null);assert.equal(s.heartbeat(run.id,'b',1002),false);
 assert.equal(s.save(run.id,'b','instagram',result(),1002),false);assert.equal(s.save(run.id,'a','instagram',result(),1002),true);s.finish(run.id,'a',{},1003);
 assert.equal(s.latest('other','hash').length,0);assert.equal(s.latest('p','new')[0].stale,true);
 const retry=s.enqueue('p',{...request,idempotencyKey:'next'},{},'hash');s.claim('a',2000);s.finish(retry.id,'a',{instagram:'provider error'},2001);assert.equal(s.latest('p','hash').length,1);
 const reset=s.enqueue('p',{...request,idempotencyKey:'reset'},{},'hash');s.claim('a',3000);s.reset('p');assert.equal(s.save(reset.id,'a','instagram',result(),3001),false);assert.equal(s.latest('p','hash').length,0);
 db.close();
});
