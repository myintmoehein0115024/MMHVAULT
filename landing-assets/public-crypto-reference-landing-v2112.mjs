// Public informational reference display only. No trading, wallet, account, or APP state.
// Candidate integration on explicitly marked Landing card only; no production approval implied.
import {validatePublicReference,referenceDisplay} from './public-crypto-reference-candidate.mjs';
export const REFERENCE_INTERVAL=300000;
export const REFERENCE_CACHE='mmhvault.landing.public.reference.coinlore.v1';
const specs=Object.freeze({BTC:['90','bitcoin'],ETH:['80','ethereum'],BNB:['2710','binance-coin'],SOL:['48543','solana'],XRP:['58','ripple'],DOGE:['2','dogecoin']});
const codes=Object.keys(specs);
const endpoint='https://api.coinlore.com/api/v2/price/?ids=bitcoin,ethereum,binance-coin,solana,ripple,dogecoin&vs=usd&include=change_24h';
const sourceName='coinlore-v2';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function canonical(raw,now){
 const rows=validatePublicReference(raw,now);
 if(!Object.keys(rows).length)return null;
 const at=Object.values(rows)[0].at,data=Object.create(null);
 for(const [code,[id,slug]] of Object.entries(specs)){
  const row=rows[code];if(!row||row.at!==at)continue;
  const original=raw.data[slug];
  data[slug]={id,symbol:code,nameid:slug,prices:{USD:original.prices.USD},percent_change_24h:row.change===null?null:original.percent_change_24h};
 }
 return {meta:{synced_at:new Date(at).toISOString().replace('.000Z','Z'),vs:['USD'],not_found:[]},data};
}
function snapshotTime(raw,now){return Object.values(validatePublicReference(raw,now))[0]?.at??null;}
export async function readReferenceBatch(fetcher){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{
  const res=await fetcher(endpoint,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:controller.signal});
  if(!res||res.status!==200||res.redirected!==false||!/^application\/json(?:\s*;[^\r\n]*)?$/i.test(res.headers.get('content-type')||''))return null;
  const reader=res.body?.getReader();if(!reader)return null;
  const chunks=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>65536)return null;chunks.push(value);}}
  finally{try{await reader.cancel()}catch(_){}reader.releaseLock();}
  const data=new Uint8Array(total);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.byteLength;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
 }catch(_){return null;}finally{clearTimeout(timer);}
}
export function createReferenceSession({clock,storage,load,paint}){
 let hydrated=false,busy=false,attemptAt=null,packet=null,disposed=false;
 function restore(now){
  try{const value=JSON.parse(storage?.getItem(REFERENCE_CACHE)||'null');
   if(!object(value)||!Number.isFinite(value.attemptAt)||value.attemptAt<0||value.attemptAt>now)return;
   attemptAt=value.attemptAt;packet=canonical(value.packet,now);
  }catch(_){}
 }
 function save(){try{storage?.setItem(REFERENCE_CACHE,JSON.stringify({attemptAt,packet}));}catch(_){}}
 function render(){if(!disposed)paint(validatePublicReference(packet,clock()),busy);}
 async function refresh(eligible){
  if(disposed)return;
  const now=clock();if(!Number.isFinite(now))return;
  if(!hydrated){hydrated=true;restore(now);}
  render();if(!eligible||busy||(attemptAt!==null&&now>=attemptAt&&now-attemptAt<REFERENCE_INTERVAL))return;
  attemptAt=now;busy=true;save();render();
  try{
   const raw=await load();if(disposed)return;
   const at=clock(),fresh=canonical(raw,at),oldTime=snapshotTime(packet,at),freshTime=snapshotTime(fresh,at);
   if(freshTime!==null&&(oldTime===null||freshTime>=oldTime))packet=fresh;
   else if(oldTime===null)packet=null;
  }catch(_){}finally{busy=false;if(!disposed){save();render();}}
 }
 return {refresh,render,dispose(){disposed=true;}};
}
const loadingLabels=Object.freeze({en:'Loading public reference…',zh:'正在获取公开参考报价…',my:'ရည်ညွှန်းဈေး ရယူနေပါသည်…'});
export function bindReferenceCard(root,summary,language,clock){
 if(!root||root.getAttribute('data-lm-reference-source')!==sourceName||!summary)return null;
 const status=root.querySelector('[data-lm-reference-status]'),source=root.querySelector('.lm-foot a');
 if(!status||!source)return null;
 const cells=codes.map(code=>{
  const price=root.querySelector('[data-lm-quote="'+code+'"]');
  return {price,change:root.querySelector('[data-lm-crypto-change="'+code+'"]'),unit:price?.closest('tr')?.querySelector('.lm-identity small')};
 });
 if(cells.some(x=>!x.price||!x.change||!x.unit))return null;
 source.setAttribute('href','https://www.coinlore.com/cryptocurrency-data-api');
 return function paint(rows,busy=false){
  const lang=language()||'en',key=lang.toLowerCase().split('-')[0],model=referenceDisplay(rows,lang,clock());
  const count=model.entries.filter(x=>x.source!==null).length;
  const label=Object.hasOwn(loadingLabels,key)?loadingLabels[key]:loadingLabels.en;
  for(let i=0;i<cells.length;i++){const cell=cells[i],e=model.entries[i];cell.unit.textContent=e.symbol+' / USD';cell.price.textContent=e.price;cell.change.textContent=e.change;cell.change.dataset.lmChangeState=e.state;}
  status.textContent=(busy&&!count?label:model.status)+' · '+model.period;
  source.textContent=model.source||'CoinLore';
  summary.textContent=model.timeLabel+': '+(model.snapshot===null?'—':new Date(model.snapshot).toLocaleString(lang));
  summary.dataset.lmTimeState=model.snapshot===null?'missing':'valid';
 };
}
function mount(){
 const root=document.getElementById('landing-market-crypto'),summary=document.querySelector('[data-lm-source-time="crypto"]');
 const paint=bindReferenceCard(root,summary,()=>document.documentElement.lang||'en',Date.now);if(!paint)return;
 let storage=null;try{storage=sessionStorage;}catch(_){}
 const session=createReferenceSession({clock:Date.now,storage,load:()=>readReferenceBatch((...args)=>fetch(...args)),paint});
 let visible=false;const update=()=>{void session.refresh(visible&&!document.hidden);};
 new MutationObserver(()=>session.render()).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 if('IntersectionObserver' in window)new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);update();}).observe(root);
 else{visible=true;update();}
 document.addEventListener('visibilitychange',update);
 setInterval(update,60000);session.render();
}
if(typeof document!=='undefined')mount();
