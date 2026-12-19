/* Read-only reconciliation of account movements. Amounts follow balance() signs. */
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const number=v=>v==null||v===''?0:typeof v==='boolean'?NaN:Number(v);
const code=v=>String(v??'').trim().toUpperCase().replace(/^RMB$/,'CNY');
const key=v=>String(v??'').trim().toLowerCase();
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function auditMovements({rows,scope,accountRate,displayRate,groupOf,isLinkedInvestment,investmentSource,owner}){
 if(!Array.isArray(rows)||!scope||!date(scope.start)||!date(scope.end)||scope.start>scope.end)return null;
 const kinds=['investment','adjustments','loans','transfers'], groups=Object.fromEntries(kinds.map(k=>[k,{rows:new Map(),entries:[],count:0,complete:true}]));
 const transferDifferences=new Map();
 const currency=code(scope.currency),factor=currency==='USD'?1:displayRate(currency);
 const inDate=d=>date(d)&&d>=scope.start&&d<=scope.end;
 const selectedAccount=a=>!scope.accounts?.length||scope.accounts.some(x=>key(x)===key(a));
 const selectedCategory=c=>!scope.categories?.length||scope.categories.includes(c);
 const selectedCurrency=c=>!scope.originalCurrencies?.length||scope.originalCurrencies.map(code).includes(c);
 function leg(kind,account,raw,dateKey,loanKind){
  if(!selectedAccount(account))return false;
  const g=groups[kind],rate=accountRate(account),c=code(rate?.currency);
  if(c&&!selectedCurrency(c))return false;
  if(!account||!c||!finite(raw)){g.complete=false;return false}
  const id=JSON.stringify([String(account),c]),r=g.rows.get(id)||{account,currency:c,inflow:0,outflow:0};
  if(raw>=0)r.inflow+=raw;else r.outflow-=raw;
  if(!finite(r.inflow)||!finite(r.outflow))g.complete=false;
  g.rows.set(id,r);g.entries.push({date:dateKey,account,currency:c,amount:raw,...(kind==='loans'?{loanKind}: {})});return true;
 }
 for(const t of rows){
  if(!t||isLinkedInvestment(t)||!selectedCategory(t.category))continue;
  const kind=t.category==='Data Adjustment'?'adjustments':t.type==='Transfer'?'transfers':t.category==='Investment'?'investment':groupOf(t)==='Loans'?'loans':null;
  if(!kind)continue;
  const d=String(t.tx_date??'').slice(0,10);
  if(!date(d)){groups[kind].complete=false;continue}
  if(!inDate(d))continue;
  const loanKind=t.type==='Income'&&key(t.category)==='debt'?'borrowed':
   t.type==='Income'&&key(t.category)==='loan repayment'?'repaidToYou':
   t.type==='Expense'&&key(t.category)==='loan out'?'lent':
   t.type==='Expense'&&['paiddeb','paid debt'].includes(key(t.category))?'paidByYou':'unclassified';
  let used=false;
  for(const [account,raw,sign] of [[t.from_account,t.from_amount,-1],[t.to_account,t.to_amount,1]]){
   if(!account&&(raw==null||raw===''||number(raw)===0))continue;
   used=leg(kind,account,sign*number(raw),d,loanKind)||used;
  }
  if(used)groups[kind].count++;
  if(kind==='transfers'&&selectedAccount(t.from_account)&&selectedAccount(t.to_account)){
   const from=code(accountRate(t.from_account)?.currency),to=code(accountRate(t.to_account)?.currency);
   const sent=number(t.from_amount),received=number(t.to_amount);
   if(from&&from===to&&selectedCurrency(from)&&finite(sent)&&finite(received)){
    const diff=sent-received;
    const totals=transferDifferences.get(from)||{shortfall:0,surplus:0};
    if(diff>0)totals.shortfall+=diff;else if(diff<0)totals.surplus-=diff;
    transferDifferences.set(from,totals);
   }
  }
 }
 const inv=groups.investment;
 if(!owner||investmentSource?.owner!==owner||investmentSource.ready!==true||!Array.isArray(investmentSource.rows)||!investmentSource.rows.every(r=>r?.user_id===owner))inv.complete=false;
 else if(selectedCategory('Investment')){
  const all=investmentSource.rows.map(r=>[r,true]);
  if(investmentSource.customReady===true&&Array.isArray(investmentSource.custom)&&investmentSource.custom.every(r=>r?.user_id===owner))all.push(...investmentSource.custom.map(r=>[r,false]));
  else inv.complete=false;
  for(const [r,legacy] of all){
   if(!date(r.inv_date)){inv.complete=false;continue}
   if(!inDate(r.inv_date))continue;
   const account=r.source_account||(legacy?(r.asset==='Gold'?'KPay':'OKX'):null);
   const out=r.amount==null||r.amount===''?NaN:number(r.amount)+number(r.fee)+number(r.other_cost);
   if(leg('investment',account,-out,r.inv_date))inv.count++;
  }
 }
 return {currency,transferDifferences:[...transferDifferences].filter(([,v])=>v.shortfall>1e-9||v.surplus>1e-9).map(([currency,v])=>({currency,...v})),groups:kinds.map(kind=>{
  const g=groups[kind],details=[...g.rows.values()].map(r=>({...r,net:r.inflow-r.outflow}));
  let inflow=0,outflow=0,complete=g.complete&&finite(factor)&&factor>0;
  for(const r of details){
   if(kind==='transfers')continue;
   const rate=accountRate(r.account)?.perUsd;
   if(!finite(rate)||rate<=0){complete=false;continue}
   inflow+=r.inflow/rate*factor;outflow+=r.outflow/rate*factor;
  }
  complete=complete&&finite(inflow)&&finite(outflow)&&finite(inflow-outflow);
  let loanParts=null;
  if(kind==='loans'&&complete){
   loanParts={borrowed:0,repaidToYou:0,lent:0,paidByYou:0,unclassified:0};
   for(const entry of g.entries){
    const rate=accountRate(entry.account)?.perUsd;
    if(!finite(rate)||rate<=0||!Object.hasOwn(loanParts,entry.loanKind)){loanParts=null;break}
    loanParts[entry.loanKind]+=entry.amount/rate*factor;
   }
   if(loanParts&&!Object.values(loanParts).every(finite))loanParts=null;
  }
  return {kind,count:g.count,complete,details,...(kind==='loans'?{loanParts}:{}),entries:g.entries.sort((a,b)=>b.date.localeCompare(a.date)),inflow:complete&&kind!=='transfers'?inflow:null,outflow:complete&&kind!=='transfers'?outflow:null,net:complete&&kind!=='transfers'?inflow-outflow:null};
 })};
}
