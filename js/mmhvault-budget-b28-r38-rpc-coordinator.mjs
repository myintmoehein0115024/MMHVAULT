/* B28 R38: fixed RPC transport + pending receipt coordinator. Candidate only.
 * Inject authenticated Supabase rpc and an owner-scoped atomic durable journal.
 * No automatic write retry, storage of financial values, or APP mount.
 * Journal must atomically putIfAbsent(owner, marker) and removeIfMatch(owner, operationId).
 */
export function createBudgetRpcCoordinatorB28({enabled=false,rpc,scope,journal,gate,verifyReceipt,digest}={}){
 const result=(status,extra={})=>({status,retry:false,...extra});
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const stable=x=>JSON.stringify(x,(_k,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const keys=['user_id','budget_month','currency','budget_rollup_mode','monthly_amount','category_budgets','personal_category_budgets','budget_expected_token','budget_write_token','m004_child_budget'];
 const hash=async value=>{
  const v=stable(value);
  if(typeof digest==='function')return digest(v);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
 };
 const validDigest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
 let busy=false,review=null;
 const context=()=>{try{const s=scope();return enabled===true&&s?.ready===true&&uuid(s.owner)&&Number.isSafeInteger(s.generation)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month)&&/^[A-Z]{3}$/.test(s.currency)?{owner:s.owner,generation:s.generation,month:s.month,currency:s.currency}:null}catch{return null}};
 const live=s=>{const c=context();return !!c&&stable(c)===stable(s)};
 const ready=()=>typeof rpc==='function'&&typeof journal?.read==='function'&&typeof journal?.putIfAbsent==='function'&&typeof journal?.removeIfMatch==='function'&&typeof verifyReceipt==='function';
 const validEnv=(env,s)=>{
  const q=env?.request,e=env?.expectedRow;
  return env?.status==='envelope-ready'&&env.writeEnabled===false&&env.retry===false&&q?.version===1&&q.owner===s.owner&&q.month===s.month&&(q.kind==='currency'?q.expected?.currency===s.currency&&q.currency!==s.currency:q.currency===s.currency)&&['create','edit','convert','currency'].includes(q.kind)&&uuid(q.operationId)&&uuid(q.patch?.budget_write_token)&&Number.isSafeInteger(q.expected?.categoryRevision)&&q.expected.categoryRevision>0&&obj(e)&&keys.every(k=>Object.hasOwn(e,k))&&Object.keys(e).length===keys.length&&e.user_id===s.owner&&e.budget_month===s.month+'-01'&&e.currency===q.currency&&e.budget_rollup_mode==='leaf-rollup-v1'&&e.budget_expected_token===null&&e.budget_write_token===q.patch.budget_write_token;
 };
 const call=async(name,args)=>{const out=await rpc(name,args);if(out?.error||!Object.hasOwn(out??{},'data'))throw Error('rpc unavailable');return out.data};
 async function prepareReview(env,sourceRow){
  if(busy)return result('busy');const s=context();
  if(!s||!ready()||!validEnv(env,s)||!['convert','currency'].includes(env.request.kind)||typeof gate?.review!=='function')return result('closed');
  busy=true;review=null;
  try{
   const e=clone(env),row=clone(sourceRow);
   if(await journal.read(s.owner)||!live(s))return result('pending-or-conflict');
   const response=await call('b28_prepare_review',{p_request:e.request});
   const verified=gate.review({envelope:e,sourceRow:row,response,current:()=>live(s)});
   if(verified?.status!=='review-verified'||!live(s))return result('review-unavailable');
   review={stamp:stable(s),envelope:stable(e),id:verified.reviewId};
   return result('review-verified',{reviewId:verified.reviewId,expiresAt:verified.expiresAt,requiresExplicitConfirmation:true});
  }catch{return result('review-unavailable')}finally{busy=false}
 }
 async function submit(env,{confirm=false}={}){
  if(busy)return result('busy');const s=context();
  if(!s||!ready()||!validEnv(env,s))return result('closed');
  busy=true;let dispatched=false,marked=false;
  try{
   const e=clone(env),q=e.request;
   const reviewId=['convert','currency'].includes(q.kind)&&confirm===true&&review?.stamp===stable(s)&&review.envelope===stable(e)?review.id:null;
   if(['convert','currency'].includes(q.kind)&&!uuid(reviewId))return result('confirmation-required');
   if(await journal.read(s.owner)||!live(s))return result('pending-or-conflict');
   const rowHash=await hash(e.expectedRow);
   if(!validDigest(rowHash)||!live(s))return result('closed');
   const marker={version:1,owner:s.owner,month:s.month,currency:q.currency,operationId:q.operationId,kind:q.kind,nextToken:q.patch.budget_write_token,categoryRevision:q.expected.categoryRevision,rowHash};
   if(await journal.putIfAbsent(s.owner,marker)!==true)return result('pending-or-conflict');
   marked=true;
   if(!live(s))return result('outcome-unknown');
   review=null;dispatched=true;
   const ack=await call('b28_commit_once',{p_request:q,p_review:reviewId});
   if(!live(s)||ack?.status!=='committed'||ack.operationId!==q.operationId)return result('outcome-unknown');
   const read=await call('b28_read_receipt',{p_operation:q.operationId});
   if(!live(s)||read?.currentMatches!==true||read.receipt?.receiptId!==ack.receiptId||read.receipt?.snapshotId!==ack.snapshotId)return result('outcome-unknown');
   const verified=verifyReceipt({envelope:e,receipt:read.receipt,row:read.row,current:()=>live(s)});
   if(verified?.status!=='candidate-match'||!live(s))return result('outcome-unknown');
   if(await journal.removeIfMatch(s.owner,q.operationId)!==true)return result('outcome-unknown');
   return live(s)?result('saved',{receiptId:verified.receiptId}):result('context-changed');
  }catch{return result(dispatched||marked?'outcome-unknown':'unavailable')}finally{busy=false}
 }
 async function recover(){
  if(busy)return result('busy');const s=context();
  if(!s||!ready())return result('closed');
  busy=true;
  try{
   const p=await journal.read(s.owner);
   if(!p)return result('nothing-pending');
   if(p.version===2)return result('pending-b29',{month:p.month,currency:p.currency});
   if(!live(s)||p.version!==1||p.owner!==s.owner||p.month!==s.month||(p.kind!=='currency'&&p.currency!==s.currency)||!uuid(p.operationId)||!uuid(p.nextToken)||!['create','edit','convert','currency'].includes(p.kind)||!Number.isSafeInteger(p.categoryRevision)||p.categoryRevision<1||!validDigest(p.rowHash))return result('pending-other-context');
   const read=await call('b28_read_receipt',{p_operation:p.operationId}),r=read?.receipt,row=read?.row;
   if(!live(s)||read?.currentMatches!==true||!obj(row)||!keys.every(k=>Object.hasOwn(row,k))||r?.status!=='committed'||r.owner!==p.owner||r.month!==p.month||r.currency!==p.currency||r.kind!==p.kind||r.operationId!==p.operationId||r.nextToken!==p.nextToken||r.categoryRevision!==p.categoryRevision||!uuid(r.receiptId)||row.user_id!==p.owner||row.budget_month!==p.month+'-01'||row.currency!==p.currency||row.budget_write_token!==p.nextToken||row.budget_expected_token!==null||row.budget_rollup_mode!=='leaf-rollup-v1'||(['convert','currency'].includes(p.kind)?(!uuid(r.snapshotId)||r.snapshotCaptured!==true):r.snapshotId!==null))return result('outcome-unknown');
   const actual=Object.fromEntries(keys.map(k=>[k,row[k]]));
   if(await hash(actual)!==p.rowHash||!live(s))return result('outcome-unknown');
   if(await journal.removeIfMatch(s.owner,p.operationId)!==true)return result('outcome-unknown');
   return live(s)?result('saved',{receiptId:r.receiptId}):result('context-changed');
  }catch{return result('outcome-unknown')}finally{busy=false}
 }
 return Object.freeze({prepareReview,submit,recover});
}
