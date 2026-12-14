/* B29 R20: opt-in transport for the verified independent-currency candidate.
 * Shares B28's owner-keyed IndexedDB pending slot. No autonomous RPC or mount.
 * R20 requires explicit host capability and saved-rate context. Display FX is
 * never used to persist a budget. Server independently validates saved FX.
 */
import {prepareIndependentSaveB29,verifyIndependentReceiptB29} from './mmhvault-budget-b29-r3-save-candidate.mjs?v=b29-r22';
import {createBudgetPendingJournalB28} from './mmhvault-budget-b28-r39-pending-journal.mjs?v=b29-r53';
const fields=['user_id','budget_month','currency','monthly_amount','category_budgets','personal_category_budgets','budget_write_token','budget_expected_token','m004_child_budget','budget_rollup_mode','budget_originals_b29'];
export function createIndependentBudgetTransportB29({enabled=false,readScope,readContext,db,journal,hash,newId,prepareCandidate=prepareIndependentSaveB29,verifyCandidate=verifyIndependentReceiptB29,onSaved=()=>{}}={}){
 const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const stable=x=>JSON.stringify(x,(_k,v)=>obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
 const clone=x=>JSON.parse(JSON.stringify(x));
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const out=(status,extra={})=>({status,retry:false,...extra});
 let busy=false,disposed=false,prepared=null,verified=null,quote=null;
 const scope=()=>{try{const x=readScope();return !disposed&&enabled===true&&x?.ready===true&&uuid(x.owner)&&Number.isSafeInteger(x.generation)&&x.generation>=0&&/^\d{4}-(0[1-9]|1[0-2])$/.test(x.month)&&/^[A-Z]{3}$/.test(x.currency)?{ready:true,owner:x.owner,generation:x.generation,month:x.month,currency:x.currency}:null}catch{return null}};
 const same=s=>!!s&&stable(scope())===stable(s);
 const context=s=>{try{const c=readContext();return same(s)&&c?.current?.()===true&&c.projection?.owner===s.owner&&c.projection.month===s.month&&c.projection.currency===s.currency&&c.generation===s.generation&&typeof c.stamp==='string'?c:null}catch{return null}};
 const projectRow=r=>{if(!obj(r)||!fields.every(k=>Object.hasOwn(r,k)))throw Error('missing budget fields');return Object.fromEntries(fields.map(k=>[k,r[k]]))};
 const digest=async row=>{const h=await hash('MMHVAULT-B29-ROW-V2:'+stable(projectRow(row)));if(typeof h!=='string'||!/^[0-9a-f]{64}$/.test(h))throw Error('digest unavailable');return h};
 async function rpc(s,name,args){
  if(!same(s)||!['b29_read_budget','b29_commit_once','b29_read_receipt','b29_read_saved_fx'].includes(name))throw Error('closed');
  const session=await db.auth.getSession();
  if(session?.error||session?.data?.session?.user?.id!==s.owner||!same(s))throw Error('session changed');
  const response=await db.rpc(name,args);
  if(response?.error||!same(s))throw Error('RPC unavailable or context changed');
  return response?.data;
 }
 async function read(){
  if(busy)return out('busy');const s=scope(),c=context(s);verified=null;prepared=null;quote=null;if(!c)return out('closed');
  busy=true;
  try{
   const pending=await journal.read(s.owner);
   if(!same(s))return out('context-changed');
   if(pending)return out('pending',{month:pending.month,currency:pending.currency,version:pending.version});
   const r=await rpc(s,'b29_read_budget',{p_month:s.month+'-01'});
   if(context(s)?.stamp!==c.stamp)return out('context-changed');
   let row=null;
   if(c.budget===null){if(r?.status!=='not-set'||r.owner!==s.owner||r.month!==s.month||c.absenceVerified!==true)return out('conflict')}
   else{
    if(r?.status!=='ready')return out('conflict');
    row=projectRow(r.row);
    if(row.user_id!==s.owner||row.budget_month!==s.month+'-01'||row.currency!==s.currency||row.budget_expected_token!==null||!uuid(row.budget_write_token))return out('conflict');
    for(const k of fields.filter(k=>k!=='budget_originals_b29'))if(stable(row[k])!==stable(c.budget[k]))return out('conflict');
   }
   verified={scope:s,stamp:c.stamp,row:clone(row)};return out('ready',{row:clone(row)});
  }catch{return out('unavailable')}finally{busy=false}
 }
 async function readSavedRates(edits,accountingCurrency){
  quote=null;const s=scope(),c=context(s),v=verified;
  if(busy||!c||!v||!same(v.scope)||v.stamp!==c.stamp||accountingCurrency!==s.currency||!Array.isArray(edits)||!edits.length||edits.length>2000)throw Error('quote context unavailable');
  const need=new Set(['USD']);
  for(const e of edits){if(!e||typeof e.id!=='string'||!Number.isSafeInteger(e.amountMinor)||e.amountMinor<0||!/^[A-Z]{3}$/.test(e.currency))throw Error('invalid edit');if(e.amountMinor>0&&e.currency!==s.currency){need.add(e.currency);need.add(s.currency)}}
  const codes=[...need].sort(),draft=stable(edits);busy=true;
  try{
   const r=await rpc(s,'b29_read_saved_fx',{p_month:s.month+'-01',p_currency:s.currency,p_codes:codes});
   if(context(s)?.stamp!==v.stamp||r?.status!=='ready'||r.owner!==s.owner||r.month!==s.month||r.currency!==s.currency||!obj(r.rates)||!obj(r.evidence)||Object.keys(r.rates).length!==codes.length||Object.keys(r.evidence).length!==codes.length||r.rates.USD!==1||r.evidence.USD?.source!=='identity')throw Error('unverified quote');
   for(const code of codes){const n=r.rates[code],e=r.evidence[code];if(typeof n!=='number'||!Number.isFinite(n)||n<=0||n>1e12||!obj(e)||!['identity','saved-manual','saved-legacy'].includes(e.source)||code!=='USD'&&e.source==='identity')throw Error('invalid saved rate')}
   quote={scope:s,stamp:v.stamp,draft,rates:clone(r.rates)};return clone(quote.rates);
  }finally{busy=false}
 }
 function prepare({edits,codes,savedRates}={}){
  if(busy)return out('busy');prepared=null;const s=scope(),c=context(s),v=verified;
  if(!c||!v||!same(v.scope)||c.stamp!==v.stamp||!obj(savedRates)||!quote||!same(quote.scope)||quote.stamp!==v.stamp||quote.draft!==stable(edits)||stable(quote.rates)!==stable(savedRates))return out('closed');
  quote=null;
  try{
   const row=v.row,absent={owner:s.owner,month:s.month,currency:s.currency,categoryRevision:c.projection.revision,rowAbsent:true};
   const expected=row?{owner:s.owner,month:s.month,currency:s.currency,categoryRevision:c.projection.revision,token:row.budget_write_token,revision:row.m004_child_budget?.revision??0}:absent;
   const candidate=prepareCandidate({enabled:true,projection:c.projection,budget:clone(row),absence:absent,current:()=>same(s)&&context(s)?.stamp===v.stamp,expected,operationId:newId(),nextToken:newId(),seedToken:newId(),edits,codes,rates:savedRates});
   if(candidate?.status!=='candidate-prepared')return out(candidate?.status||'unavailable');
   prepared={candidate:clone(candidate),scope:s,stamp:v.stamp};return out('confirmation-required');
  }catch{return out('unavailable')}
 }
 async function checkReceipt(s,marker,candidate){
  if(marker.version!==2||marker.owner!==s.owner||marker.month!==s.month||marker.currency!==s.currency)return out('pending-other-scope');
  const r=await rpc(s,'b29_read_receipt',{operation:marker.operationId});
  const rec=r?.receipt,row=r?.row;
  if(r?.currentMatches!==true||rec?.status!=='committed'||rec.owner!==s.owner||rec.month!==s.month||rec.currency!==s.currency||rec.operationId!==marker.operationId||rec.nextToken!==marker.nextToken||rec.categoryRevision!==marker.categoryRevision||rec.kind!=='independent-'+marker.kind||!uuid(rec.receiptId)||!obj(row)||await digest(row)!==marker.rowHash||!same(s))return out('outcome-unknown');
  if(marker.kind==='edit'&&(!uuid(rec.snapshotId)||rec.snapshotCaptured!==true)||marker.kind==='create'&&rec.snapshotId!==null)return out('outcome-unknown');
  if(candidate&&verifyCandidate({candidate,receipt:rec,row,current:()=>same(s)})?.status!=='candidate-match')return out('outcome-unknown');
  if(!await journal.removeIfMatch(s.owner,marker.operationId)||!same(s))return out('outcome-unknown');
  verified=null;try{await onSaved({owner:s.owner,month:s.month,receiptId:rec.receiptId})}catch{return out('saved-refresh-required',{receiptId:rec.receiptId})}
  return out('saved',{receiptId:rec.receiptId});
 }
 async function submit({confirm=false}={}){
  if(busy)return out('busy');const p=prepared,s=scope();if(confirm!==true||!p||!same(p.scope)||context(s)?.stamp!==p.stamp)return out('confirmation-required');
  prepared=null;busy=true;
  try{
   const req=p.candidate.request,kind=req.kind==='independent-create'?'create':'edit';
   const marker={version:2,owner:s.owner,month:s.month,currency:s.currency,operationId:req.operationId,kind,nextToken:req.patch.budget_write_token,categoryRevision:req.expected.categoryRevision,rowHash:await digest(p.candidate.expectedRow)};
   if(!same(s)||context(s)?.stamp!==p.stamp)return out('context-changed');
   if(!await journal.putIfAbsent(s.owner,marker))return out('pending-or-conflict');
   if(!same(s)||context(s)?.stamp!==p.stamp)return out('outcome-unknown');
   const response=await rpc(s,'b29_commit_once',{req});
   // These exact server refusal states occur before any write. Do not leave a false pending operation or auto-resend.
   if(['review-required','rate-unavailable'].includes(response?.status)&&same(s)){
    if(await journal.removeIfMatch(s.owner,marker.operationId)&&same(s)){quote=null;return out(response.status)}
    return out('outcome-unknown');
   }
   if(response?.status!=='committed'||response.operationId!==req.operationId)return out('outcome-unknown');
   return await checkReceipt(s,marker,p.candidate);
  }catch{return out('outcome-unknown')}finally{busy=false}
 }
 async function recover(){
  if(busy)return out('busy');const s=scope();if(!s)return out('closed');busy=true;prepared=null;
  try{const marker=await journal.read(s.owner);if(!marker)return out('nothing-pending');if(marker.version===1)return out('pending-legacy',{month:marker.month,currency:marker.currency});return await checkReceipt(s,marker,null)}catch{return out('outcome-unknown')}finally{busy=false}
 }
 return Object.freeze({read,readSavedRates,prepare,submit,recover,cancel(){if(!busy)prepared=null},dispose(){disposed=true;prepared=null;verified=null;quote=null;journal.close?.()},busy:()=>busy});
}
export function createLiveIndependentBudgetTransportB29(options={}){
 const journal=createBudgetPendingJournalB28({indexedDB:options.indexedDB,scope:options.readScope});
 const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
 return createIndependentBudgetTransportB29({...options,journal,hash,newId:()=>crypto.randomUUID()});
}
