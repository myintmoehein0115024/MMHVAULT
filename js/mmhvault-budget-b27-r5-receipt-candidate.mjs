/* B27 R5: isolated first-month and receipt protocol candidate. No actual cloud dispatch or durable storage. */
import {budgetB27Candidate} from './mmhvault-budget-b27-atomic-save-candidate.mjs?v=b28-r77';
import {projectLeafBudgetB24} from './mmhvault-budget-b24-leaf-rollup-candidate.mjs';
function createBudgetR5Candidate({atomic,project}={}){
 const reply=(status,extra={})=>({status,writeEnabled:false,retry:false,...extra});
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const stable=x=>JSON.stringify(x,(_k,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const validScope=p=>uuid(p?.owner)&&/^\d{4}-(0[1-9]|1[0-2])$/.test(p?.month)&&/^[A-Z]{3}$/.test(p?.currency)&&Number.isSafeInteger(p?.revision)&&p.revision>0;
 function prepareFirst({enabled=false,projection,absence,current,edits,operationId,nextToken,seedToken}={}){
  if(!enabled)return reply('closed');
  try{
   if(!validScope(projection)||current?.()!==true||typeof project!=='function'||typeof atomic?.prepare!=='function'||!uuid(operationId)||!uuid(nextToken)||!uuid(seedToken)||new Set([operationId,nextToken,seedToken]).size!==3||!Array.isArray(edits)||edits.length===0)return reply('unavailable');
   const expected={owner:projection.owner,month:projection.month,currency:projection.currency,categoryRevision:projection.revision,rowAbsent:true};
   if(stable(absence)!==stable(expected)||projection.status!=='not-set')return reply('conflict');
   // Synthetic zero row is for arithmetic only, never inserted or sent as an intermediate write.
   const zero={user_id:projection.owner,budget_month:projection.month+'-01',currency:projection.currency,monthly_amount:0,category_budgets:{},personal_category_budgets:{},budget_write_token:seedToken,budget_expected_token:null,budget_rollup_mode:'leaf-rollup-v1',m004_child_budget:null};
   if(project({projection,budget:zero,edits:[]})?.status!=='preview-ready')return reply('review-required');
   const plan=atomic.prepare({enabled:true,projection,budget:zero,current,expected:{owner:projection.owner,month:projection.month,currency:projection.currency,token:seedToken,categoryRevision:projection.revision,revision:0},kind:'edit',edits,operationId,nextToken});
   if(plan.status!=='candidate-prepared'||plan.patch?.m004_child_budget?.revision!==1||plan.patch?.m004_child_budget?.parentToken!==nextToken||plan.combinedMonthlyMinor<=0||current()!==true)return reply('unavailable');
   return reply('candidate-prepared',{kind:'create',owner:projection.owner,month:projection.month,currency:projection.currency,operationId,expected,patch:{...clone(plan.patch),budget_expected_token:null},combinedMonthlyMinor:plan.combinedMonthlyMinor,legacySnapshot:null,requiresServerValidation:true});
  }catch{return reply('unavailable')}
 }
 function envelope({prepared,kind,projection,sourceRow,current,reviewConfirmation}={}){
  try{
   if(current?.()!==true||!validScope(projection)||prepared?.status!=='candidate-prepared'||prepared.writeEnabled!==false||prepared.requiresServerValidation!==true||!['create','convert','edit'].includes(kind)||!uuid(prepared.operationId)||prepared.owner!==projection.owner||prepared.month!==projection.month||prepared.currency!==projection.currency||prepared.expected?.categoryRevision!==projection.revision)return reply('unavailable');
   if(kind==='create'&&(sourceRow!==null||prepared.kind!=='create'||prepared.expected.rowAbsent!==true||prepared.patch.budget_expected_token!==null))return reply('conflict');
   if(kind!=='create'&&(!obj(sourceRow)||sourceRow.user_id!==prepared.owner||sourceRow.budget_month!==prepared.month+'-01'||sourceRow.currency!==prepared.currency||sourceRow.budget_write_token!==prepared.expected.token||sourceRow.budget_expected_token!==null||prepared.patch.budget_expected_token!==prepared.expected.token))return reply('conflict');
   if(kind==='convert'&&(!obj(prepared.legacySnapshot)||reviewConfirmation?.confirm!==true||stable(prepared.legacySnapshot)!==stable({monthly_amount:sourceRow.monthly_amount,category_budgets:sourceRow.category_budgets,personal_category_budgets:sourceRow.personal_category_budgets,m004_child_budget:sourceRow.m004_child_budget})))return reply('review-required');
   if(kind!=='convert'&&prepared.legacySnapshot!==null)return reply('unavailable');
   const request={version:1,kind,owner:prepared.owner,month:prepared.month,currency:prepared.currency,operationId:prepared.operationId,expected:clone(prepared.expected),patch:clone(prepared.patch)};
   if(kind==='convert')request.reviewConfirmation=clone(reviewConfirmation);
   // Old financial values are not sent as authoritative backup. The future
   // server captures its own locked row and binds it to the operation receipt.
   return reply('envelope-ready',{request,expectedRow:{user_id:request.owner,budget_month:request.month+'-01',currency:request.currency,...clone(request.patch),budget_expected_token:null},requiresAtomicServer:true});
  }catch{return reply('unavailable')}
 }
 function verifyReceipt({envelope:env,receipt,row,current}={}){
  try{
   const req=env?.request;
   if(current?.()!==true||env?.status!=='envelope-ready'||!obj(receipt)||receipt.status!=='committed'||receipt.operationId!==req.operationId||receipt.owner!==req.owner||receipt.month!==req.month||receipt.currency!==req.currency||receipt.kind!==req.kind||receipt.nextToken!==req.patch.budget_write_token||receipt.categoryRevision!==req.expected.categoryRevision||!uuid(receipt.receiptId)||!obj(row))return reply('outcome-unknown');
   if(['convert','currency'].includes(req.kind)&&(!uuid(receipt.snapshotId)||receipt.snapshotCaptured!==true))return reply('outcome-unknown');
   if(!['convert','currency'].includes(req.kind)&&receipt.snapshotId!==null)return reply('outcome-unknown');
   for(const [key,value] of Object.entries(env.expectedRow))if(stable(row[key])!==stable(value))return reply('outcome-unknown');
   return current()===true?reply('candidate-match',{receiptId:receipt.receiptId,snapshotId:receipt.snapshotId}):reply('outcome-unknown');
  }catch{return reply('outcome-unknown')}
 }
 // This orchestration is deliberately simulation-only. No production adapter,
 // fetch, RPC, Supabase client or storage import is present.
 function createSimulation({adapter,scope}={}){
  let busy=false,pending=null;
  const live=s=>{try{const a=scope();return a?.ready===true&&a.owner===s.owner&&a.generation===s.generation}catch{return false}};
  async function submit(env){
   if(busy)return reply('busy');
   if(pending)return reply('review-required');
   let s;try{s=scope();if(!s?.ready||!uuid(s.owner)||!Number.isSafeInteger(s.generation)||s.owner!==env?.request?.owner||env.status!=='envelope-ready'||adapter?.simulationOnly!==true||!live(s))return reply('closed')}catch{return reply('closed')}
   busy=true;
   try{
    pending={env:clone(env),owner:s.owner,generation:s.generation};
    const result=await adapter.commitOnce(clone(env.request));
    if(!live(s))return reply('outcome-unknown');
    const read=await adapter.readReceipt({owner:s.owner,operationId:env.request.operationId});
    const check=verifyReceipt({envelope:env,receipt:read?.receipt,row:read?.row,current:()=>live(s)});
    if(result?.status!=='committed'||check.status!=='candidate-match')return reply('outcome-unknown');
    pending=null;return check;
   }catch{return reply('outcome-unknown')}finally{busy=false}
  }
  async function recover(){
   if(busy)return reply('busy');
   if(!pending)return reply('nothing-pending');
   const p=pending;let s;try{s=scope();if(!s?.ready||s.owner!==p.owner||!live(s))return reply('unavailable')}catch{return reply('unavailable')}
   busy=true;try{
    const read=await adapter.readReceipt({owner:s.owner,operationId:p.env.request.operationId});
    const check=verifyReceipt({envelope:p.env,receipt:read?.receipt,row:read?.row,current:()=>live(s)});
    if(check.status==='candidate-match')pending=null;
    return check;
   }catch{return reply('outcome-unknown')}finally{busy=false}
  }
  return Object.freeze({submit,recover,pending:()=>!!pending,writeEnabled:false});
 }
 return Object.freeze({prepareFirst,envelope,verifyReceipt,createSimulation});
}
export const budgetR5Candidate=createBudgetR5Candidate({atomic:budgetB27Candidate,project:projectLeafBudgetB24});
