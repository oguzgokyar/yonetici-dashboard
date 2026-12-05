import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {loader} from './growth-test-loader.mjs';
test('frontend reconciliation returns null after late completion',()=>{
 const file='src/lib/google-vids-job-notification.ts';
 const reconcile=fs.existsSync(file)?loader()(file).googleVidsFailureNotification:()=>({error:'stale'});
 assert.equal(reconcile([{id:'a',status:'complete',error:'stale'}]),null);
});
