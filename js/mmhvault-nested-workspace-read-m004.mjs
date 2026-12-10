/* M004 synthetic shared workspace read model. No network, writes, native mount,
 * authorization or new accounting. Host must invalidate on every source/session
 * change; child budgets require a confirmed, current persisted-row fixture. */
import {readM004Column} from './mmhvault-nested-config-column-m004.mjs';
import {exactTransactionId} from './mmhvault-nested-atomic-save-m004.mjs';
import {createM004FinancialProjection} from './mmhvault-nested-financial-projection-m004.mjs';
import {summarize} from './mmhvault-cashflow-v2-core.mjs';
import {createChildBudgetWire} from './mmhvault-nested-child-budget-wire-m004.mjs';
import {projectNestedDailySource} from './mmhvault-nested-daily-source-m004.mjs';
import {nestedDailyBudget} from './mmhvault-nested-budget-compat-m004.mjs';
const clone=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const month=/^\d{4}-(0[1-9]|1[0-2])$/;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
export function createM004WorkspaceRead({enabled=false,scope,read}={}){
 const off=()=>null;
 if(enabled!==true)return Object.freeze({enabled:false,refresh:()=>false,isCurrent:()=>false,prepare:off,readSurface:off,readBudget:off,invalidate(){},dispose(){}});
 if(typeof scope!=='function'||typeof read!=='function')throw Error('Explicit isolated snapshot source required');
 let disposed=false,serial=0,active=null;
 function identity(){
  const s=scope();
  if(disposed||s?.syntheticOnly!==true||s.isolatedWorkspace!==true||s.realSession!==false||s.ready!==true||s.pending!==false||s.conflict||typeof s.owner!=='string'||!s.owner.startsWith('synthetic-')||s.configOwner!==s.owner||!Number.isSafeInteger(s.generation)||s.generation<0||!month.test(s.month||'')||!/^[A-Z]{3}$/.test(s.currency||''))return null;
  return {owner:s.owner,generation:s.generation,month:s.month,currency:s.currency};
 }
 function invalidate(){serial++;active?.projection.dispose();active=null}
 function refresh(){
  invalidate();const ticket=serial;
  try{
   const s=identity();if(!s)return false;
   const source=read(),raw=source?.snapshot;
   if(source?.syntheticOnly!==true||source.owner!==s.owner||source.generation!==s.generation||raw?.owner!==s.owner||raw.ready!==true||typeof raw.isCurrent!=='function'||!Array.isArray(raw.rows)||!raw.currencies?.includes(s.currency))return false;
   const live=()=>serial===ticket&&same(identity(),s)&&raw.isCurrent()===true;
   if(!live())return false;
   const row=clone(source.row),column=readM004Column(row,s.owner),rows=clone(raw.rows),ids=new Set();
   for(const r of rows){
    if(r?.user_id!==s.owner)throw Error('Foreign record');
    const id=exactTransactionId(typeof r.id==='number'&&Number.isSafeInteger(r.id)&&r.id>0?String(r.id):r.id);
    if(ids.has(id))throw Error('Duplicate record');ids.add(id);
   }
   const snapshot={...raw,rows,currencies:[...raw.currencies],isCurrent:live};
   const projection=createM004FinancialProjection({enabled:true,scope:()=>live()?scope():null,read:()=>({syntheticOnly:true,owner:s.owner,generation:s.generation,row,snapshot})});
   let budget=null;
   try{
    if(source.budgetLoaded===true&&source.childBudgetRow&&source.budget){
     const input={owner:s.owner,configOwner:s.owner,snapshot,configuration:row.config,graph:column.graph,nested:column.nested,month:s.month,currency:s.currency,budgetLoaded:true,budget:clone(source.budget),forecast:source.forecast?clone(source.forecast):null};
     const wire=createChildBudgetWire({input}),decoded=wire.decode(clone(source.childBudgetRow));
     if(decoded.status==='ok'){
      const view=wire.view(decoded.plan);
      if(view.childBudgetStatus==='ready'){
       const daily=date(source.today)&&source.today.slice(0,7)===s.month?nestedDailyBudget({view,today:source.today,todayProjection:projectNestedDailySource({input,today:source.today})}):null;
       budget={status:'ready',syntheticOnly:true,owner:s.owner,epoch:s.generation,month:s.month,currency:s.currency,view,daily};
      }
     }
    }
   }catch{/* Do not suppress valid canonical financial views for missing budget metadata. */}
   if(!live()){projection.dispose();return false}
   active={s,live,snapshot,projection,budget};return true;
  }catch{return false}
 }
 function current(){
  try{return active?.live()?active:null}catch{return null}
 }
 function prepare(bounds){
  const a=current();if(!a)return null;
  try{return bounds?.currency===a.s.currency?a.projection.prepare(clone(bounds)):null}catch{return null}
 }
 function readSurface(bounds){
  const a=current();if(!a)return null;
  try{
   const b=clone(bounds);if(b.currency!==a.s.currency)return null;
   const snap=a.snapshot,canonical=summarize({rows:snap.rows,scope:b,accountRate:snap.accountRate,displayRate:snap.displayRate,groupOf:snap.groupOf,isLinkedInvestment:snap.isLinkedInvestment});
   if(!a.live()||!canonical.complete)return null;
   return {owner:a.s.owner,generation:a.s.generation,scope:b,canonical:clone(canonical),isCurrent:a.live};
  }catch{return null}
 }
 function readBudget(kind){
  const a=current();if(!a?.budget||!['budget','analyze','future'].includes(kind))return null;
  if(kind==='analyze'&&!a.budget.daily||kind==='future'&&!a.budget.view.future)return null;
  return clone(a.budget);
 }
 return Object.freeze({enabled:true,refresh,isCurrent:()=>!!current(),prepare,readSurface,readBudget,invalidate,dispose(){disposed=true;invalidate()}});
}
