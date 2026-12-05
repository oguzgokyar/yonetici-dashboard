import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {loader} from './growth-test-loader.mjs';
const load=loader();const file='src/lib/server/google-vids-native-artifact.ts';
const mp4='/opt/data/cache/scratch/vids_repaired_04b6f724-97c8-4776-a1a0-bac0dae3a441.mp4';
const meta=JSON.parse(fs.readFileSync(mp4+'.native.json'));const req={aspectRatio:'9:16',durationSeconds:30,scenes:JSON.parse(fs.readFileSync('/opt/data/cache/scratch/vids_scenes_'+meta.jobId+'.json')),musicSpec:{musicPromptEn:'native music'}};
test('rejects actual native artifact with incomplete first-scene caption transcript',()=>{assert.throws(()=>load(file).validateGoogleVidsNativeArtifact(mp4,meta,meta.jobId,req),/caption transcript/)});
test('rejects upload hash mismatch',()=>{assert.throws(()=>load(file).validateGoogleVidsNativeArtifact(mp4,{...meta,sha256:'0'.repeat(64)},meta.jobId,req))});
test('rejects missing scene caption',()=>{assert.throws(()=>load(file).validateGoogleVidsNativeArtifact(mp4,{...meta,layers:meta.layers.slice(0,2)},meta.jobId,req))});
test('rejects native source claim on invalid bytes',()=>{assert.throws(()=>load(file).validateGoogleVidsNativeArtifact('missing',meta,meta.jobId,req))});
