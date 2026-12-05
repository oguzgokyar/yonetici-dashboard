import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {loader} from './growth-test-loader.mjs';
test('runner remains active after 240 seconds but has a bounded deadline',()=>{
 const f='src/lib/server/google-vids-runner-policy.ts';const policy=fs.existsSync(f)?loader()(f).googleVidsRunnerDecision:()=> 'failed';
 assert.equal(policy('running','rendering',250_000,1_800_000),'wait');
 assert.equal(policy('running','rendering',1_800_001,1_800_000),'cancel');
 assert.equal(policy('running','complete',250_000,1_800_000),'complete');
 assert.equal(policy('running','cancelled',20,1_800_000),'cancel');
});
