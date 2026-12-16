import {readReviewedConfig} from './r98-deployment-config.mjs';
import {createGuestRpcRuntime} from './guest-support-r97-runtime.mjs';
const PAGE='https://mmhvault.com',API='https://support.mmhvault.com';
const ROUTE=/^\/api\/guest-support\/(start|resume|history|send|photo|revoke)$/;
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; sandbox",'Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'};
const cors={'Access-Control-Allow-Origin':PAGE,'Access-Control-Allow-Credentials':'true','Cross-Origin-Resource-Policy':'same-site'};
const deny=(status,error,extra={})=>new Response(JSON.stringify({ok:false,error}),{status,headers:{...headers,'Cross-Origin-Resource-Policy':'same-origin',...extra}});
// Log only fixed event names, never inputs, error objects, headers, IP, URLs,
// credentials, body, identity, timing identifiers or provider responses.
const EVENTS=new Set(['config_unavailable','image_unavailable','runtime_unavailable','upstream_failure']);
function safeEvent(write,event){if(EVENTS.has(event)&&typeof write==='function'){try{write(JSON.stringify({component:'guest-support',event}))}catch{}}}
export function createReviewedEntry({review={},read,loadSharp,writeLog,clock=Date.now,fetcher=globalThis.fetch}={}){
 const approval=['approved','reviewedIsolation','reviewedCredentials','reviewedTurnstile','reviewedLock','nativeTestPassed','securityReviewed'].every(k=>review[k]===true);
 return async(req,context)=>{
  let u;try{u=new URL(req.url)}catch{return deny(404,'not_found')}
  if(u.origin!==API||u.search||u.hash||!ROUTE.test(u.pathname))return deny(404,'not_found');
  if(req.headers.get('origin')!==PAGE||req.headers.get('sec-fetch-site')!=='same-site')return deny(403,'origin_denied');
  if(req.method==='OPTIONS'){
   const method=req.headers.get('access-control-request-method'),names=(req.headers.get('access-control-request-headers')||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
   if(method!=='POST'||names.some(x=>!['content-type','accept'].includes(x)))return deny(403,'preflight_denied',cors);
   return new Response(null,{status:204,headers:{...headers,...cors,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, Accept'}});
  }
  if(req.method!=='POST')return deny(405,'method_not_allowed',{...cors,Allow:'POST, OPTIONS'});
  const closed=()=>deny(503,'guest_support_unavailable',cors);
  if(!approval)return closed();
  const cfg=readReviewedConfig({approved:true,read,context,expectedSiteId:review.expectedSiteId,expectedProjectRef:review.expectedProjectRef,now:clock});
  if(!cfg){safeEvent(writeLog,'config_unavailable');return closed()}
  let sharp;
  try{if(typeof loadSharp!=='function')throw Error('unavailable');sharp=await loadSharp()}catch{safeEvent(writeLog,'image_unavailable');return closed()}
  // Check expiry again after asynchronous module initialization.
  if(clock()>=cfg.expiresAt){safeEvent(writeLog,'config_unavailable');return closed()}
  try{
   const handler=createGuestRpcRuntime({...cfg,enabled:true,approvedRuntime:true,reviewedIsolation:true,reviewedCredentials:true,reviewedLock:true,nativeTestPassed:true,securityReviewed:true,sharp,clock,fetcher});
   const res=await handler(req,context);
   if(!(res instanceof Response)){safeEvent(writeLog,'runtime_unavailable');return closed()}
   if(res.status>=500){safeEvent(writeLog,'upstream_failure');return closed()}
   return res;
  }catch{safeEvent(writeLog,'runtime_unavailable');return closed()}
 };
}
