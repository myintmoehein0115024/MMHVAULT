// Offline candidate only. Trusted server adapters are required and NOT provisioned.
// Never infer product rights from login, profile rows, user_metadata or browser headers.
const PATH='https://internal.invalid/verify-personal-market';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bearer=/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const deny=()=>({authorized:false});
const reply=(status,value)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Vary':'Authorization'}});
// Adapter contract: verifyIdentity validates token against the trusted issuer, including
// expiry/revocation as required by existing auth policy; returns {subject} or null.
// loadEntitlement reads current authoritative SERVER-owned product grants by verified
// subject, returning {subject,status:'active',personal:boolean,business:boolean} or null.
// These are proposed interface fields, not claims about existing production schema.
export function createPersonalMarketAuthorizer({verifyIdentity,loadEntitlement}={}){
 return async token=>{
  if(typeof token!=='string'||token.length>8192||!bearer.test(token)||typeof verifyIdentity!=='function'||typeof loadEntitlement!=='function')return deny();
  try{
   const identity=await verifyIdentity(token.slice(7));
   const subject=identity?.subject;
   if(typeof subject!=='string'||!uuid.test(subject))return deny();
   const grant=await loadEntitlement(subject);
   if(grant?.subject!==subject||grant.status!=='active'||grant.personal!==true||typeof grant.business!=='boolean')return deny();
   return {authorized:true,audience:'personal'};
  }catch{return deny()}
 };
}
export function createPersonalMarketAuthService(adapters){
 const authorize=createPersonalMarketAuthorizer(adapters);
 return Object.freeze({async fetch(req){
  if(req?.method!=='POST'||req.url!==PATH)return reply(404,deny());
  const result=await authorize(req.headers?.get('Authorization'));
  return reply(result.authorized===true?200:403,result);
 }});
}
