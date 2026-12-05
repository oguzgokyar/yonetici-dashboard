import test from 'node:test';
import assert from 'node:assert/strict';
import {loader, request} from './growth-test-loader.mjs';
import {fixture} from './platform-growth-store.test.mjs';
for (const action of ['reset','claim']) test(`finish fences a ${action} interleaved after its read`,()=>{
 const {GrowthStore}=loader()('src/lib/server/platform-growth-store.ts'); const db=fixture();const store=new GrowthStore(db);
 const run=store.enqueue('p',request,{},'h');store.claim('old',1000);
 const original=store.savedPlatforms.bind(store);let injected=false;
 store.savedPlatforms=(id)=>{const saved=original(id);if(!injected){injected=true;if(action==='reset')db.prepare("UPDATE project_growth_runs SET status='cancelled',lease_owner=NULL,lease_expires_at=NULL WHERE id=?").run(id);else db.prepare("UPDATE project_growth_runs SET lease_owner='new',lease_expires_at=200000 WHERE id=?").run(id);}return saved;};
 assert.equal(store.finish(run.id,'old',{},1001),false);
 const after=store.run('p',run.id);assert.equal(after.status,action==='reset'?'cancelled':'running');assert.equal(after.lease_owner,action==='reset'?null:'new');db.close();
});
