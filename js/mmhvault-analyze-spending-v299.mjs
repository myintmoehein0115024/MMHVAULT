/* Analyze read-only views. No accounting, budget persistence, notifications or new requests. */
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function dailyCategoryBudget(budget,actual,today){
 if(!date(today)||budget?.period!=='month'||budget.key!==today.slice(0,7)||!Array.isArray(budget.categories)||!/^[A-Z]{3}$/.test(budget.currency))return null;
 const days=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7),0)).getUTCDate();
 const combined=budget.basis==='expense-personal',key=(group,category)=>JSON.stringify([group,category]);
 if(!budget.categories.every(c=>typeof c.category==='string'&&c.category.trim()&&finite(c.amount)&&c.amount>=0&&(!combined||['Expense','Personal'].includes(c.group)))||new Set(budget.categories.map(c=>key(combined?c.group:'Expense',c.category))).size!==budget.categories.length)return null;
 const limits=budget.categories.filter(c=>c.amount>0);
 const known=actual?.complete===true&&actual.currency===budget.currency&&Array.isArray(actual.included);
 const totals=new Map();
 let valid=known;
 if(known)for(const row of actual.included){
  if(row.kind!=='expense'||!(combined?['Expense','Personal'].includes(row.group):row.group==='Expense'))continue;
  if(!date(row.date)||row.date.slice(0,7)!==budget.key||row.date>today||!finite(row.amount)||row.amount<0){valid=false;break}
  if(row.date!==today)continue;
  const k=key(row.group,row.category),v=(totals.get(k)||0)+row.amount;if(!finite(v)){valid=false;break}totals.set(k,v);
 }
 const rows=limits.map(c=>{
  const limit=c.amount/days,spent=valid?(totals.get(key(combined?c.group:'Expense',c.category))||0):null;
  const tolerance=Math.max(1e-8,Math.max(limit,spent??0)*1e-12);
  return {category:c.category,...(combined?{group:c.group}:{}),monthly:c.amount,limit,spent,remaining:spent===null?null:limit-spent,over:spent===null?null:spent-limit>tolerance};
 });
 rows.sort((a,b)=>Number(b.over===true)-Number(a.over===true)||a.category.localeCompare(b.category));
 return {date:today,currency:budget.currency,days,complete:valid,rows};
}
export function expenseDetails(data){
 if(data?.complete!==true||!Array.isArray(data.included)||!finite(data.totals?.expense)||data.totals.expense<0)return null;
 const groups=new Map();let total=0;
 for(const row of data.included){
  if(row.kind!=='expense')continue;
  if(!date(row.date)||!finite(row.amount)||row.amount<0||typeof row.category!=='string')return null;
  const group=groups.get(row.category)||{category:row.category,amount:0,rows:[]};
  group.amount+=row.amount;total+=row.amount;
  if(!finite(group.amount)||!finite(total))return null;
  group.rows.push({date:row.date,account:String(row.account??''),amount:row.amount,currency:row.currency,nativeAmount:row.nativeAmount});
  groups.set(row.category,group);
 }
 if(Math.abs(total-data.totals.expense)>Math.max(1e-8,total*1e-12))return null;
 return [...groups.values()].map(g=>({...g,share:total>0?g.amount/total:null,rows:g.rows.sort((a,b)=>b.date.localeCompare(a.date)||b.amount-a.amount)})).sort((a,b)=>b.amount-a.amount||a.category.localeCompare(b.category));
}
