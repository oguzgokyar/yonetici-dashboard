import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from '../node_modules/typescript/lib/typescript.js';
import {createRequire} from 'node:module';
const nativeRequire=createRequire(import.meta.url);
const sourceUrl=new URL('../src/lib/server/production-worker.ts',import.meta.url);
async function worker(stubs){
 const source=fs.readFileSync(sourceUrl,'utf8');
 const output=ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022});
 const exports={};new Function('require','exports',output)(name=>name.startsWith('node:')?nativeRequire(name):(stubs[name]||{}),exports);return exports;
}
test('FIFO claims real job IDs, releases on errors, and keeps later work waiting',async()=>{
 const events=[];let finish;const pending=new Promise(resolve=>finish=resolve);
 const w=await worker({'@/lib/server/heavy-job-coordinator':{withHeavyJob:async(job,claim,fn)=>{events.push('acquire:'+job);try{return await fn();}finally{events.push('release:'+job);}}}});
 const first=w.runInFifoQueue('a',async()=>{events.push('a');await pending;});
 const second=w.runInFifoQueue('b',async()=>events.push('b'));
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.deepEqual(events,['acquire:production:a','a']);finish();await Promise.all([first,second]);
 assert.deepEqual(events,['acquire:production:a','a','release:production:a','acquire:production:b','b','release:production:b']);
});
test('Canva dispatch retains dashboard claim until callback and allows browser reentrancy without deadlock',async()=>{
 delete globalThis.__fifoProductionQueue;
 let status='queued';let dispatched;const sent=new Promise(resolve=>dispatched=resolve);const events=[];const claims=new Set();
 const job={id:'canva1',project_id:'p',prompt:'test',request_json:'{}',type:'canva'};
 const db={prepare(sql){return {get(){if(sql.includes('SELECT status'))return {status};if(sql.includes("status IN"))return !['queued','complete','failed'].includes(status)?job:undefined;if(sql.includes("status = 'queued'"))return status==='queued'?job:undefined;},run(...args){if(sql.includes("status='dispatching'"))status='dispatching';if(sql.includes("SET status='running'"))status='running';return {changes:1};}};}};
 const coord={async acquireHeavyJob(id,claim){assert.equal(id,'canva:canva1');claims.add(claim);events.push('acquire:'+claim);},async releaseHeavyJob(id,claim){claims.delete(claim);events.push('release:'+claim);},async withHeavyJob(id,claim,fn){assert.equal(claims.size,0);return fn();}};
 const w=await worker({'@/lib/server/database':{getDatabase:()=>db},'@/lib/server/heavy-job-coordinator':coord,'@/lib/server/canva-config':{getCanvaConfig:()=>({}),createJobCallbackToken:()=>''},'@/lib/server/hermes-canva-task':{buildHermesCanvaTaskPrompt:()=>''},'@/lib/server/hermes-agent-client':{dispatchHermesCanvaTask:async()=>{dispatched();return {dispatched:true};}}});
 const old=process.env.CANVA_CALLBACK_BASE_URL;process.env.CANVA_CALLBACK_BASE_URL='http://callback';
 try{
  w.triggerProductionWorker();await sent;
  let later=false;const next=w.runInFifoQueue('next',async()=>{later=true;});
  await coord.acquireHeavyJob('canva:canva1','browser');await coord.releaseHeavyJob('canva:canva1','browser');
  await new Promise(resolve=>setTimeout(resolve,10));assert.equal(later,false);assert.ok(claims.has('dashboard:canva1'));
  status='complete';await w.finishCanvaCoordination('canva1');await next;assert.equal(later,true);assert.equal(claims.size,0);
 }finally{if(old===undefined)delete process.env.CANVA_CALLBACK_BASE_URL;else process.env.CANVA_CALLBACK_BASE_URL=old;delete globalThis.__fifoProductionQueue;}
});

test('Canva callback lifetime has no age bypass and drains claim per actual job',()=>{
  const s=fs.readFileSync(sourceUrl,'utf8');
 const complete=fs.readFileSync(new URL('../src/app/api/internal/hermes-canva/jobs/[jobId]/complete/route.ts',import.meta.url),'utf8');
 const fail=fs.readFileSync(new URL('../src/app/api/internal/hermes-canva/jobs/[jobId]/fail/route.ts',import.meta.url),'utf8');
    const prompt=fs.readFileSync(new URL('../src/lib/server/hermes-canva-task.ts',import.meta.url),'utf8');
 assert.ok(prompt.includes('HEAVY_JOB_ID=canva:'), 'browser must receive reentrant semantic job ID');
 const video=fs.readFileSync(new URL('../src/lib/server/canva-video-service.ts',import.meta.url),'utf8');
 assert.ok(video.includes('acquireHeavyJob'), 'manual exports must acquire shared claim');
 assert.ok(video.includes('exportPackageVideoUnderClaim'), 'all export work runs under claim');
 assert.ok(video.includes('coordinationJobId'), 'auto-export browser must join same job');
 assert.ok(complete.includes('coordination_uncertain'), 'uncertain export must not unlock still-running work');
 assert.ok(complete.includes('await finishCanvaCoordination(jobId)'), 'complete must release async claim');
 assert.ok(complete.includes('await exportPackageVideoHelper'), 'auto video lifetime must be awaited');
 assert.ok(fail.includes('await finishCanvaCoordination(jobId)'), 'fail must release async claim');
 assert.ok(!s.includes("'-10 minutes'"),'age must not silently authorize parallel work');
 assert.ok(s.includes('waitForCanvaCompletion(job.id)'), 'dispatch must wait for true completion');
 assert.ok(!s.includes('runInFifoQueue("db-drain"'), 'drain must not acquire unrelated parent claim');
});
