// Undeployed, synthetic-only hosted Edge candidate. No provider adapter or URL.
// A separately approved deployment MUST retain verify_jwt=true. Header presence
// below is not JWT verification; the platform gateway and separate proof are
// both required. No public delivery or runtime credential is enabled here.
import {createPrivateReader,createPrivateRefresher} from './personal-v2112-supabase-private-runtime.mjs';
const slug='mmh-personal-market-edge-qa-v2112';
const roles=Object.freeze({read:'mmh_board_v2112_read_login_qa',refresh:'mmh_board_v2112_refresh_login_qa'});
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const int=n=>Number.isSafeInteger(n)&&n>0;
const active=(c,n)=>int(n)&&n>=c.start&&n<c.until;
const deny=status=>new Response(null,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const safeReply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
function parseConfig(raw,projectUrl){
 if(typeof raw!=='string'||raw.length>24000)return null;
 try{
  const c=JSON.parse(raw);
  if(!exact(c,['projectRef','start','until','proofSha256','ca','readPassword','refreshPassword']))return null;
  if(!/^[a-z0-9]{20}$/.test(c.projectRef)||projectUrl!=='https://'+c.projectRef+'.supabase.co')return null;
  if(!int(c.start)||!int(c.until)||c.until<=c.start||c.until-c.start>300000||Math.floor(c.start/86400000)!==Math.floor((c.until-1)/86400000))return null;
  if(!/^[a-f0-9]{64}$/.test(c.proofSha256)||typeof c.ca!=='string'||c.ca.length>16000||!c.ca.startsWith('-----BEGIN CERTIFICATE-----')||!c.ca.trimEnd().endsWith('-----END CERTIFICATE-----'))return null;
  if(![c.readPassword,c.refreshPassword].every(p=>typeof p==='string'&&p.length>=32&&p.length<=256)||c.readPassword===c.refreshPassword)return null;
  return Object.freeze({...c,host:'db.'+c.projectRef+'.supabase.co'});
 }catch{return null}
}
async function checkProof(proof,expected){
 if(typeof proof!=='string'||!/^[a-f0-9]{64}$/.test(proof))return false;
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proof)));
 let diff=0;for(let i=0;i<digest.length;i++)diff|=digest[i]^parseInt(expected.slice(i*2,i*2+2),16);
 return diff===0;
}
// Dashboard may serialize an empty input as "{}". Accept only these exact bytes.
async function emptyEnvelope(req){
 if(req.body===null)return true;
 const declared=req.headers.get('Content-Length');
 if(declared!==null&&declared!=='2')return false;
 const encoding=req.headers.get('Content-Encoding');
 if(encoding!==null&&encoding.toLowerCase()!=='identity')return false;
 const reader=req.body.getReader();
 let timer,done=false;
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000)});
 let offset=0;
 try{
  while(true){
   const part=await Promise.race([reader.read(),deadline]);
   if(part===null)return false;
   if(part.done){done=true;return offset===2}
   const b=part.value;
   if(!(b instanceof Uint8Array)||b.length===0||offset+b.length>2)return false;
   for(const byte of b){if(byte!==(offset===0?123:125))return false;offset++}
  }
 }catch{return false}
 finally{
  clearTimeout(timer);
  if(!done){try{void reader.cancel().catch(()=>{})}catch{}}
  try{reader.releaseLock()}catch{}
 }
}
const queries=Object.freeze({
 read:new Set(['BEGIN','COMMIT','ROLLBACK','SELECT mmh_board_v2112_qa.read_board() AS value']),
 refresh:new Set(['BEGIN','COMMIT','ROLLBACK','SELECT mmh_board_v2112_qa.claim_source($1) AS value','SELECT mmh_board_v2112_qa.complete_source($1,$2,$3::jsonb) AS value'])
});
function connector(Client,kind,c,clock){
 return async()=>{
  if(!active(c,clock()))throw Error('expired');
  const user=roles[kind],password=kind==='read'?c.readPassword:c.refreshPassword;
  const db=new Client({host:c.host,port:5432,database:'postgres',user,password,ssl:{ca:c.ca,rejectUnauthorized:true,servername:c.host},connectionTimeoutMillis:3000,statement_timeout:3000,query_timeout:4000,application_name:'mmh_board_v2112_edge_qa'});
  let broken=false,closed=false;
  db.on('error',()=>{broken=true});
  const close=async()=>{if(!closed){closed=true;await db.end()}};
  try{
   await db.connect();
   const r=await db.query("SELECT current_database() AS db,current_user AS role,session_user AS login,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls,(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS tls FROM pg_roles WHERE rolname=current_user");
   const x=r.rows?.[0];
   if(r.rows?.length!==1||x?.db!=='postgres'||x.role!==user||x.login!==user||x.rolsuper!==false||x.rolcreaterole!==false||x.rolcreatedb!==false||x.rolbypassrls!==false||x.tls!==true||broken||!active(c,clock()))throw Error('identity rejected');
   return Object.freeze({async query(sql,args){
    if(closed||broken||!queries[kind].has(sql)||!Array.isArray(args)||(sql!=='ROLLBACK'&&!active(c,clock())))throw Error('query denied');
    return db.query(sql,args);
   },async release(){await close();if(broken)throw Error('connection unhealthy')}});
  }catch{try{await close()}catch{}throw Error('database unavailable')}
 };
}
/** @param {{Client?: Function, readConfig?: () => string|undefined, projectUrl?: () => string|undefined, clock?: () => number}} [deps] */
export function createEdgeDiagnostic({Client,readConfig,projectUrl,clock=Date.now}={}){
 if(typeof Client!=='function'||typeof readConfig!=='function'||typeof clock!=='function')throw Error('explicit dependencies required');
 return async req=>{
  try{
   const u=new URL(req.url);
   if(u.protocol!=='https:'||![ '/'+slug,'/functions/v1/'+slug ].includes(u.pathname)||u.search||req.method!=='POST'||req.headers.has('Origin')||req.headers.has('Cookie'))return deny(404);
   const jwt=req.headers.get('Authorization');
   if(typeof jwt!=='string'||!/^Bearer [A-Za-z0-9._-]+$/.test(jwt)||jwt.length>8192)return deny(401);
   const c=parseConfig(readConfig(),projectUrl());
   if(!c||!active(c,clock()))return deny(404);
   if(!await checkProof(req.headers.get('X-MMH-QA-Proof'),c.proofSha256))return deny(403);
   if(!active(c,clock())||!await emptyEnvelope(req)||!active(c,clock()))return deny(404);
   // Only synthetic Gold fixture; no network fetch, FX or Crypto path.
   // DB owner must configure gold cap=1, crypto cap=0 for this test window.
   // The committed row-locked reservation, not per-isolate RAM, bounds source load.
   const policy={freeQuotaVerified:true,refreshEnabled:true,readEnabled:true,goldDisplayApproved:true};
   let fixture=null;
   const refresher=createPrivateRefresher({connect:connector(Client,'refresh',c,clock),clock,policy,load:async kind=>{
    if(kind!=='gold'||!active(c,clock()))throw Error('fixture denied');
    fixture={source:'Gold API',at:clock()-500,price:1234.5};
    return fixture;
   }});
   const r=await refresher.refresh('gold');
   if(!r.reserved)return deny(409);
   if(!r.written||!fixture||!active(c,clock()))return deny(503);
   const reader=createPrivateReader({connect:connector(Client,'read',c,clock),clock,policy});
   const board=await reader.read();
   if(!active(c,clock())||board.fx!==null||board.crypto!==null||board.gold?.source!==fixture.source||board.gold?.at!==fixture.at||board.gold?.price!==fixture.price)return deny(503);
   return safeReply(200,{ok:true,syntheticOnly:true,commitConfirmed:true,readMatched:true,tls:true});
  }catch{return deny(503)}
 };
}
