// Offline Worker read/schedule contract. Runtime must parse request URL and pass pathname/search.
// No default export, deployed binding, network endpoint or cron configuration.
import {refreshCurrencyData,readCurrencyData} from './currency-data-service.mjs';
const ORIGIN='https://mmhvault.com';
const response=(status,body,origin)=>({status,body,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(origin===ORIGIN?{'Access-Control-Allow-Origin':ORIGIN}:{})}});
export function createCurrencyWorkerContract({store,fetchMarket,permissions={},clock=Date.now,classifyFailure=()=>null}){
 const grants=Object.freeze(Object.fromEntries(['latest','quota','retention','publication'].map(k=>[k,permissions[k]===true])));
 return Object.freeze({
  async scheduled(cron){
   if(cron!=='0 */2 * * *')return {status:'ignored'};
   return refreshCurrencyData({store,fetchMarket,permissions:grants,now:clock(),classifyFailure});
  },
  async read({method,pathname,search,origin}){
   if(method!=='GET'||origin!==ORIGIN)return response(404,{status:'not-found'},origin);
   const m=typeof pathname==='string'&&/^\/v1\/currencies\/([A-Z]{3})$/.exec(pathname);
   const range=typeof search==='string'&&/^\?range=(24H|7D|30D)$/.exec(search);
   if(!m||m[1]==='MMK'||!range)return response(400,{status:'invalid-request'},origin);
   // Origin is CORS policy, not authentication; publication entitlement is independent.
   if(!grants.latest||!grants.publication)return response(503,{status:'unavailable'},origin);
   try{
    const result=await readCurrencyData({store,code:m[1],range:range[1],now:clock(),permissions:grants});
    return result?response(200,{version:1,code:m[1],...result},origin):response(503,{status:'unavailable'},origin);
   }catch{return response(503,{status:'unavailable'},origin)}
  }
 });
}
