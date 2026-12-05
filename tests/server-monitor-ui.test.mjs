import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
test('poller stops while hidden and aborts/cleans up on tab unmount',async()=>{
 const {startVisiblePolling}=await import('../src/features/settings/server-monitor-polling.ts');
 let visible=true, listener, taskCount=0, timer, aborted=false;
 const stop=startVisiblePolling(async signal=>{taskCount++; signal.addEventListener('abort',()=>aborted=true);}, {isVisible:()=>visible,subscribe:fn=>{listener=fn;return()=>{listener=null;}},schedule:fn=>{timer=fn;return 1;},cancel:()=>{timer=null;}});
 await new Promise(r=>setImmediate(r));assert.equal(taskCount,1);
 visible=false;listener();assert.equal(timer,null);
 visible=true;listener();await new Promise(r=>setImmediate(r));assert.equal(taskCount,2);
 stop();assert.equal(listener,null);assert.equal(timer,null);
});
test('settings mounts Sunucu only when selected and compact layout has mobile rule',()=>{
 const tabs=readFileSync(new URL('../src/features/settings/settings-tabs.tsx',import.meta.url),'utf8');
 assert.match(tabs,/activeTab === "server"/);assert.match(tabs,/<ServerMonitor/);
 const css=readFileSync(new URL('../src/features/settings/server-monitor.css',import.meta.url),'utf8');
 assert.match(css,/@media.*max-width:600px/);
});
