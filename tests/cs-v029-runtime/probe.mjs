// V0.2.9 fixed public KDF probe. No real passwords, external packages or DB.
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { performance } from 'node:perf_hooks';
const EXPECTED=Buffer.from('bff2ee3168b32dd6c66c2d04b969bbda24f5a6ec3fd9bb03167d288663d23f50','hex');
export function fixedProbe(){
  const start=performance.now();
  const actual=scryptSync('MMHVAULT-v028-public-fixture','mmh-v028-test-001',32,{N:131072,r:8,p:1,maxmem:192*1024*1024});
  try { return {matched:timingSafeEqual(actual,EXPECTED),elapsedMs:Math.round(performance.now()-start)}; }
  finally { actual.fill(0); }
}
export function closedHandler(){
  return new Response(JSON.stringify({error:'service_closed',syntheticOnly:true}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
// This exact deployable entry point never invokes fixedProbe, accepts credentials or accesses data.
// Any activation must be a new reviewed version with verified identity and durable global reservation.
if (typeof Deno !== 'undefined') Deno.serve(closedHandler);
