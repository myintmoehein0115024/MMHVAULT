// Personal Market display-only adapter. Not mounted or enabled in app.html.
// No account, portfolio, rates, storage, timer or provider access.
import {validateBoard,createBoardDisplayState,isBoardWithdrawalStatus,goldWeights,BOARD_DISPLAY_ENDPOINT_V2112} from '../landing-assets/public-market-board-v2112.mjs';
const PATH=BOARD_DISPLAY_ENDPOINT_V2112,LIMIT=16384,INTERVAL=300000;
export function projectSharedMarket(raw,now){
 const board=validateBoard(raw,now);
 const crypto=Object.fromEntries(Object.entries(board?.crypto?.quotes??{}).map(([symbol,q])=>[symbol,{price:q.price,change:q.change24h,unit:'USD',time:board.crypto.at,source:board.crypto.source,stale:false}]));
 const gold=board?.gold?{price:board.gold.price,unit:'USD/troy oz',time:board.gold.at,source:board.gold.source,weights:goldWeights(board.gold.price),stale:false}:null;
 return {crypto,gold,fx:board?.fx?{unit:'currency per USD',time:board.fx.at,source:board.fx.source,quotes:{...board.fx.quotes}}:null};
}
export function createSharedMarketDisplay({fetcher,clock=Date.now,enabled=false}={}){
 if(typeof fetcher!=='function')throw TypeError('Explicit transport required');
 const state=createBoardDisplayState();
 let pending=null,last=-Infinity,stopped=false;
 const snapshot=()=>projectSharedMarket(state.snapshot(clock()),clock());
 async function load(){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
  try{
   const res=await fetcher(PATH,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',mode:'cors',referrerPolicy:'no-referrer',signal:ctl.signal});
   if(!stopped&&isBoardWithdrawalStatus(res.status)){state.withdraw();return}
   if(!res.ok||!/^application\/json\b/i.test(res.headers.get('content-type')||'')||!res.body?.getReader)return;
   const reader=res.body.getReader(),chunks=[];let bytes=0;
   try{for(;;){const v=await reader.read();if(v.done)break;bytes+=v.value.byteLength;if(bytes>LIMIT)return;chunks.push(v.value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
   const all=new Uint8Array(bytes);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.byteLength}
   const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
   if(!stopped)state.update(raw,clock());
  }catch{}finally{clearTimeout(timer)}
 }
 function refresh(){
  if(!PATH||!enabled||stopped)return Promise.resolve(snapshot());
  if(pending)return pending;
  const now=clock();if(now-last<INTERVAL)return Promise.resolve(snapshot());
  last=now;pending=load().then(snapshot).finally(()=>{pending=null});return pending;
 }
 return Object.freeze({refresh,snapshot,stop(){stopped=true;state.withdraw()}});
}
