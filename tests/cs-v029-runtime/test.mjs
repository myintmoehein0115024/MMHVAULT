import assert from 'node:assert/strict';
import {fixedProbe,closedHandler} from './probe.mjs';
let n=0;
for(const method of ['GET','POST','OPTIONS','DELETE']){
 const r=closedHandler(new Request('https://fixture.invalid/benchmark',{method}));
 assert.equal(r.status,503); assert.equal(r.headers.get('Cache-Control'),'no-store'); assert.deepEqual(await r.json(),{error:'service_closed',syntheticOnly:true}); n++;
}
const start=process.cpuUsage(); const p=fixedProbe();const cpu=process.cpuUsage(start);
assert.equal(p.matched,true); n++;
console.log(JSON.stringify({passed:n,total:5,elapsedMs:p.elapsedMs,cpuMs:Math.round((cpu.user+cpu.system)/1000),node:process.version}));
