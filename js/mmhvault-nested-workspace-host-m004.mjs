/* M004 isolated shared UI coordinator. No native APP mount, network, writes,
 * authorization, or automatic event subscription. The caller must synchronously
 * invalidate on source/identity changes and sync after native paint/filter changes. */
import {createM004WorkspaceRead} from './mmhvault-nested-workspace-read-m004.mjs';
import {createM004FinancialHost} from './mmhvault-nested-financial-host-m004.mjs';
import {createM004BudgetNativeHost} from './mmhvault-nested-budget-native-host-m004.mjs';
const empty=()=>({financial:0,budget:false});
const near=(a,b)=>a===null&&b===null||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-8,Math.max(Math.abs(a),Math.abs(b))*1e-12);
export function createM004WorkspaceHost({enabled=false,document,scope,read,readNativeSurface,readNativeBudget}={}){
 if(enabled!==true)return Object.freeze({enabled:false,refresh:empty,sync:empty,invalidate(){},dispose(){}});
 if(!document||![scope,read,readNativeSurface,readNativeBudget].every(f=>typeof f==='function'))throw Error('Explicit isolated hosts required');
 const workspace=createM004WorkspaceRead({enabled:true,scope,read});
 let disposed=false,busy=false,paint=null;
 function identity(){
  const s=scope();
  return !disposed&&s?.syntheticOnly===true&&s.isolatedWorkspace===true&&s.realSession===false&&s.ready===true&&s.pending===false&&!s.conflict&&typeof s.owner==='string'&&s.owner.startsWith('synthetic-')&&s.configOwner===s.owner&&Number.isSafeInteger(s.generation)&&s.generation>=0&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s.month||'')&&/^[A-Z]{3}$/.test(s.currency||'')?s:null;
 }
 const key=s=>JSON.stringify([s.owner,s.generation,s.month,s.currency]);
 function gate(){
  try{const s=identity();return paint&&s&&key(s)===paint.key&&workspace.isCurrent()?s:null}catch{return null}
 }
 function validProof(p,s){
  return p?.owner===s.owner&&p.generation===s.generation&&typeof p.isCurrent==='function'&&p.isCurrent()===true;
 }
 function bindProof(p){
  const ticket=paint;
  const valid=()=>paint===ticket&&!!gate()&&p.isCurrent()===true;
  ticket.guards.push(valid);return valid;
 }
 const financial=createM004FinancialHost({enabled:true,document,scope:gate,
  projection:{enabled:true,prepare:b=>gate()?workspace.prepare(b):null},
  readSurface(kind){
   const s=gate();if(!s)return null;
   const p=readNativeSurface(kind);
   if(!gate()||!validProof(p,s)||p.scope?.currency!==s.currency)return null;
   return {...p,isCurrent:bindProof(p)};
  }
 });
 const budget=createM004BudgetNativeHost({enabled:true,document,
  scope:()=>{const s=gate();return s?{...s,epoch:s.generation}:null},
  read(kind){
   const s=gate(),v=s&&workspace.readBudget(kind);if(!v)return null;
   const p=readNativeBudget(kind);
   if(!gate()||!validProof(p,s)||p.month!==s.month||p.currency!==s.currency||
    !['planned','spent','income'].every(k=>near(p[k],v.view[k])))return null;
   if(kind==='analyze'&&p.dailyDate!==v.daily?.date)return null;
   if(kind==='future'&&!near(p.forecastSpending,v.view.future?.forecastSpending))return null;
   bindProof(p);return v;
  }
 });
 function clear(){paint=null;financial.sync();budget.sync()}
 function invalidate(){workspace.invalidate();clear()}
 function sync(){
  if(disposed)return empty();
  if(busy){workspace.invalidate();paint=null;return empty()}
  busy=true;
  try{
   const s=identity();if(!s||!workspace.isCurrent()){clear();return empty()}
   paint={key:key(s),guards:[]};
   const f=financial.sync(),b=budget.sync();
   if(!gate()||!paint.guards.every(g=>g())){clear();return empty()}
   return {financial:f,budget:b};
  }catch{clear();return empty()}finally{busy=false}
 }
 function refresh(){
  if(disposed)return empty();
  if(busy){workspace.invalidate();paint=null;return empty()}
  clear();
  busy=true;let ready=false;try{ready=workspace.refresh()}finally{busy=false}
  return ready?sync():empty();
 }
 return Object.freeze({enabled:true,refresh,sync,invalidate,dispose(){disposed=true;paint=null;workspace.dispose();financial.dispose();budget.dispose()}});
}
