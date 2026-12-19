/* Read-only reconciliation of account movements. Amounts follow balance() signs. */
const finite=n=>typeof n==='number'&&Number.isFinite(n);
const number=v=>v==null||v===''?0:typeof v==='boolean'?NaN:Number(v);
const code=v=>String(v??'').trim().toUpperCase().replace(/^RMB$/,'CNY');
const key=v=>String(v??'').trim().toLowerCase();
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
export function auditMovements({rows,scope,accountRate,displayRate,groupOf,isLinkedInvestment,investmentSource,owner}){
 if(!Array.isArray(rows)||!scope||!date(scope.start)||!date(scope.end)||scope.start>scope.end)return null;
 const kinds=['investment','adjustments','loans','transfers'], groups=Object.fromEntries(kinds.map(k=>[k,{rows:new Map(),entries:[],count:0,complete:true}]));
 const currency=code(scope.currency),factor=currency==='USD'?1:displayRate(currency);
 const inDate=d=>date(d)&&d>=scope.start&&d<=scope.end;
 const selectedAccount=a=>!scope.accounts?.length||scope.accounts.some(x=>key(x)===key(a));
 const selectedCategory=c=>!scope.categories?.length||scope.categories.includes(c);
 const selectedCurrency=c=>!scope.originalCurrencies?.length||scope.originalCurrencies.map(code).includes(c);
 function leg(kind,account,raw,dateKey){
  if(!selectedAccount(account))return false;
  const g=groups[kind],rate=accountRate(account),c=code(rate?.currency);
  if(c&&!selectedCurrency(c))return false;
  if(!account||!c||!finite(raw)){g.complete=false;return false}
  const id=JSON.stringify([String(account),c]),r=g.rows.get(id)||{account,currency:c,inflow:0,outflow:0};
  if(raw>=0)r.inflow+=raw;else r.outflow-=raw;
  if(!finite(r.inflow)||!finite(r.outflow))g.complete=false;
  g.rows.set(id,r);g.entries.push({date:dateKey,account,currency:c,amount:raw});return true;
 }
 for(const t of rows){
  if(!t||isLinkedInvestment(t)||t.category==='Investment'||!selectedCategory(t.category))continue;
  const kind=t.category==='Data Adjustment'?'adjustments':t.type==='Transfer'?'transfers':groupOf(t)==='Loans'?'loans':null;
  if(!kind)continue;
  const d=String(t.tx_date??'').slice(0,10);
  if(!date(d)){groups[kind].complete=false;continue}
  if(!inDate(d))continue;
  let used=false;
  for(const [account,raw,sign] of [[t.from_account,t.from_amount,-1],[t.to_account,t.to_amount,1]]){
   if(!account&&(raw==null||raw===''||number(raw)===0))continue;
   used=leg(kind,account,sign*number(raw),d)||used;
  }
  if(used)groups[kind].count++;
 }
 const inv=groups.investment;
 if(!owner||investmentSource?.owner!==owner||investmentSource.ready!==true||!Array.isArray(investmentSource.rows)||!investmentSource.rows.every(r=>r?.user_id===owner))inv.complete=false;
 else if(selectedCategory('Investment')){
  const all=[...investmentSource.rows];
  if(investmentSource.customReady===true&&Array.isArray(investmentSource.custom)&&investmentSource.custom.every(r=>r?.user_id===owner))all.push(...investmentSource.custom);
  else inv.complete=false;
  for(const r of all){
   if(!date(r.inv_date)){inv.complete=false;continue}
   if(!inDate(r.inv_date))continue;
   const account=r.source_account||(r.asset==='Gold'?'KPay':r.asset==='Crypto'?'OKX':null);
   const out=r.amount==null||r.amount===''?NaN:number(r.amount)+number(r.fee)+number(r.other_cost);
   if(leg('investment',account,-out,r.inv_date))inv.count++;
  }
 }
 return {currency,groups:kinds.map(kind=>{
  const g=groups[kind],details=[...g.rows.values()].map(r=>({...r,net:r.inflow-r.outflow}));
  let inflow=0,outflow=0,complete=g.complete&&finite(factor)&&factor>0;
  for(const r of details){
   const rate=accountRate(r.account)?.perUsd;
   if(!finite(rate)||rate<=0){complete=false;continue}
   inflow+=r.inflow/rate*factor;outflow+=r.outflow/rate*factor;
  }
  complete=complete&&finite(inflow)&&finite(outflow)&&finite(inflow-outflow);
  return {kind,count:g.count,complete,details,entries:g.entries.sort((a,b)=>b.date.localeCompare(a.date)),inflow:complete?inflow:null,outflow:complete?outflow:null,net:complete?inflow-outflow:null};
 })};
}
