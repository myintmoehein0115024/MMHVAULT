// R102: isolated build-only network QA. No positive guest authorization,
// no real secret, no auth login, no database writes, no native dependency retest.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createTurnstileVerifier} from './guest-support-r3-transport.mjs';
if(process.env.CONTEXT!=='branch-deploy'||process.env.BRANCH!=='guest-support-r94-browser-preview'||process.env.SITE_ID!=='8008d8b7-28a9-4047-8823-60aaaacb90f3')throw Error('R102 scope denied');
if(process.versions.node.split('.')[0]!=='22')throw Error('R102 requires Node 22');
const key=process.env.MMH_R102_QA_PUBLISHABLE_KEY;
const hasKey=typeof key==='string'&&/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key);
const root='https://ldivswlhtgmznzwhzsoi.supabase.co';
const url='https://challenges.cloudflare.com/turnstile/v0/siteverify';
const checks={};const timeout=()=>AbortSignal.timeout(12000);
async function safe(label,fn){try{checks[label]=await fn()}catch{checks[label]={passed:false,error:'network_or_contract_failure'}}}
async function json(url,opts){const r=await fetch(url,{...opts,redirect:'error',cache:'no-store',signal:timeout()});return {status:r.status,data:await r.json()}}
await safe('supabase_health',async()=>{const r=await json(root+'/auth/v1/health',{headers:hasKey?{apikey:key}:{}});return {passed:hasKey?r.status===200:[401,403].includes(r.status),status:r.status,scope:hasKey?'authenticated_gateway_health':'missing_key_gateway_only'}});
for(const variant of ['missing','invalid'])await safe('closed_rpc_'+variant,async()=>{
 const headers={'Content-Type':'application/json',Accept:'application/json','Content-Profile':'public'};if(hasKey)headers.apikey=key;
 if(variant==='invalid')headers['x-mmh-guest-capability']='0'.repeat(64);
 const r=await json(root+'/rest/v1/rpc/mmh_guest_gateway_r97',{method:'POST',headers,body:JSON.stringify({p_op:'active_guest',p_args:['0'.repeat(64)]})});
 const code=r.data?.code;
 return {passed:[401,403].includes(r.status)&&(hasKey?code==='42501':true),scope:hasKey?'rpc_permission':'missing_key_gateway_only',status:r.status,code:['42501','PGRST202','PGRST301'].includes(code)?code:'other'};
});
const dummy='XXXX.DUMMY.TOKEN.XXXX';
const fixture={pass:'1x0000000000000000000000000000000AA',fail:'2x0000000000000000000000000000000AA',duplicate:'3x0000000000000000000000000000000AA'};
for(const [name,secret] of Object.entries(fixture))await safe('turnstile_'+name,async()=>{
 const r=await json(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:dummy})});
 const expected=name==='pass'?r.data?.success===true&&r.data?.hostname==='example.com'&&r.data?.action===undefined:r.data?.success===false&&(r.data?.['error-codes']||[]).includes(name==='fail'?'invalid-input-response':'timeout-or-duplicate');
 return {passed:r.status===200&&expected,status:r.status,expectedContract:expected};
});
await safe('strict_production_verifier_rejects_dummy',async()=>{
 let claims=0,calls=0,providerSuccess=false;
 const verify=createTurnstileVerifier({secret:fixture.pass,hostname:'mmhvault.com',action:'guest_support',request:async(u,o)=>{
  if(u!==url)throw Error('wrong target');calls++;
  const r=await fetch(u,{...o,redirect:'error'});const d=await r.clone().json();providerSuccess=r.ok&&d.success===true;return r;
 },claimChallenge:async()=>{claims++;return true}});
 const accepted=await verify(dummy);
 return {passed:accepted===false&&claims===0&&calls===1&&providerSuccess,accepted,claims,providerSuccess};
});
const out={status:Object.values(checks).every(x=>x.passed===true)?'passed':'incomplete',scope:hasKey?'closed RPC denial and official dummy Siteverify over actual HTTPS only':'gateway HTTPS without API key and official dummy Siteverify only',rpcPermissionVerified:hasKey&&checks.closed_rpc_missing?.passed===true&&checks.closed_rpc_invalid?.passed===true,commit:process.env.COMMIT_REF||null,node:process.versions.node,checks};
const dest=join(dirname(fileURLToPath(import.meta.url)),'../admin-netlify/public/r102-network');
mkdirSync(dest,{recursive:true});writeFileSync(join(dest,'result.json'),JSON.stringify(out,null,2)+'\n');
console.log('R102 network QA '+out.status+'; sanitized result published, no live service enabled');
if(checks.closed_rpc_missing?.status===200||checks.closed_rpc_invalid?.status===200)throw Error('R102 unexpected RPC access');
