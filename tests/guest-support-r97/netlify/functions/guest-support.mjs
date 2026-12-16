// R98 closed deployment entry. Deliberately no credential loader or live runtime import.
// Replace only after separate release approval and image dependency lock/native audit.
// R44 hard-closed user endpoint. No request body, cookies, env, contact or DB access.
// Exact public page origin only, so a browser can distinguish closed service from a network error.
const PAGE='https://mmhvault.com',API='https://support.mmhvault.com';
const ROUTE=/^\/api\/guest-support\/(start|resume|history|send|photo|revoke)$/;
const base={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Content-Security-Policy':"default-src 'none'; sandbox",'Vary':'Origin, Access-Control-Request-Method, Access-Control-Request-Headers'};
const cors={'Access-Control-Allow-Origin':PAGE,'Access-Control-Allow-Credentials':'true','Cross-Origin-Resource-Policy':'same-site'};
const deny=(status,error,extra={})=>new Response(JSON.stringify({ok:false,error}),{status,headers:{...base,'Cross-Origin-Resource-Policy':'same-origin',...extra}});
export const config={path:['/api/guest-support','/api/guest-support/*']};
export default async function handler(req){
 let u;try{u=new URL(req.url)}catch{return deny(404,'not_found')}
 if(u.origin!==API||u.search||u.hash||!ROUTE.test(u.pathname))return deny(404,'not_found');
 if(req.headers.get('origin')!==PAGE||req.headers.get('sec-fetch-site')!=='same-site')return deny(403,'origin_denied');
 if(req.method==='OPTIONS'){
 const method=req.headers.get('access-control-request-method'),names=(req.headers.get('access-control-request-headers')||'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
 if(method!=='POST'||names.some(x=>!['content-type','accept'].includes(x)))return deny(403,'preflight_denied',cors);
 return new Response(null,{status:204,headers:{...base,...cors,'Access-Control-Allow-Methods':'POST','Access-Control-Allow-Headers':'Content-Type, Accept'}});
 }
 if(req.method!=='POST')return deny(405,'method_not_allowed',{...cors,Allow:'POST, OPTIONS'});
 return deny(503,'guest_support_unavailable',cors);
}
