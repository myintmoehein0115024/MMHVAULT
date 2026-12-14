/* B28 R53: host integration controller; no autonomous mount or network calls.
 * R52 backend active, but APP candidate stays disabled unless host explicitly enables.
 * Host must supply verified complete budget row/absence and native context.
 */
import {createBudgetDraftBridgeB28} from './mmhvault-budget-b28-r15-draft-bridge.mjs?v=b28-r80';
import {createBudgetRpcCoordinatorB28} from './mmhvault-budget-b28-r38-rpc-coordinator.mjs?v=b28-r80';
import {createBudgetPendingJournalB28} from './mmhvault-budget-b28-r39-pending-journal.mjs?v=b29-r53';
import {nestedBudgetProjection} from './mmhvault-nested-budget-projection-m004.mjs';
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs?v=b28-r11';
import {budgetB27Candidate} from './mmhvault-budget-b27-atomic-save-candidate.mjs?v=b28-r80';
import {budgetR5Candidate} from './mmhvault-budget-b27-r5-receipt-candidate.mjs?v=b28-r80';
import {prepareBudgetCurrencyR73} from './mmhvault-budget-b28-r73-currency-conversion.mjs?v=b28-r80';
import {createServerReplyGateB28} from './mmhvault-budget-b28-r14-server-reply-gate.mjs?v=b28-r80';

function createAppController(deps,{enabled=false,readContext,readScope,db,indexedDB,newId,onSaved=()=>{}}={}){
 const reply=(status,extra={})=>({status,retry:false,...extra});
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const stable=x=>JSON.stringify(x,(_k,v)=>object(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const fields=['user_id','budget_month','currency','monthly_amount','category_budgets','personal_category_budgets','budget_write_token','budget_expected_token','m004_child_budget','budget_rollup_mode'];
 let disposed=false,busy=false,seed=null,prepared=null,dirty=false;
 const scope=()=>{try{const s=readScope();if(disposed||enabled!==true||s?.ready!==true||!uuid(s.owner)||!Number.isSafeInteger(s.generation)||s.generation<0||!/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month)||!/^[A-Z]{3}$/.test(s.currency))return null;return {ready:true,owner:s.owner,generation:s.generation,month:s.month,currency:s.currency}}catch{return null}};
 const same=s=>!!s&&stable(scope())===stable(s);
 const newUuid=()=>{const id=newId();if(!uuid(id))throw Error('invalid operation id');return id};
 function read(){
  try{
   const s=scope(),ctx=readContext(),i=ctx?.input;
   if(!s||ctx?.current?.()!==true||ctx.generation!==s.generation||i?.isCurrent?.()!==true||i.owner!==s.owner||i.configOwner!==s.owner||i.month!==s.month||i.currency!==s.currency||i.budgetLoaded!==true||i.nativeEntries!==true||!Object.hasOwn(i,'budget'))return null;
   const row=i.budget;
   if(row===null){if(ctx.absenceVerified!==true)return null}
   else if(!object(row)||!fields.every(k=>Object.hasOwn(row,k))||row.user_id!==s.owner||row.budget_month!==s.month+'-01'||row.currency!==s.currency||row.budget_expected_token!==null||!uuid(row.budget_write_token)||!['legacy','leaf-rollup-v1'].includes(row.budget_rollup_mode))return null;
   const p=deps.projection(i);
   if(!p||p.owner!==s.owner||p.month!==s.month||p.currency!==s.currency||!Number.isSafeInteger(p.revision)||p.revision<1||p.revision!==i.nested?.revision||!['set','not-set'].includes(p.status)||!same(s)||ctx.current()!==true)return null;
   const stamp=stable([s,ctx.stamp,p.revision,row,p]);
   const live=()=>{try{return same(s)&&ctx.current()===true&&i.isCurrent()===true}catch{return false}};
   if(!live())return null;
   if(row===null){if(p.status!=='not-set')return null;if(seed?.stamp!==stamp)seed={stamp,token:newUuid()};}
   return {projection:p,budget:row,generation:s.generation,current:live,stamp,...(row===null?{seedToken:seed.token,absence:{owner:s.owner,month:s.month,currency:s.currency,categoryRevision:p.revision,rowAbsent:true}}:{})};
  }catch{return null}
 }
 const journal=deps.journal({indexedDB,scope});
 const bridge=deps.bridge({read,project:deps.project,atomic:deps.atomic,receipt:deps.receipt});
 // Only this existing authenticated client; verify current session before each RPC.
 const rpc=async(name,args)=>{
  const s=scope();if(!s||!['b28_prepare_review','b28_commit_once','b28_read_receipt'].includes(name)||typeof db?.auth?.getSession!=='function'||typeof db?.rpc!=='function')throw Error('RPC unavailable');
  const {data,error}=await db.auth.getSession();
  if(error||data?.session?.user?.id!==s.owner||!same(s))throw Error('session changed');
  return db.rpc(name,args);
 };
 const coordinator=deps.coordinator({enabled,rpc,scope,journal,gate:deps.gate({verifyReceipt:deps.receipt.verifyReceipt}),verifyReceipt:deps.receipt.verifyReceipt});
 const still=p=>!!p&&read()?.stamp===p.stamp&&same(p.scope);
 async function pending(){
  const s=scope();if(!s)return reply('closed');
  try{const marker=await journal.read(s.owner);if(!same(s))return reply('context-changed');
   return marker?reply('pending',{month:marker.month,currency:marker.currency,kind:marker.kind}):reply('ready');
  }catch{return reply('storage-unavailable')}
 }
 function calculate(input){
  if(busy||disposed)return reply('unavailable',{writeEnabled:false});
  prepared=null;dirty=Array.isArray(input?.edits)&&input.edits.length>0;return bridge.calculate(input);
 }
 function prepare(){
  if(busy||disposed)return reply('busy');
  prepared=null;
  try{
   const c=read(),s=scope();if(!c||!s)return reply('closed');
   const ids={operationId:newUuid(),nextToken:newUuid()};
   const p=bridge.prepare(ids);
   if(p.status==='confirmation-required'&&object(p.binding)&&Array.isArray(p.binding.issues)){
    prepared={phase:'local-review',stamp:c.stamp,scope:s,ids,binding:clone(p.binding)};
    return reply('local-review',{binding:clone(p.binding)});
   }
   if(p.status!=='prepared'||p.kind==='convert'||!p.envelope)return reply(p.status??'unavailable');
   prepared={phase:'ready',stamp:c.stamp,scope:s,envelope:clone(p.envelope)};
   return reply('ready',{kind:p.kind});
  }catch{return reply('unavailable')}
 }
 function prepareCurrency({target,codes,sourceRate,targetRate}={}){
  if(busy||disposed||dirty)return reply('unsaved-changes');
  prepared=null;
  try{
   const c=read(),s=scope();if(!c||!s||!c.budget)return reply('closed');
   const args={projection:c.projection,budget:c.budget,target,codes,sourceRate,targetRate,current:()=>c.current()===true&&read()?.stamp===c.stamp,operationId:newUuid(),nextToken:newUuid()};
   const p=prepareBudgetCurrencyR73(args);
   if(p.status!=='confirmation-required')return reply(p.status,{reason:p.reason});
   prepared={phase:'currency-local',stamp:c.stamp,scope:s,args,binding:clone(p.binding)};
   return reply('currency-local',{binding:clone(p.binding)});
  }catch{return reply('unavailable')}
 }
 async function reviewCurrency({binding,confirm=false}={}){
  if(busy||disposed)return reply('busy');
  const p=prepared;if(p?.phase!=='currency-local'||confirm!==true||stable(binding)!==stable(p.binding)||!still(p)||dirty)return reply('confirmation-required');
  busy=true;
  try{
   const n=prepareBudgetCurrencyR73({...p.args,confirmation:{confirm:true,binding:clone(p.binding)}});
   if(n.status!=='candidate-prepared'||!still(p)){prepared=null;return reply('unavailable')}
   const {currency,...patch}=n.patch,b=p.binding;
   const request={version:1,kind:'currency',owner:p.scope.owner,month:p.scope.month,currency,operationId:b.operationId,expected:clone(b.expected),fx:{sourceRate:b.sourceRate,targetRate:b.targetRate},reviewConfirmation:{confirm:true},patch};
   const env={status:'envelope-ready',writeEnabled:false,retry:false,requiresAtomicServer:true,request,expectedRow:{user_id:request.owner,budget_month:request.month+'-01',currency,...clone(patch),budget_expected_token:null}};
   const r=await coordinator.prepareReview(env,p.args.budget);
   if(r.status!=='review-verified'||!still(p)){prepared=null;return reply(r.status)}
   prepared={...p,phase:'server-review',envelope:env,reviewId:r.reviewId,expiresAt:r.expiresAt};
   return reply('server-review',{binding:clone(b),expiresAt:r.expiresAt});
  }catch{prepared=null;return reply('unavailable')}finally{busy=false}
 }
 async function reviewConversion({binding,decisions,confirm=false}={}){
  if(busy||disposed)return reply('busy');
  const p=prepared;if(p?.phase!=='local-review'||confirm!==true||stable(binding)!==stable(p.binding)||!Array.isArray(decisions)||!still(p))return reply('confirmation-required');
  busy=true;
  try{
   const next=bridge.prepare({...p.ids,reviewConfirmation:{binding:clone(p.binding),decisions:clone(decisions),confirm:true}});
   if(next.status!=='prepared'||next.kind!=='convert'||!still(p))return reply(next.status??'unavailable');
   const c=read(),env=clone(next.envelope);
   const r=await coordinator.prepareReview(env,c.budget);
   if(r.status!=='review-verified'||!still(p)){prepared=null;return reply(r.status)}
   prepared={...p,phase:'server-review',envelope:env,reviewId:r.reviewId,expiresAt:r.expiresAt};
   return reply('server-review',{binding:clone(p.binding),expiresAt:r.expiresAt});
  }catch{prepared=null;return reply('unavailable')}finally{busy=false}
 }
 async function submit({confirm=false}={}){
  if(busy||disposed)return reply('busy');
  const p=prepared;if(!p||!['ready','server-review'].includes(p.phase)||!still(p)||confirm!==true)return reply('confirmation-required');
  if(p.phase==='server-review'&&!(Date.parse(p.expiresAt)>Date.now())){prepared=null;return reply('review-expired')}
  busy=true;prepared=null;
  try{const r=await coordinator.submit(p.envelope,{confirm:p.phase==='server-review'});
   if(r.status==='saved'&&same(p.scope)){try{await onSaved({owner:p.scope.owner,month:p.scope.month,receiptId:r.receiptId})}catch{return reply('saved-refresh-required',{receiptId:r.receiptId})}}
   return r;
  }catch{return reply('outcome-unknown')}finally{busy=false}
 }
 async function recover(){
  if(busy||disposed)return reply('busy');
  const s=scope();if(!s)return reply('closed');
  busy=true;prepared=null;
  try{const r=await coordinator.recover();if(r.status==='saved'&&same(s)){try{await onSaved({owner:s.owner,month:s.month,receiptId:r.receiptId})}catch{return reply('saved-refresh-required',{receiptId:r.receiptId})}}return r}
  catch{return reply('outcome-unknown')}finally{busy=false}
 }
 return Object.freeze({readPreview:bridge.readPreview,calculate,prepare,prepareCurrency,reviewCurrency,reviewConversion,submit,recover,pending,cancel(){if(!busy)prepared=null},dispose(){disposed=true;prepared=null;seed=null;bridge.dispose();journal.close?.()},busy:()=>busy});
}
export function createBudgetAppControllerB28(options={}){
 return createAppController({projection:nestedBudgetProjection,project:projectLeafBudgetB24,atomic:budgetB27Candidate,receipt:budgetR5Candidate,bridge:createBudgetDraftBridgeB28,journal:createBudgetPendingJournalB28,coordinator:createBudgetRpcCoordinatorB28,gate:createServerReplyGateB28},options);
}
