import test from 'node:test';
import assert from 'node:assert/strict';
import { loader, request, result } from './growth-test-loader.mjs';
test('request whitelist, limits and honest result contract', () => {
 const v = loader()('src/lib/strategy-growth-validation.ts');
 assert.deepEqual(v.validateGrowthRequest(request), request);
 for (const bad of [{...request, platforms:['facebook']},{...request, objective:''},{...request, objective:'a'.repeat(2001)},{...request, capacity:{postsPerWeek:100,hoursPerWeek:1}}]) assert.throws(() => v.validateGrowthRequest(bad));
 assert.ok(v.validateGrowthResult(result(), 'instagram', request.capacity));
 for (const bad of [{},{...result(), kpis:[{...result().kpis[0], baseline:42}]},{...result(), evidence:[{sourceUrl:'javascript:alert(1)'}]},{...result(), contentMix:[{format:'long_video', postsPerWeek:3,purpose:'x'}]}]) assert.throws(() => v.validateGrowthResult(bad,'instagram',request.capacity));
});
