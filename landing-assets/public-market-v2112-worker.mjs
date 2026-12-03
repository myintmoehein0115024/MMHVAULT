// Unbound deployment candidate. No deployment, cron, or resource configuration.
import {durableStorageAdapter,createDurablePublicMarket,servePublicSnapshot} from './public-market-v2112-cache.mjs';
import {ENDPOINTS} from './public-market-v2112.mjs';
const PRIVATE='https://internal.market.invalid',PUBLIC='/v1/public-market-reference',NAME='public-market-gold-only-v1';
// Operator-attested gates, NOT automatic billing or legal verification.
const approved=env=>env.MARKET_FREE_PLAN_CONFIRMED==='1'&&env.MARKET_GOLD_DISPLAY_APPROVED==='1';
const goldCron='*/10 * * * *';
const no=(status=404)=>new Response(null,{status,headers:{'Cache-Control':'no-store'}});
export class PublicMarketSnapshot {
 constructor(ctx,env){this.env=env;this.market=createDurablePublicMarket({store:durableStorageAdapter(ctx.storage,{goldOnly:true}),fetcher:(url,opts)=>this.sourceFetch(url,opts),goldOnly:true})}
 sourceFetch(url,opts){if(!approved(this.env)||this.env.MARKET_REFRESH_ENABLED!=='1'||url!==ENDPOINTS.gold)throw Error('source disabled');return fetch(url,opts)}
 async fetch(request){
  const u=new URL(request.url);if(u.origin!==PRIVATE||u.search)return no();
  if(!approved(this.env))return no(503);
  try{if(request.method==='GET'&&u.pathname==='/read')return Response.json(await this.market.read());
   if(request.method==='POST'&&u.pathname==='/refresh'&&this.env.MARKET_REFRESH_ENABLED==='1')return Response.json(await this.market.refresh());return no();
  }catch{return no(503)}
 }
}
function singleton(env){return env.PUBLIC_MARKET.get(env.PUBLIC_MARKET.idFromName(NAME))}
export default {
 async fetch(request,env){
  if(new URL(request.url).pathname!==PUBLIC)return no();
  if(!approved(env)||env.MARKET_PUBLIC_ENABLED!=='1')return no(503);
  return servePublicSnapshot(request,async()=>{const r=await singleton(env).fetch(PRIVATE+'/read');if(!r.ok)throw Error('snapshot unavailable');const snapshot=await r.json();if(snapshot?.fx!==null)throw Error('non-gold snapshot rejected');return snapshot});
 },
 async scheduled(event,env){
  if(!approved(env)||env.MARKET_REFRESH_ENABLED!=='1'||event.cron!==goldCron)return;
  const r=await singleton(env).fetch(PRIVATE+'/refresh',{method:'POST'});if(!r.ok)throw Error('refresh failed');
 }
};
