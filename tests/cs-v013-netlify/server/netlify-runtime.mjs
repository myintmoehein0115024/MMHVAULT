// Isolated runtime configuration adapter; not imported by the deployed entry.
// readSecret must be an independently approved server-only secret reader.
// No configured secret, environment access, login activation or network at construction.
import {createNetlifyIngress} from './netlify-ingress.mjs';
import {createNetlifyStaffGateway} from './netlify-gateway.mjs';
const project='ldivswlhtgmznzwhzsoi';
const origin='https://mmhvault-customer-service.netlify.app';
const shape=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
const windowOk=x=>shape(x,'deployId,start,until')&&typeof x.deployId==='string'&&/^[a-f0-9]{24}$/.test(x.deployId)&&Number.isSafeInteger(x.start)&&Number.isSafeInteger(x.until)&&x.start>=0&&x.until>x.start&&x.until-x.start<=300000;
const unavailable=()=>new Response('{"error":"service_unavailable"}',{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive'}});
export function createNetlifyRuntime({enabled=false,approvedRuntime=false,reviewedPlatformIp=false,approvedScope,readSecret,fetcher,clock=Date.now}={}){
 const ready=enabled===true&&approvedRuntime===true&&reviewedPlatformIp===true&&windowOk(approvedScope)&&[readSecret,fetcher,clock].every(f=>typeof f==='function');
 const scope=ready?Object.freeze({...approvedScope}):null;
 const active=()=>{if(!scope)return false;const now=clock();return Number.isSafeInteger(now)&&now>=scope.start&&now<scope.until};
 const attest=createNetlifyIngress({enabled:ready,reviewedPlatformIp:ready,approvedDeployId:scope?.deployId});
 return async function handle(request,context){
  let key;
  try{
   if(!active())return unavailable();
   if((await attest(request,context))?.trusted!==true||!active())return unavailable();
   const raw=readSecret();
   if(typeof raw!=='string'||raw.length>5000||!active())return unavailable();
   const c=JSON.parse(raw);
   if(!shape(c,'deployId,gatewayKey,origin,projectRef,publicJwt,start,until')||c.projectRef!==project||c.origin!==origin||c.deployId!==scope.deployId||c.start!==scope.start||c.until!==scope.until||typeof c.gatewayKey!=='string'||!/^[a-f0-9]{64}$/.test(c.gatewayKey)||typeof c.publicJwt!=='string'||c.publicJwt.length>4096)return unavailable();
   key=Buffer.from(c.gatewayKey,'hex');
   const gateway=createNetlifyStaffGateway({enabled:true,approvedRuntime:true,reviewedPlatformIp:true,approvedDeployId:scope.deployId,key,clock,readPublicJwt:()=>{if(!active())throw Error('closed');return c.publicJwt},fetcher:async(url,init)=>{if(!active())throw Error('closed');return fetcher(url,init)}});
   if(!active())return unavailable();
   const result=await gateway(request,context);
   if(!active()||!(result instanceof Response))return unavailable();
   const headers=new Headers(result.headers);headers.set('X-Robots-Tag','noindex, nofollow, noarchive');
   return new Response(result.body,{status:result.status,headers});
  }catch{return unavailable()}
  finally{key?.fill(0)}
 };
}
