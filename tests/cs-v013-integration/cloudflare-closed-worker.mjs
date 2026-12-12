// Closed staging shell only. No env secrets, IP attestation, activation or upstream calls.
import {createSameOriginGateway} from './same-origin-gateway.mjs';
import {createCloudflareStaffTransport} from './cloudflare-staff-transport.mjs';
const files=Object.freeze({'/':'support.html','/support.html':'support.html','/staff-page.mjs':'staff-page.mjs','/staff-browser-client.mjs':'staff-browser-client.mjs'});
const routes=new Set(['login','mfa','status','logout','threads','history','send','read'].map(x=>'/staff/api/'+x));
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow, noarchive','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'"};
const error=(status,code)=>new Response(JSON.stringify({error:code}),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
export function createClosedStaffWorker(assets){
 const ready=assets&&Object.keys(assets).sort().join(',')==='staff-browser-client.mjs,staff-page.mjs,support.html'&&Object.values(assets).every(v=>typeof v==='string'&&v.length>0&&v.length<=100000);
 const pinned=ready?Object.freeze({...assets}):null;
 const sendToEdge=createCloudflareStaffTransport();
 const handleApi=createSameOriginGateway({sendToEdge});
 return Object.freeze({async fetch(req){
  if(!pinned)return error(503,'service_unavailable');
  try{
   const url=new URL(req.url);
   if(url.protocol!=='https:'||url.search||url.hash)return error(404,'not_found');
   if(routes.has(url.pathname)){
    if(req.method!=='POST')return error(405,'method_not_allowed');
    return await handleApi(req);
   }
   if(!Object.hasOwn(files,url.pathname))return error(404,'not_found');
   if(!['GET','HEAD'].includes(req.method))return error(405,'method_not_allowed');
   const name=files[url.pathname];
   return new Response(req.method==='HEAD'?null:pinned[name],{status:200,headers:{...headers,'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8'}});
  }catch{return error(503,'service_unavailable')}
 }});
}
