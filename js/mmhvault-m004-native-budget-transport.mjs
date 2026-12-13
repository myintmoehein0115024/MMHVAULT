/* Existing-client M004 budget transport. Default closed. Explicit reviewed target only.
 * One CAS update; never retries, inserts or falls back to legacy writes.
 * Same-tab reload journal with explicit review; no durable server receipt. */
import {createNativeBudgetJournal} from './mmhvault-m004-native-budget-journal.mjs';
import {readM004Column} from './mmhvault-nested-config-column-m004.mjs';
import {prepareNativeChildBudgetSave,verifyNativeChildBudgetSave} from './mmhvault-m004-native-child-budget-save.mjs';
import {prepareNativeParentBudgetRebase} from './mmhvault-m004-native-parent-budget-rebase.mjs';
import {prepareNativeCategoryBudgetRebase} from './mmhvault-m004-native-category-budget-rebase.mjs';
import {isM004NativeTarget} from './mmhvault-m004-native-target.mjs';
import {requireM004Assurance} from './mmhvault-m004-assurance.mjs?v=m004-r3-cloud';
const fields='user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,m004_child_budget,updated_at';
const stable=x=>JSON.stringify(x,(_k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
const clone=x=>JSON.parse(JSON.stringify(x));
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
const reply=(status,extra={})=>({status,retry:false,...extra});
const financial=r=>[r.user_id,r.budget_month,r.currency,r.monthly_amount,r.category_budgets,r.personal_category_budgets,r.budget_write_token,r.budget_expected_token,r.m004_child_budget];
export function createNativeBudgetTransport({enabled=false,target='staging',db,scope,origin,newToken,newOperationId,storage,onConfirmed=()=>{}}={}){
 const off=()=>Object.freeze({enabled:false,save:async()=>reply('closed'),recover:async()=>reply('closed'),acceptReviewed:async()=>reply('closed'),pending:()=>false});
 if(enabled!==true||!isM004NativeTarget(target,origin,db?.supabaseUrl)||typeof db.from!=='function'||typeof db.auth?.getUser!=='function'||typeof db.auth?.mfa?.getAuthenticatorAssuranceLevel!=='function'||typeof scope!=='function'||typeof newToken!=='function'||typeof newOperationId!=='function')return off();
 let journal;try{journal=createNativeBudgetJournal(storage)}catch{return off()}
 let busy=false;const pending=new Map(),reviews=new Map();
 const notifyConfirmed=row=>{try{onConfirmed(clone(row))}catch{/* rendering must not alter verified save outcome */}};
 function session(){const s=scope();if(!s?.ready||s.conflict||!uuid(s.owner)||s.owner!==s.configOwner||!Number.isSafeInteger(s.generation)||s.generation<0)throw Error('Unavailable session');return {owner:s.owner,generation:s.generation}}
 function same(s){try{const n=session();return n.owner===s.owner&&n.generation===s.generation}catch{return false}}
 function guard(s){if(!same(s))throw Error('Session changed')}
 async function auth(s){
  guard(s);const u=await db.auth.getUser();guard(s);
  if(u?.error||u?.data?.user?.id!==s.owner)throw Object.assign(Error('Owner mismatch'),{code:'BUDGET_SESSION_UNAVAILABLE'});
  // B21: opt-in MFA for both reviewed targets. Database session/ownership
  // checks remain authoritative; never enroll, unenroll or upgrade a session here.
  try{
   await requireM004Assurance({db,owner:s.owner,guard:()=>guard(s),allowUnenrolled:true});
   guard(s);
  }catch(error){
   guard(s);
   // Distinguish an existing MFA challenge from an unavailable/uncertain
   // assurance check. The diagnostic must never authorize a failed request.
   if(error?.message==='MFA required'){
    let a;try{a=await db.auth.mfa.getAuthenticatorAssuranceLevel()}catch{}
    guard(s);
    if(!a?.error&&a?.data?.currentLevel==='aal1'&&a.data.nextLevel==='aal2')
     throw Object.assign(Error('MFA required'),{code:'BUDGET_MFA_REQUIRED'});
   }
   throw Object.assign(Error('Assurance unavailable'),{code:'BUDGET_ASSURANCE_UNAVAILABLE'});
  }
 }
 async function readBudget(s,month){guard(s);const r=await db.from('budgets').select(fields).eq('user_id',s.owner).eq('budget_month',month+'-01').maybeSingle();guard(s);if(r?.error||!r?.data||r.data.user_id!==s.owner||r.data.budget_month!==month+'-01'||!Object.hasOwn(r.data,'m004_child_budget'))throw Object.assign(Error('Budget unavailable'),{code:'BUDGET_READ_UNAVAILABLE'});return r.data}
 async function readConfig(s){guard(s);const r=await db.from('personal_configuration').select('user_id,config,updated_at,subcategories_m004').eq('user_id',s.owner).maybeSingle();guard(s);if(r?.error||!r?.data)throw Object.assign(Error('Configuration unavailable'),{code:'BUDGET_CONFIG_UNAVAILABLE'});return readM004Column(r.data,s.owner)}
 async function save({kind,input,stamp,generation,request,current}={}){
  if(busy)return reply('busy');
  let s;try{s=session()}catch{return reply('unavailable')}
  try{if(pending.has(s.owner)||journal.read(s.owner))return reply('review-required')}catch{return reply('unavailable')}
  if(generation!==s.generation||typeof current!=='function'||!['child','parent-rebase','category-rebase'].includes(kind)||input?.owner!==s.owner||!/^\d{4}-(0[1-9]|1[0-2])$/.test(input?.month||'')||typeof stamp!=='string'||!request)return reply('unavailable');
  const live=()=>same(s)&&current()===true&&input.snapshot?.isCurrent?.()===true;
  busy=true;let dispatched=false;
  try{
   if(!live())return reply('unavailable');
   const expected=clone(input.budget),intent=clone(request),month=input.month;
   const expectedGraph=stable(input.graph),expectedNested=stable(input.nested);
   await auth(s);
   const cfg=await readConfig(s),row=await readBudget(s,month);
   if(!live()||cfg.stamp!==stamp||stable(cfg.graph)!==expectedGraph||stable(cfg.nested)!==expectedNested||stable(financial(row))!==stable(financial(expected)))return reply('conflict');
   const args={enabled:true,input:{...input,graph:cfg.graph,nested:cfg.nested,budget:row},expectedParentToken:row.budget_write_token,expectedRevision:intent.expectedRevision,nextToken:newToken(),operationId:newOperationId()};
   let prepared;
   if(kind==='child')prepared=prepareNativeChildBudgetSave({...args,ids:intent.ids,nodeId:intent.nodeId,amount:intent.amount});
   else if(kind==='parent-rebase')prepared=prepareNativeParentBudgetRebase({...args,draft:intent.draft});
   else prepared=prepareNativeCategoryBudgetRebase({...args,expectedCategoryRevision:intent.expectedCategoryRevision,confirm:intent.confirm===true,current:live});
   if(prepared.status!=='prepared')return reply(prepared.status);
   await auth(s);
   if(!live())return reply('unavailable');
   const patch=clone(prepared.patch);
   const reference=journal.reserve(s.owner,{month,previous:prepared.expectedParentToken,next:patch.budget_write_token,operationId:prepared.operationId});
   pending.set(s.owner,{prepared:clone(prepared),month,reference});reviews.delete(s.owner);dispatched=true;
   const write=await db.from('budgets').update(patch).eq('user_id',s.owner).eq('budget_month',month+'-01').eq('budget_write_token',prepared.expectedParentToken).select(fields).maybeSingle();
   guard(s);
   // A server error, missing row or transport failure is never auto-replayed.
   if(write?.error||verifyNativeChildBudgetSave({prepared,row:write?.data,current:()=>same(s)}).status!=='confirmed')return reply('outcome-unknown');
   const confirmed=await readBudget(s,month);await auth(s);
   if(verifyNativeChildBudgetSave({prepared,row:confirmed,current:()=>same(s)}).status!=='confirmed')return reply('outcome-unknown');
   journal.clear(s.owner,reference);pending.delete(s.owner);reviews.delete(s.owner);notifyConfirmed(confirmed);
   return live()?reply('confirmed',{row:clone(confirmed)}):reply('confirmed-context-changed');
  }catch(error){
   if(dispatched)return reply('outcome-unknown');
   const status=({BUDGET_MFA_REQUIRED:'mfa-required',BUDGET_ASSURANCE_UNAVAILABLE:'assurance-unavailable',BUDGET_SESSION_UNAVAILABLE:'session-unavailable',BUDGET_READ_UNAVAILABLE:'budget-read-unavailable',BUDGET_CONFIG_UNAVAILABLE:'config-read-unavailable'})[error?.code];
   return reply(status||'unavailable');
  }finally{busy=false}
 }
 async function recover(){
  if(busy)return reply('busy');let s;try{s=session()}catch{return reply('unavailable')}
  busy=true;reviews.delete(s.owner);
  try{
   const reference=journal.read(s.owner),p=pending.get(s.owner);
   if(!reference)return reply(p?'review-required':'nothing-pending');
   if(p&&!journal.equal(reference,p.reference))return reply('review-required');
   await auth(s);const row=await readBudget(s,reference.month);await auth(s);
   if(p&&verifyNativeChildBudgetSave({prepared:p.prepared,row,current:()=>same(s)}).status==='confirmed'){
    journal.clear(s.owner,reference);pending.delete(s.owner);notifyConfirmed(row);return reply('confirmed',{month:reference.month,row:clone(row)});
   }
   // After reload a version match is only evidence, not exact financial proof.
   if(!uuid(row.budget_write_token)||row.budget_expected_token!==null)return reply('review-required');
   const reviewId=newOperationId();if(!uuid(reviewId))return reply('review-required');
   reviews.set(s.owner,{session:s,reference,reviewId,financial:stable(financial(row))});
   return reply('review-required',{reviewId,month:reference.month,evidence:row.budget_write_token===reference.next?'new-version-visible':row.budget_write_token===reference.previous?'previous-version-visible':'different-version-visible',row:clone(row)});
  }catch{return reply('review-required')}finally{busy=false}
 }
 async function acceptReviewed({reviewId,acknowledge=false}={}){
  if(busy)return reply('busy');let s;try{s=session()}catch{return reply('unavailable')}
  const v=reviews.get(s.owner);
  if(acknowledge!==true||!v||v.reviewId!==reviewId||!same(v.session))return reply('review-required');
  reviews.delete(s.owner);busy=true;
  try{
   if(!journal.equal(journal.read(s.owner),v.reference))return reply('review-required');
   await auth(s);const row=await readBudget(s,v.reference.month);await auth(s);
   if(stable(financial(row))!==v.financial)return reply('review-required');
   journal.clear(s.owner,v.reference);pending.delete(s.owner);notifyConfirmed(row);
   return reply('reconciled',{month:v.reference.month,row:clone(row)});
  }catch{return reply('review-required')}finally{busy=false}
 }
 return Object.freeze({enabled:true,save,recover,acceptReviewed,pending(){try{const s=session();return pending.has(s.owner)||journal.read(s.owner)!==null}catch{return true}}});
}
