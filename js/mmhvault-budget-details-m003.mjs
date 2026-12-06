/* M003 prototype: separate Expense and Personal budgets. No DOM, storage or database writes. */
import {summarize} from './mmhvault-cashflow-v2-core.mjs';
import {convertBudgetDisplay} from './mmhvault-budget-link-m002.mjs';
const groups=['Expense','Personal'];
const number=v=>typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number(v):NaN;
const valid=n=>Number.isFinite(n)&&n>=0;
const share=(n,d)=>Number.isFinite(n)&&Number.isFinite(d)&&d>0&&Number.isFinite(n/d)?n/d:null;
const names=a=>Array.isArray(a)?a.filter(x=>typeof x==='string'&&x.trim()):[];
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.values(x).every(v=>valid(number(v)));
const sum=vs=>{const n=vs.reduce((a,b)=>a+b,0);return Number.isFinite(n)?n:null};
const range=m=>typeof m==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(m)&&Number(m.slice(0,4))>=1000?{start:m+'-01',end:m+'-'+new Date(Date.UTC(Number(m.slice(0,4)),Number(m.slice(5)),0)).getUTCDate()}:null;
export function budgetDetailsM003({snapshot,owner,configOwner,configuration,month,currency,budgetLoaded=false,budget=null}){
 const period=range(month);
 const current=()=>!!owner&&configOwner===owner&&snapshot?.owner===owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
 if(!period||!current()||!snapshot.currencies?.includes(currency)||!Array.isArray(snapshot.rows)||!snapshot.rows.every(x=>x?.user_id===owner))return null;
 if(!budgetLoaded)return {status:'unavailable'};
 if(budget&&(budget.user_id!==owner||budget.budget_month!==period.start||!snapshot.currencies.includes(budget.currency)||!valid(number(budget.monthly_amount))||!obj(budget.category_budgets)||!obj(budget.personal_category_budgets===undefined?{}:budget.personal_category_budgets)))return {status:'unavailable'};
 const actual=summarize({rows:snapshot.rows,scope:{...period,currency},accountRate:snapshot.accountRate,displayRate:snapshot.displayRate,groupOf:snapshot.groupOf,isLinkedInvestment:snapshot.isLinkedInvestment});
 if(!current())return null;
 const income=actual.totals.income,limits={Expense:budget?.category_budgets??{},Personal:budget?.personal_category_budgets??{}};
 const convert=v=>convertBudgetDisplay(v,budget?.currency??currency,currency,snapshot.displayRate);
 const sourceRows=snapshot.rows.filter(t=>t.type==='Expense'&&String(t.tx_date??'').slice(0,10)>=period.start&&String(t.tx_date??'').slice(0,10)<=period.end&&t.category!=='Investment'&&t.category!=='Data Adjustment'&&!snapshot.isLinkedInvestment(t));
 const breakdown=groups.map(group=>{
  const configured=names(configuration?.categories?.[group]), saved=limits[group], historical=sourceRows.filter(t=>snapshot.groupOf(t)===group).map(t=>String(t.category||'Other'));
  const keys=[...new Set([...configured,...Object.keys(saved),...historical])];
  const rows=keys.map(name=>{
   const raw=Object.prototype.hasOwnProperty.call(saved,name)?number(saved[name]):0;
   const planned=raw>0?convert(raw):null;
   const spent=actual.complete?sum(actual.included.filter(x=>x.group===group&&x.kind==='expense'&&x.category===name).map(x=>x.amount)):null;
   return {name,group,configured:configured.includes(name),planned,sourceLimit:raw,spent,remaining:planned!==null&&spent!==null?planned-spent:null,incomeShare:share(planned,income),usage:share(spent,planned)};
  });
  const limitValues=group==='Expense'?[number(budget?.monthly_amount??0)]:Object.values(saved).map(number);
  const rawTotal=sum(limitValues);
  const planned=rawTotal===null?null:rawTotal>0?convert(rawTotal):null;
  const spent=group==='Expense'?actual.totals.individual:actual.totals.personal;
  const categoryTotal=sum(Object.values(saved).map(number));
  return {group,rows,planned,spent,categoryTotal:categoryTotal===null?null:convert(categoryTotal),missingRate:rawTotal===null||rawTotal>0&&planned===null,sourceTotal:rawTotal,remaining:planned!==null&&spent!==null?planned-spent:null,incomeShare:share(planned,income)};
 });
 const missingRate=breakdown.some(g=>g.missingRate);
 const hasPlan=breakdown.some(g=>g.sourceTotal>0);
 const total=missingRate||!hasPlan?null:sum(breakdown.map(g=>g.planned??0));
 const spent=actual.totals.expense;
 return current()?{status:missingRate?'missing-rate':hasPlan?'set':'not-set',owner,month,currency,income,actualComplete:actual.complete,groups:breakdown,planned:total,spent,remaining:total!==null&&spent!==null?total-spent:null,incomeShare:share(total,income),spentShare:share(spent,income),unallocatedIncome:total!==null&&income!==null?income-total:null}:null;
}
/* The forecast comparison is a read-only reference, never an automatic forecast adjustment.
   The caller supplies the full forecast spending (personal + family + extra) explicitly. */
export function forecastBudgetM003({details,owner,month,currency,income,forecastSpending}){
 if(!details||details.owner!==owner||details.month!==month||details.currency!==currency||!valid(income)||!valid(forecastSpending))return null;
 const planned=details.status==='set'&&valid(details.planned)?details.planned:null;
 return {planned,forecastSpending,income,plannedShare:share(planned,income),forecastShare:share(forecastSpending,income),difference:planned===null?null:planned-forecastSpending,status:planned===null?'unavailable':forecastSpending>planned?'over':forecastSpending===planned?'equal':'within'};
}

/* Convert both category groups together; no storage, no implicit save.
   A failed rate or a positive limit rounded to zero rejects the entire draft. */
export function convertBudgetDraftM003({draft,to,codes,rate}){
 if(!draft||!Array.isArray(codes)||!codes.includes(draft.currency)||!codes.includes(to)||typeof rate!=='function'||!valid(number(draft.monthly))||!obj(draft.categories)||!obj(draft.personalCategories))return null;
 const convert=v=>{
  const n=number(v),converted=convertBudgetDisplay(n,draft.currency,to,rate);
  if(converted===null)return null;
  const rounded=Number(converted.toFixed(2));
  return valid(rounded)&&!(n>0&&rounded===0)?rounded:null;
 };
 const monthly=convert(draft.monthly);
 const group=limits=>{
  const pairs=Object.entries(limits).map(([name,v])=>[name,convert(v)]);
  return pairs.some(([,v])=>v===null)?null:Object.fromEntries(pairs);
 };
 const categories=group(draft.categories),personalCategories=group(draft.personalCategories);
 return monthly===null||categories===null||personalCategories===null?null:{currency:to,monthly,categories,personalCategories};
}

/* Compare persisted limits with all scenario spending, without changing the scenario. */
export function savedForecastBudgetM003({snapshot,owner,month,currency,budgetLoaded,budget,forecast}){
 const period=range(month),current=()=>!!owner&&snapshot?.owner===owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
 if(!period||!current()||!snapshot.currencies?.includes(currency)||forecast?.owner!==owner||forecast.month!==month||!valid(forecast.incomeUsd)||!valid(forecast.expenseUsd))return null;
 const rate=snapshot.displayRate,income=convertBudgetDisplay(forecast.incomeUsd,'USD',currency,rate),forecastSpending=convertBudgetDisplay(forecast.expenseUsd,'USD',currency,rate);
 if(income===null||forecastSpending===null||!current())return null;
 let status='unavailable',planned=null;
 if(budgetLoaded&&budget===null)status='not-set';
 else if(budgetLoaded&&budget?.user_id===owner&&budget.budget_month===period.start&&snapshot.currencies.includes(budget.currency)&&valid(number(budget.monthly_amount))&&obj(budget.personal_category_budgets)){
  const total=sum([number(budget.monthly_amount),...Object.values(budget.personal_category_budgets).map(number)]);
  if(total===0)status='not-set';
  else if(total!==null){planned=convertBudgetDisplay(total,budget.currency,currency,rate);status=planned===null?'missing-rate':'set';}
 }
 if(!current())return null;
 return {status,planned,forecastSpending,income,plannedShare:share(planned,income),forecastShare:share(forecastSpending,income),difference:planned===null?null:planned-forecastSpending};
}
