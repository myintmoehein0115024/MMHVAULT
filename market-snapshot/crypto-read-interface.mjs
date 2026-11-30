// Offline HTTP interface candidate, no deployment, upstream request or refresh route.
// Origin restriction is a browser policy, not authentication or redistribution protection.
const ORIGIN='https://mmhvault.com';
const PATH='/v1/crypto-reference';
const HISTORY_PATH=/^\/v1\/crypto-reference\/history\/([A-Z0-9]{2,20}USDT)\/(24H|7D|30D)$/;
export function createQuoteReadInterface({service,publicationVerified=false,historyReader,historyPublicationVerified=false,admitRead}={}){
 const guarded=typeof admitRead==='function';
 const enabled=guarded&&publicationVerified===true&&typeof service?.readPublic==='function';
 const historyEnabled=guarded&&publicationVerified===true&&historyPublicationVerified===true&&typeof historyReader?.readHistory==='function';
 return async function handle(request){
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  const reply=(body,status)=>new Response(JSON.stringify(body),{status,headers});
  const url=new URL(request.url);
  const origin=request.headers.get('Origin');
  const history=HISTORY_PATH.exec(url.pathname);
  if((url.pathname!==PATH&&!history)||url.search||request.method!=='GET'||history?.[1]==='USDTUSDT')return reply({status:'not-found'},404);
  if(origin!==null&&origin!==ORIGIN)return reply({status:'not-found'},404);
  if(origin===ORIGIN)headers['Access-Control-Allow-Origin']=ORIGIN;
  if(history){
   if(!historyEnabled)return reply({status:'unavailable'},503);
   try{
    if(await admitRead('history')!==true)return reply({status:'unavailable'},503);
    const [,symbol,range]=history;
    const view=await historyReader.readHistory({symbol,range});
    if(!view||view.symbol!==symbol||view.range!==range||view.unit!=='USDT'||!Array.isArray(view.observations)||view.observations.length>2976)return reply({status:'unavailable'},503);
    return reply(view,200);
   }catch{return reply({status:'unavailable'},503)}
  }
  if(!enabled)return reply({status:'unavailable'},503);
  try{
   if(await admitRead('latest')!==true)return reply({status:'unavailable'},503);
   const snapshot=await service.readPublic();
   return snapshot?reply(snapshot,200):reply({status:'unavailable'},503);
  }catch{return reply({status:'unavailable'},503)}
 };
}
