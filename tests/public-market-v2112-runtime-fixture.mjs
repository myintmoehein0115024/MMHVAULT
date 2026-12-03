// Test-only module; never deploy; no upstream I/O.
import worker,{PublicMarketSnapshot as Base} from '../landing-assets/public-market-v2112-worker.mjs';
import {ENDPOINTS} from '../landing-assets/public-market-v2112.mjs';
export class PublicMarketSnapshot extends Base {
 constructor(ctx,env){super(ctx,env);this.storage=ctx.storage}
 async sourceFetch(url,opts){
  if(!Object.values(ENDPOINTS).includes(url)||opts.credentials!=='omit'||opts.redirect!=='error')throw Error('unexpected fixture source');
  this.storage.transactionSync(()=>this.storage.kv.put('fixture-calls',(this.storage.kv.get('fixture-calls')||0)+1));
  if(url===ENDPOINTS.fx){const date=new Date().toISOString().slice(0,10);return new Response('<Cube time="'+date+'"><Cube currency="USD" rate="1.2"/>'+['THB','CNY','SGD','JPY','MYR','GBP'].map(c=>'<Cube currency="'+c+'" rate="3.6"/>').join('')+'</Cube>',{headers:{'content-type':'text/xml'}})}
  return Response.json({symbol:'XAU',price:2000,updatedAt:new Date(Date.now()-1000).toISOString()});
 }
 async fetch(request){if(request.url==='https://internal.market.invalid/fixture-count')return Response.json(this.storage.kv.get('fixture-calls')||0);return super.fetch(request)}
}
export default worker;
