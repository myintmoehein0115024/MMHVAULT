// Undeployed, dependency-injected private runtime candidate. No credentials,
// network, timers, provider URLs, public HTTP routes or automatic execution.
// connect() must return a dedicated least-privilege SQL client with query/release;
// driver integration, real role credentials and connection identity remain untested.
import {validateBoard} from '../landing-assets/public-market-board-v2112.mjs';
const allowed=Object.freeze(['crypto','gold']);
const empty=()=>({version:1,fx:null,crypto:null,gold:null});
async function transaction(connect,sql,args){
 const c=await connect();
 let committed=false;
 try{
  await c.query('BEGIN',[]);
  const r=await c.query(sql,args);
  if(!Array.isArray(r?.rows)||r.rows.length!==1||!Object.hasOwn(r.rows[0],'value'))throw Error('unexpected SQL reply');
  const value=r.rows[0].value;
  // Driver must report COMMIT, not ROLLBACK (aborted transaction).
  const result=await c.query('COMMIT',[]);
  if(result?.command!=='COMMIT')throw Error('commit not acknowledged');
  committed=true;
  return value;
 }catch(e){
  if(!committed)try{await c.query('ROLLBACK',[])}catch{}
  throw e;
 }finally{
  // Never fetch after a release error/uncertain commit. No retry.
  await c.release();
 }
}
function parseTicket(v){
 if(v===null)return null;
 if(typeof v==='string'&&/^[1-9][0-9]{0,15}$/.test(v))v=Number(v);
 if(!Number.isSafeInteger(v)||v<=0)throw Error('invalid reservation');
 return v;
}
export function createPrivateRefresher({connect,load,policy={},clock=Date.now}={}){
 if(typeof connect!=='function'||typeof load!=='function')throw TypeError('explicit refresh client and loader required');
 const active=policy.freeQuotaVerified===true&&policy.refreshEnabled===true;
 const approved=Object.freeze({crypto:policy.cryptoDisplayApproved===true,gold:policy.goldDisplayApproved===true});
 return Object.freeze({async refresh(kind){
  if(!allowed.includes(kind)||!active||!approved[kind])return {reserved:false,written:false};
  // Each claim is committed before external I/O. DB provides time. HTTP callers
  // cannot invoke this function; no fallback or refund on ambiguous COMMIT.
  const ticket=parseTicket(await transaction(connect,'SELECT mmh_board_v2112_qa.claim_source($1) AS value',[kind]));
  if(ticket===null)return {reserved:false,written:false};
  let quote=null;
  try{
   const raw=await load(kind);
   const candidate={...empty(),[kind]:raw};
   quote=validateBoard(candidate,clock())?.[kind]??null;
  }catch{}
  const result=await transaction(connect,'SELECT mmh_board_v2112_qa.complete_source($1,$2,$3::jsonb) AS value',[kind,ticket,quote===null?null:JSON.stringify(quote)]);
  if(typeof result!=='boolean')throw Error('invalid completion reply');
  return {reserved:true,written:result};
 }});
}
export function createPrivateReader({connect,policy={},clock=Date.now}={}){
 if(typeof connect!=='function')throw TypeError('explicit reader client required');
 const enabled=policy.freeQuotaVerified===true&&policy.readEnabled===true;
 const approved=Object.freeze({crypto:policy.cryptoDisplayApproved===true,gold:policy.goldDisplayApproved===true});
 return Object.freeze({async read(){
  if(!enabled)throw Error('delivery disabled');
  const raw=await transaction(connect,'SELECT mmh_board_v2112_qa.read_board() AS value',[]);
  const safe=validateBoard(raw,clock());
  if(!safe||raw.fx!==null)throw Error('invalid board');
  return {...empty(),crypto:approved.crypto?safe.crypto:null,gold:approved.gold?safe.gold:null};
 }});
}
