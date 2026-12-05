/* M002 Budget display and income allocation. Read-only; no DOM, network or database writes. */
import {summarize} from './mmhvault-cashflow-v2-core.mjs';
const validCode=(code,codes)=>typeof code==='string'&&codes.has(code);
const amount=v=>typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number(v):NaN;
const nonnegative=v=>Number.isFinite(v)&&v>=0;
const positive=v=>Number.isFinite(v)&&v>0;
const share=(n,d)=>Number.isFinite(n)&&positive(d)&&Number.isFinite(n/d)?n/d:null;
const monthRange=month=>{
 if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<1000)return null;
 const [y,m]=month.split('-').map(Number);
 return {start:month+'-01',end:month+'-'+new Date(Date.UTC(y,m,0)).getUTCDate()};
};
export function budgetDisplayCurrency({owner,verifiedOwner,codes,preference,defaultCurrency}){
 if(!owner||owner!==verifiedOwner)return null;
 const registry=new Set(codes||[]);
 return validCode(preference,registry)?preference:validCode(defaultCurrency,registry)?defaultCurrency:registry.has('USD')?'USD':null;
}
export function convertBudgetDisplay(value,from,to,rate){
 const n=amount(value);
 if(!nonnegative(n)||!from||!to)return null;
 if(from===to||n===0)return n;
 const a=from==='USD'?1:rate(from),b=to==='USD'?1:rate(to);
 const result=positive(a)&&positive(b)?n/a*b:NaN;
 return nonnegative(result)?result:null;
}
export function budgetIncomeAllocation({snapshot,owner,month,currency,budgetLoaded=false,budget=null}){
 const range=monthRange(month);
 const current=()=>!!owner&&snapshot?.owner===owner&&snapshot.ready===true&&typeof snapshot.isCurrent==='function'&&snapshot.isCurrent()===true;
 if(!range||!current()||!Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===owner)||!snapshot.currencies?.includes(currency))return null;
 const actual=summarize({rows:snapshot.rows,scope:{...range,currency},accountRate:snapshot.accountRate,displayRate:snapshot.displayRate,groupOf:snapshot.groupOf,isLinkedInvestment:snapshot.isLinkedInvestment});
 if(!current())return null;
 const income=actual.complete?actual.totals.income:null,spent=actual.complete?actual.totals.individual:null,otherExpense=actual.complete?actual.totals.personal:null;
 const result={owner,month,currency,income,spent,otherExpense,actualComplete:actual.complete,budgetState:'unavailable',sourceCurrency:null,budget:null,budgetRemaining:null,unallocatedIncome:null,budgetShare:null,spentShare:share(spent,income),unallocatedShare:null,categories:[]};
 if(!budgetLoaded)return result;
 if(budget===null){result.budgetState='not-set';return result;}
 if(budget.user_id!==owner||budget.budget_month!==range.start||!snapshot.currencies.includes(budget.currency))return result;
 const total=amount(budget.monthly_amount),categories=budget.category_budgets;
 if(!nonnegative(total)||!categories||typeof categories!=='object'||Array.isArray(categories)||!Object.values(categories).every(v=>nonnegative(amount(v))))return result;
 result.sourceCurrency=budget.currency;
 const planned=convertBudgetDisplay(total,budget.currency,currency,snapshot.displayRate);
 if(!current())return null;
 if(planned===null){result.budgetState='missing-rate';return result;}
 result.budgetState=total>0?'set':'not-set';
 if(total>0){
  result.budget=planned;
  result.budgetRemaining=spent===null?null:planned-spent;
  result.unallocatedIncome=income===null?null:income-planned;
  result.budgetShare=share(planned,income);
  result.unallocatedShare=share(result.unallocatedIncome,income);
 }
 const used=new Map();
 for(const row of actual.included||[])if(row.group==='Expense'&&row.kind==='expense')used.set(row.category,(used.get(row.category)||0)+row.amount);
 result.categories=Object.entries(categories).filter(([,v])=>amount(v)>0).map(([name,v])=>{
  const planned=convertBudgetDisplay(v,budget.currency,currency,snapshot.displayRate);
  return {name,sourceAmount:amount(v),planned,spent:actual.complete?used.get(name)||0:null,budgetShare:share(amount(v),total),incomeShare:share(planned,income)};
 });
 return current()?result:null;
}

/* Compare a saved monthly budget with the existing forecast; never apply or add it automatically. */
export function futureBudgetComparison({snapshot,owner,month,currency,budgetLoaded=false,budget=null,forecast}){
 const range=monthRange(month);
 const current=()=>!!owner&&snapshot?.owner===owner&&snapshot.ready===true&&typeof snapshot.isCurrent==='function'&&snapshot.isCurrent()===true;
 if(!range||!current()||!snapshot.currencies?.includes(currency)||forecast?.owner!==owner||forecast.month!==month)return null;
 const income=convertBudgetDisplay(forecast.incomeUsd,'USD',currency,snapshot.displayRate);
 const personal=convertBudgetDisplay(forecast.personalUsd,'USD',currency,snapshot.displayRate);
 const result={month,currency,income,personal,personalShare:share(personal,income),budgetState:'unavailable',budget:null,budgetShare:null,difference:null};
 if(!current())return null;
 if(!budgetLoaded)return result;
 if(budget===null){result.budgetState='not-set';return result;}
 if(budget.user_id!==owner||budget.budget_month!==range.start||!snapshot.currencies.includes(budget.currency))return result;
 const total=amount(budget.monthly_amount);
 if(!nonnegative(total))return result;
 if(total===0){result.budgetState='not-set';return result;}
 const planned=convertBudgetDisplay(total,budget.currency,currency,snapshot.displayRate);
 if(!current())return null;
 if(planned===null){result.budgetState='missing-rate';return result;}
 result.budgetState='set';result.budget=planned;result.budgetShare=share(planned,income);
 result.difference=personal===null||!Number.isFinite(planned-personal)?null:planned-personal;
 return result;
}
/* Currency changes are all-or-nothing, preserving the input draft on unavailable FX. */
export function convertBudgetDraft({draft,to,codes,rate}){
 if(!draft||!Array.isArray(codes)||!codes.includes(draft.currency)||!codes.includes(to)||typeof rate!=='function')return null;
 const categories=draft.categories;
 if(!categories||typeof categories!=='object'||Array.isArray(categories))return null;
 const values=[draft.monthly,...Object.values(categories)].map(v=>convertBudgetDisplay(v,draft.currency,to,rate));
 if(values.some(v=>v===null))return null;
 return {currency:to,monthly:values[0],categories:Object.fromEntries(Object.keys(categories).map((name,i)=>[name,values[i+1]]))};
}
