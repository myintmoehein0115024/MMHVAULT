// Offline HTTP interface candidate, no deployment, upstream request or refresh route.
// Origin restriction is a browser policy, not authentication or redistribution protection.
const ORIGIN='https://mmhvault.com';
const PATH='/v1/crypto-reference';
export function createQuoteReadInterface({service,publicationVerified=false}={}){
 const enabled=publicationVerified===true&&typeof service?.readPublic==='function';
 return async function handle(request){
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  const reply=(body,status)=>new Response(JSON.stringify(body),{status,headers});
  const url=new URL(request.url);
  const origin=request.headers.get('Origin');
  if(url.pathname!==PATH||url.search||request.method!=='GET')return reply({status:'not-found'},404);
  if(origin!==null&&origin!==ORIGIN)return reply({status:'not-found'},404);
  if(origin===ORIGIN)headers['Access-Control-Allow-Origin']=ORIGIN;
  if(!enabled)return reply({status:'unavailable'},503);
  try{
   const snapshot=await service.readPublic();
   return snapshot?reply(snapshot,200):reply({status:'unavailable'},503);
  }catch{return reply({status:'unavailable'},503)}
 };
}
