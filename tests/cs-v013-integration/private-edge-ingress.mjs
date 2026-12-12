// Auth-Staging HTTP envelope adapter, offline candidate. No deployment or key.
// The platform JWT gateway must be verified separately; it is not the staff identity.
// The downstream handler MUST be the signed staging handler with durable replay admission.
const endpoint='https://ldivswlhtgmznzwhzsoi.supabase.co/functions/v1/mmh-cs-v013-staff-qa';
const paths=new Set(['login','mfa','status','logout','threads','history','send','read'].map(x=>'/staff/api/'+x));
const shape='bodyHash,cookieHash,ip,mac,method,nonce,origin,path,time';
const reply=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createPrivateEdgeIngress({enabled=false,approvedRuntime=false,approvedJwtGateway=false,origin,handleSigned}={}){
 const ready=enabled===true&&approvedRuntime===true&&approvedJwtGateway===true&&typeof origin==='string'&&origin.length<=260&&/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(origin)&&typeof handleSigned==='function';
 return async function handle(req){
  if(!ready)return reply(503,'service_unavailable');
  try{
   if(req?.url!==endpoint)return reply(404,'not_found');
   if(req.method!=='POST'||req.headers.get('Origin')!==origin)return reply(403,'access_denied');
   if(req.headers.get('Content-Encoding')!==null||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('Content-Type')||'')||!req.body||req.bodyUsed)return reply(400,'invalid_request');
   const raw=req.headers.get('X-MMH-Gateway-Proof');
   if(typeof raw!=='string'||raw.length>2048)return reply(403,'access_denied');
   let proof;try{proof=JSON.parse(raw)}catch{return reply(403,'access_denied')}
   if(!proof||typeof proof!=='object'||Array.isArray(proof)||Object.keys(proof).sort().join(',')!==shape||!paths.has(proof.path)||proof.origin!==origin||proof.method!=='POST'||Object.values(proof).some(v=>typeof v!=='string'&&typeof v!=='number'))return reply(403,'access_denied');
   const headers=new Headers();
   for(const name of ['Origin','Content-Type','Content-Length','Cookie']){const v=req.headers.get(name);if(v!==null)headers.set(name,v)}
   // No forwarding-header, caller identity, Authorization or arbitrary header propagation.
   // The proof is untrusted until HMAC + replay checks succeed downstream.
   const signedRequest=new Request(origin+proof.path,{method:'POST',headers,body:req.body,duplex:'half'});
   return await handleSigned(signedRequest,Object.freeze({proof:Object.freeze(proof)}));
  }catch{return reply(503,'service_unavailable')}
 };
}
export const readEdgeProof=async context=>context?.proof;
