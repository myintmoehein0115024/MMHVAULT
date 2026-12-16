// R97 candidate only. No environment loader, production entrypoint or enabled deployment.
// Existing R3/R5/R9/R10 transport and R45 image gate retained; no direct database login.
import {createDatabaseGuestCore} from './guest-support-r5-db-bridge.mjs';
import {createGuestTransport,createTurnstileVerifier} from './guest-support-r3-transport.mjs';
import {createNetlifyGuestHandler} from './guest-support-r10-netlify-adapter.mjs';
import {createHash,createHmac,randomBytes} from 'node:crypto';
import {createRpcQuery} from './guest-support-r97-rpc-query.mjs';
import {createReviewedImageAdapter} from './guest-support-r45-image-release-gate.mjs';
const PAGE='https://mmhvault.com',API='https://support.mmhvault.com';
const digest=x=>createHash('sha256').update(x).digest('hex');
const closed=()=>new Response(JSON.stringify({ok:false,error:'guest_support_unavailable'}),{status:503,headers:{'Cache-Control':'no-store, private','Content-Type':'application/json; charset=utf-8','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createGuestRpcRuntime({enabled=false,reviewedIsolation=false,approvedRuntime=false,reviewedCredentials=false,projectRef,apiKey,capability,sharp,reviewedLock=false,nativeTestPassed=false,securityReviewed=false,turnstileSecret,rateKey,fetcher=globalThis.fetch,clock=Date.now}={}){
 const ready=enabled===true&&reviewedIsolation===true&&approvedRuntime===true&&reviewedCredentials===true&&typeof fetcher==='function'&&typeof clock==='function'&&typeof turnstileSecret==='string'&&turnstileSecret.length>0&&Buffer.isBuffer(rateKey)&&rateKey.length===32;
 if(!ready)return closed;
 let query,normalizePhoto;
 try{
  query=createRpcQuery({projectRef,apiKey,capability,fetcher});
  normalizePhoto=createReviewedImageAdapter({sharp,reviewedLock,nativeTestPassed,securityReviewed});
 }catch{return closed}
 let core;
 const verify=createTurnstileVerifier({secret:turnstileSecret,hostname:'mmhvault.com',request:fetcher,claimChallenge:t=>core.claimChallenge(t)});
 const normalize=async f=>{const p=await normalizePhoto(f);if(!p||!['image/jpeg','image/png','image/webp'].includes(p.type)||!(p.bytes instanceof Uint8Array)||!p.bytes.length||p.bytes.length>3145728)throw Object.assign(Error('invalid_image'),{code:'invalid_image'});return p};
 core=createDatabaseGuestCore({query,crypto:{random:()=>randomBytes(32).toString('hex'),digest},verifyCaptcha:verify,now:clock});
 const transport=createGuestTransport({core,origin:PAGE,normalizePhoto:normalize,enabled:true});
 const key=Buffer.from(rateKey);
 return createNetlifyGuestHandler({siteDomain:'mmhvault.com',pageOrigin:PAGE,apiOrigin:API,transport,rateHash:ip=>createHmac('sha256',key).update(ip).digest('hex'),enabled:true});
}
