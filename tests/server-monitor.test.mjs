import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({resolve(s,c,n){if(s==='server-only')return{url:'data:text/javascript,export {};',shortCircuit:true}; if(s.startsWith('@/')) return {url:new URL(`../src/${s.slice(2)}.ts`,import.meta.url).href,shortCircuit:true}; return n(s,c);}});
test('local collector returns real scoped metrics without raw process names or command lines',async()=>{
 const monitor=await import('../src/lib/server/server-monitor.ts');
 const snapshot=await monitor.collectLocalMetrics();
 assert.equal(snapshot.scope,'local-proc'); assert.ok(snapshot.sampledAt);
 assert.ok(snapshot.memory.totalBytes>0); assert.ok(snapshot.memory.usedBytes>=0);
 assert.ok(snapshot.cpuPercent>=0 && snapshot.cpuPercent<=100);
 assert.ok(snapshot.processes.length<=12);
 for(const p of snapshot.processes) assert.deepEqual(Object.keys(p).sort(),['category','pid','rssBytes']);
 assert.doesNotMatch(JSON.stringify(snapshot),/cmdline|environ|Authorization/);
});
test('host adapter validates scope and strips unexpected secret fields',async()=>{
 const {sanitizeHostMetrics}=await import('../src/lib/server/server-monitor.ts');
 const input={scope:'host',sampledAt:new Date().toISOString(),cpuPercent:20,memory:{totalBytes:100,usedBytes:25},swap:{totalBytes:0,usedBytes:0,inBytesPerSecond:0,outBytesPerSecond:0},processes:[{pid:10,category:'python',rssBytes:42,cmdline:'SECRET'}],token:'SECRET'};
 assert.doesNotMatch(JSON.stringify(sanitizeHostMetrics(input)),/SECRET|cmdline|token/);
 assert.equal(sanitizeHostMetrics({...input,scope:'local-proc'}).scope,'local-proc');
 assert.throws(()=>sanitizeHostMetrics({...input,scope:'unknown'}));
 assert.throws(()=>sanitizeHostMetrics({...input,cpuPercent:101}));
});
test('production jobs are bounded, attributed and do not fabricate heartbeat or leak free text',async()=>{
 const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE generation_jobs(id TEXT,project_id TEXT,type TEXT,status TEXT,progress_json TEXT,created_at TEXT,completed_at TEXT)');
 const insert=db.prepare('INSERT INTO generation_jobs VALUES(?,?,?,?,?,?,?)');
 for(let i=0;i<60;i++)insert.run(String(i),'project','canva','queued','{}',new Date().toISOString(),null);
 insert.run('active','project','video','rendering',JSON.stringify({percent:25,updatedAt:'2020-01-01T00:00:00Z',detail:'SECRET',phase:'SECRET'}),new Date().toISOString(),null);
 const {readMonitorJobs}=await import('../src/lib/server/server-monitor-jobs.ts');
 const result=readMonitorJobs(db,'queued',0);assert.equal(result.jobs.length,25);assert.equal(result.hasMore,true);assert.equal(result.total,60);
 assert.equal(readMonitorJobs(db,'queued',50).jobs.length,10);
 const active=readMonitorJobs(db,'active',0).jobs[0];assert.equal(active.source,'production');assert.equal(active.stale,true);assert.equal(active.startedAt,null);assert.equal(active.progressPercent,25);
 assert.doesNotMatch(JSON.stringify(active),/SECRET/);db.close();
});
test('API rejects anonymous access before sampling and protects session creation',async()=>{
 const route=await import('../src/app/api/system/server-status/route.ts');
 assert.equal((await route.GET(new Request('https://dashboard.example/api/system/server-status'))).status,401);
 const session=await import('../src/app/api/system/server-status/session/route.ts');
 assert.equal((await session.POST(new Request('https://dashboard.example/api/system/server-status/session',{method:'POST',body:'{}'}))).status,403);
});
test('remote collector sends Bearer auth and preserves namespace scope with attributed browser claims',async()=>{
 const {createServer}=await import('node:http');
 const server=createServer((req,res)=>{assert.equal(req.headers.authorization,'Bearer synthetic-host-token');res.setHeader('Content-Type','application/json');res.end(JSON.stringify({scope:'local-proc',sampledAt:new Date().toISOString(),cpuPercent:1,memory:{totalBytes:100,usedBytes:10},swap:{totalBytes:0,usedBytes:0,inBytesPerSecond:0,outBytesPerSecond:0},processes:[],jobs:[{id:'seo:test',service:'seo',status:'running',createdAt:new Date().toISOString(),startedAt:null,finishedAt:null,heartbeat:null,progressPercent:null,cmdline:'SECRET'}]}));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 process.env.SERVER_MONITOR_HOST_URL=`http://127.0.0.1:${server.address().port}/metrics`;process.env.SERVER_MONITOR_HOST_TOKEN='synthetic-host-token';
 try{const {collectHostMetrics}=await import('../src/lib/server/server-monitor.ts');const result=await collectHostMetrics();assert.equal(result.state,'ready');assert.equal(result.metrics.scope,'local-proc');assert.equal(result.jobs[0].service,'seo');assert.equal(result.jobs[0].startedAt,null);assert.doesNotMatch(JSON.stringify(result),/SECRET|synthetic-host-token/);}finally{delete process.env.SERVER_MONITOR_HOST_URL;delete process.env.SERVER_MONITOR_HOST_TOKEN;await new Promise(r=>server.close(r));}
});
test('monitor authentication fails closed and signed session is scoped',async()=>{
 const security=await import('../src/lib/server/server-monitor-security.ts');
 delete process.env.SERVER_MONITOR_ADMIN_TOKEN; delete process.env.SYSTEM_UPDATE_TOKEN;
 assert.throws(()=>security.requireServerMonitorAdmin(new Request('https://dashboard.example/api/system/server-status')));
 process.env.SERVER_MONITOR_ADMIN_TOKEN='synthetic-admin';
 const cookie=security.createServerMonitorSession('synthetic-admin');
 assert.match(cookie,/HttpOnly; SameSite=Strict; Path=\/api\/system\/server-status/);
 const request=(value)=>new Request('https://dashboard.example/api/system/server-status',{headers:{Cookie:value}});
 security.requireServerMonitorAdmin(request(cookie.split(';')[0]));
 assert.throws(()=>security.requireServerMonitorAdmin(request(cookie.split(';')[0]+'x')));
 assert.throws(()=>security.createServerMonitorSession('wrong'));
});
