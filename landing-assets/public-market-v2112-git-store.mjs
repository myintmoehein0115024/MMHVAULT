// Inert data-only GitHub store. No token, network, branch creation or CLI on import.
// The caller must explicitly supply a repository-bound REST adapter. Never use for main.
import {randomUUID} from 'node:crypto';
import {planDailyClaim} from './public-market-v2112-daily-fx.mjs';
export const DATA_REPOSITORY='myintmoehein0115024/MMHVAULT';
export const DATA_BRANCH='personal-market-data-v2112';
export const STATE_PATH='reference-state.json';
const REF='refs/heads/'+DATA_BRANCH;
const READ_REF='/git/ref/heads/'+DATA_BRANCH,WRITE_REF='/git/refs/heads/'+DATA_BRANCH;
const MAX=16384,sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const insist=(x,msg)=>{if(!x)throw Error(msg)};
function checked(raw,now){insist(raw!==undefined,'missing state');planDailyClaim(raw,now);return raw}
export function createDailyFxGitStore({repository,call,clock=Date.now}={}){
 insist(repository===DATA_REPOSITORY&&typeof call==='function','exact data repository and explicit REST adapter required');
 async function load(){
  const ref=await call('GET',READ_REF);
  insist(ref?.ref===REF&&ref.object?.type==='commit'&&sha(ref.object.sha),'invalid or missing data ref');
  const head=ref.object.sha,commit=await call('GET','/git/commits/'+head);
  insist(commit?.sha===head&&sha(commit.tree?.sha)&&Array.isArray(commit.parents)&&commit.parents.length<=1,'invalid data commit');
  const tree=await call('GET','/git/trees/'+commit.tree.sha);
  insist(tree?.sha===commit.tree.sha&&tree.truncated===false&&Array.isArray(tree.tree)&&tree.tree.length===1,'data tree must contain exactly one file');
  const entry=tree.tree[0];
  insist(entry.path===STATE_PATH&&entry.type==='blob'&&entry.mode==='100644'&&sha(entry.sha),'unexpected data path');
  const blob=await call('GET','/git/blobs/'+entry.sha);
  insist(blob?.sha===entry.sha&&blob.encoding==='base64'&&Number.isSafeInteger(blob.size)&&blob.size>0&&blob.size<=MAX&&typeof blob.content==='string'&&blob.content.length<=MAX*2,'invalid data blob');
  const bytes=Buffer.from(blob.content,'base64');
  insist(bytes.length===blob.size,'invalid blob size');
  const raw=checked(JSON.parse(bytes.toString('utf8')),clock());
  insist(raw!==null||commit.parents.length===0,'state reset forbidden');
  return {head,raw};
 }
 async function read(){return (await load()).raw}
 async function compareAndSwap(expected,next){
  // No retries: invalid data or ambiguous write response must fail closed.
  try{
   const now=clock();
   checked(expected,now);checked(next,now);
   if(!next||same(expected,next))return false;
   const claim=planDailyClaim(expected,now);
   const reservation=claim.claim&&same(claim.state,next);
   const publish=!!expected&&expected.day===next.day&&next.day===new Date(now).toISOString().slice(0,10)&&!!next.snapshot&&(!expected.snapshot||next.snapshot.fx.date>=expected.snapshot.fx.date)&&(!expected.snapshot||next.snapshot.fetchedAt>=expected.snapshot.fetchedAt);
   if(!reservation&&!publish)return false;
   const current=await load();
   if(!same(current.raw,expected))return false;
   const text=JSON.stringify(next)+'\n';
   if(Buffer.byteLength(text,'utf8')>MAX)return false;
   const blob=await call('POST','/git/blobs',{content:text,encoding:'utf-8'});
   insist(sha(blob?.sha),'blob creation failed');
   const tree=await call('POST','/git/trees',{tree:[{path:STATE_PATH,mode:'100644',type:'blob',sha:blob.sha}]});
   insist(sha(tree?.sha),'tree creation failed');
   // Identical Git trees, parent, message and second-resolution metadata can yield
   // identical commit SHAs. An up-to-date ref PATCH may succeed for both callers.
   // Unique commit messages ensure competing reservations are distinct commits.
   const message=(reservation?'market data: reserve daily ECB request':'market data: save verified ECB reference')+' ['+randomUUID()+']';
   const commit=await call('POST','/git/commits',{message,tree:tree.sha,parents:[current.head]});
   insist(sha(commit?.sha)&&commit.tree?.sha===tree.sha&&commit.parents?.length===1&&commit.parents[0].sha===current.head,'commit ancestry mismatch');
   const update=await call('PATCH',WRITE_REF,{sha:commit.sha,force:false});
   insist(update?.ref===REF&&update.object?.sha===commit.sha,'ref update unconfirmed');
   const saved=await load();
   return saved.head===commit.sha&&same(saved.raw,next);
  }catch{return false}
 }
 return Object.freeze({read,compareAndSwap});
}
