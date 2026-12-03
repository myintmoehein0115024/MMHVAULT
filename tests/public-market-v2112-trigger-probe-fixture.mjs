// LOCAL QA ONLY; not deployable.
import worker,{PublicMarketSnapshot as Base} from './public-market-v2112-trigger-probe.mjs';
export class PublicMarketSnapshot extends Base{
 async fetch(req){
  if(req.method==='GET'&&req.url==='https://internal.market.invalid/fixture-trigger-receipt'){
   try{return Response.json(JSON.parse(this.storage.sql.exec('SELECT payload FROM isolated_trigger_probe_receipt WHERE id=1').one().payload))}
   catch{return Response.json(null)}
  }
  return super.fetch(req);
 }
}
export default worker;
