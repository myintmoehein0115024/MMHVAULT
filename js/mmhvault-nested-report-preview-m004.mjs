/* M004 isolated report preview. No live export, persistence, browser download or APP import. */
import {nestedFinancialRollup,filterNestedReport} from './mmhvault-nested-reporting-m004.mjs';
import {csv,xlsx} from './mmhvault-cashflow-v2-report.mjs';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const rootKey=r=>JSON.stringify([r?.type,r?.transaction,r?.category]);
const copy=x=>JSON.parse(JSON.stringify(x));
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
export function createNestedReportPreview({enabled=false,scope,read}={}){
 if(!enabled)return Object.freeze({enabled:false,prepare:()=>null,encode:()=>null,dispose(){}});
 if(typeof scope!=='function'||typeof read!=='function')throw Error('Isolated report source required');
 let disposed=false;
 function current(){
  if(disposed)return null;
  const s=scope();
  return s?.syntheticOnly===true&&s.isolatedWorkspace===true&&s.realSession===false&&typeof s.owner==='string'&&s.owner.startsWith('synthetic-')&&s.configOwner===s.owner&&Number.isSafeInteger(s.epoch)&&s.epoch>=0?s:null;
 }
 const identity=s=>s&&JSON.stringify([s.owner,s.epoch]);
 function prepare(filter={}){
  try{
   const s=current();if(!s)return null;
   const bound=identity(s),input=read();
   if(!input||input.owner!==s.owner||input.syntheticOnly!==true||input.epoch!==s.epoch||!date(input.scope?.start)||!date(input.scope?.end)||input.scope.start>input.scope.end)return null;
   const live=()=>identity(current())===bound&&input.snapshot?.isCurrent?.()===true;
   if(!live())return null;
   const r=nestedFinancialRollup({owner:s.owner,snapshot:input.snapshot,graph:input.graph,nested:input.nested,scope:input.scope});
   if(!live()||r?.status!=='complete')return null;
   const f=copy(filter);
   if(!f||Array.isArray(f)||Object.keys(f).some(k=>!['group','category','root','ids'].includes(k)))return null;
   if(f.group!==undefined&&!['Income','Expense','Personal'].includes(f.group))return null;
   if(f.category!==undefined&&(typeof f.category!=='string'||!f.category))return null;
   if(f.ids!==undefined&&(!f.root||!Array.isArray(f.ids)||f.ids.length<1||f.ids.length>64||f.ids.some(x=>typeof x!=='string'||!x)))return null;
   if(f.root){
    if(!['type','transaction','category'].every(k=>typeof f.root[k]==='string'&&f.root[k]))return null;
    const nodes=r.nodes.filter(n=>rootKey(n.root)===rootKey(f.root));
    if(!nodes.length||f.ids&&!nodes.some(n=>same(n.ids,f.ids)))return null;
   }
   const selected=filterNestedReport(r,f);
   const currency=r.currency,sections=[];
   function section(key,name,keys,headers,rows){sections.push({key,name,keys,headers,rows})}
   section('reportScope','Synthetic report scope',['metric','value'],['Metric','Value'],[
    ['Mode','Simulation only'],['From',r.scope.start],['To',r.scope.end],['Currency',currency],['Group',f.group??'All'],['Category',f.category??'All'],
    ['Path filter',f.root?'Verified linked records only':'All included records'],
    ['Stable root',f.root?rootKey(f.root):'All'],['Stable path',f.ids?JSON.stringify(f.ids):'All']]);
   section('reportSummary','Filtered totals',['metric','value','unit'],['Metric','Value','Unit'],[['Income',selected.income,currency],['Expense',selected.expense,currency],['Net',selected.income-selected.expense,currency]]);
   section('records','Historical category paths',['date','type','category','account','original','originalAmount','amount','unit','status'],['Date','Type','Historical category path','Account','Original currency','Original amount','Amount','Currency','Path status'],selected.rows.map(x=>[x.date,x.kind,x.label,x.account,x.currency,x.nativeAmount,x.amount,currency,x.status]));
   if(!live())return null;
   return {type:'custom',scope:copy(r.scope),locale:'en',exportable:true,warning:null,sections};
  }catch{return null}
 }
 function encode(format,filter={}){
  if(!['csv','xlsx'].includes(format))return null;
  const before=identity(current()),model=prepare(filter);if(!before||!model||identity(current())!==before)return null;
  try{const bytes=format==='csv'?csv(model):xlsx(model);return identity(current())===before?bytes:null}catch{return null}
 }
 return Object.freeze({enabled:true,prepare,encode,dispose(){disposed=true}});
}
