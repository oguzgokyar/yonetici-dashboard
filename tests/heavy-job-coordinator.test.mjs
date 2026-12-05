import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import http from 'node:http';
const url = new URL('../src/lib/server/heavy-job-coordinator.ts', import.meta.url);
test('remote coordination fails closed and holds claim through awaited work', async () => {
  assert.ok(existsSync(url), 'remote coordinator client must exist');
  const {withHeavyJob} = await import(url.href);
  await assert.rejects(withHeavyJob('job', 'claim', async () => assert.fail('must not run'), {url:'',token:''}), /configured/);
  const events = [];
  let busy = true;
  const server = http.createServer(async (req,res) => {
    assert.equal(req.headers.authorization, 'Bearer secret');
    let text=''; for await (const chunk of req) text+=chunk;
    const body=JSON.parse(text); assert.deepEqual(body,{job_id:'job',claim_id:'claim'});
    events.push(req.url);
    res.setHeader('content-type','application/json');
    if(req.url==='/v1/acquire' && busy){busy=false;res.writeHead(409);res.end('{"acquired":false}');}
    else res.end(req.url==='/v1/acquire' ? '{"acquired":true}' : '{"released":true}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const config={url:`http://127.0.0.1:${server.address().port}`,token:'secret',pollMs:1};
    assert.equal(await withHeavyJob('job','claim',async()=>{events.push('work');return 42;},config),42);
    assert.deepEqual(events,['/v1/acquire','/v1/acquire','work','/v1/release']);
    await assert.rejects(withHeavyJob('job','claim',async()=>{throw new Error('failed');},config),/failed/);
    assert.equal(events.at(-1),'/v1/release');
  }finally{server.close();}
});
