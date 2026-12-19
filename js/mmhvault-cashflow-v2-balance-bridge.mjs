/* Read-only native account rollforward. No historical transfer FX conversions. */
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const key=v=>String(v??'').trim().toLowerCase();
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const num=v=>v==null||v===''?0:typeof v==='boolean'?NaN:Number(v);
export function balanceBridge({scope,net,displayRate,snapshot,investmentSource,groupOf,isLinkedInvestment,accountRate,owner}){
 if(!scope||!date(scope.start)||!date(scope.end)||scope.start>scope.end||
  ['accounts','categories','originalCurrencies'].some(k=>scope[k]?.length))return null;
 const factor=scope.currency==='USD'?1:displayRate(scope.currency);
 if(!finite(net)||!finite(factor)||factor<=0||!owner||snapshot?.owner!==owner||snapshot.verified!==true||
  !Array.isArray(snapshot.rows)||!snapshot.rows.every(r=>r?.user_id===owner)||!Array.isArray(snapshot.accounts)||
  investmentSource?.owner!==owner||investmentSource.ready!==true||investmentSource.customReady!==true||
  !Array.isArray(investmentSource.rows)||!Array.isArray(investmentSource.custom)||
  ![...investmentSource.rows,...investmentSource.custom].every(r=>r?.user_id===owner)||
  ![snapshot.cash,snapshot.cashRaw,snapshot.investments,snapshot.receivable].every(finite))return null;
 const accounts=new Map(),lookup=new Map();
 for(const a of snapshot.accounts){
  const k=key(a.name);
  if(!k||accounts.has(k)||!a.currency||!finite(a.nativeBalance))return null;
  accounts.set(k,{name:a.name,currency:a.currency,includedInCash:a.includedInCash!==false,rate:a.usdPerUnit,actual:a.nativeBalance,
   opening:0,ordinary:0,investment:0,adjustments:0,loans:0,transfers:0,other:0,after:0});
  const account=accounts.get(k);
  for(const alias of new Set([k,...(Array.isArray(a.aliases)?a.aliases.map(key):[])])){
   if(!alias)continue;
   const prior=lookup.get(alias);
   lookup.set(alias,prior===undefined||prior===account?account:null);
  }
 }
 let valid=true;
 function add(kind,d,account,raw){
  const v=num(raw),k=key(account);
  if(!finite(v)){valid=false;return}
  if(!v)return;
  const a=lookup.get(k);
  if(!a||!date(d)){valid=false;return}
  a[d<scope.start?'opening':d>scope.end?'after':kind]+=v;
 }
 for(const t of snapshot.rows){
  if(isLinkedInvestment(t))continue;
  const d=String(t.tx_date??'').slice(0,10),g=groupOf(t);
  const kind=t.category==='Data Adjustment'?'adjustments':t.type==='Transfer'?'transfers':
   t.category==='Investment'?'investment':g==='Loans'?'loans':((t.type==='Income'&&g==='Income')||(t.type==='Expense'&&['Expense','Personal'].includes(g)))?'ordinary':'other';
  add(kind,d,t.to_account,t.to_amount);add(kind,d,t.from_account,-num(t.from_amount));
 }
 for(const [r,legacy] of [...investmentSource.rows.map(r=>[r,true]),...investmentSource.custom.map(r=>[r,false])]){
  const account=r.source_account||(legacy?(r.asset==='Gold'?'KPay':'OKX'):null);
  if(!account||r.amount==null||r.amount===''){valid=false;continue}
  add('investment',r.inv_date,account,-(num(r.amount)+num(r.fee)+num(r.other_cost)));
 }
 if(!valid)return null;
 let valuedCash=0,ordinaryUSD=0,summaryUSD=0,complete=true,flowComplete=true;
 const details=[...accounts.values()].map(a=>{
  const closing=a.opening+a.ordinary+a.investment+a.adjustments+a.loans+a.transfers+a.other+a.after;
  const difference=a.actual-closing;
  if(![closing,difference].every(finite))complete=false;
  else if(!finite(a.rate)||a.rate<=0){
   if(a.includedInCash||a.ordinary!==0)complete=false;
  }else{
   if(a.includedInCash)valuedCash+=closing*a.rate;
   ordinaryUSD+=a.ordinary*a.rate;
  }
  if(a.ordinary!==0){const rate=accountRate?.(a.name)?.perUsd;if(!finite(rate)||rate<=0)flowComplete=false;else summaryUSD+=a.ordinary/rate;}
  const {rate,...rest}=a;
  return {...rest,cashRate:finite(rate)&&rate>0?rate:null,closing,difference,valuation:a.includedInCash&&finite(a.rate)&&a.rate>0?a.actual*a.rate*factor:null};
 });
 const tolerance=(a,b)=>Math.max(1e-8,Math.max(Math.abs(a),Math.abs(b))*1e-12);
 const mismatch=details.some(a=>Math.abs(a.difference)>tolerance(a.actual,a.closing));
 const cashDifference=complete?valuedCash-snapshot.cashRaw:null;
 const ordinaryDifference=flowComplete?summaryUSD*factor-net:null;
 const flowVerified=flowComplete&&Math.abs(ordinaryDifference)<=tolerance(summaryUSD*factor,net);
 const valuationBasisDifference=complete&&flowComplete?(ordinaryUSD-summaryUSD)*factor:null;
 const verified=complete&&!mismatch&&Math.abs(cashDifference)<=tolerance(valuedCash,snapshot.cashRaw);
 const result={net,cash:snapshot.cash*factor,rawCash:snapshot.cashRaw*factor,portfolio:snapshot.investments*factor,
  receivable:snapshot.receivable*factor,total:(snapshot.cash+snapshot.investments+snapshot.receivable)*factor,
  valuedCash:complete?valuedCash*factor:null,cashDifference:complete?cashDifference*factor:null,
  ordinaryDifference,flowVerified,valuationBasisDifference,verified,details,complete,cashClamp:(snapshot.cash-snapshot.cashRaw)*factor};
 if(![result.cash,result.rawCash,result.portfolio,result.receivable,result.total,result.cashClamp].every(finite))return null;
 return result;
}

/* Non-transfer cash movements use the income/expense summary rate basis.
 * Transfer amounts remain recorded in their native currencies. Only the signed
 * change to current CASH valuation enters adjustments, never income or expenses. */
export function cashMovementSummary(bridge,accountRate,displayFactor){
 if(bridge?.verified!==true||bridge.flowVerified!==true||!finite(bridge.net)||!Array.isArray(bridge.details)||typeof accountRate!=='function'||
   !finite(displayFactor)||displayFactor<=0)return null;
 const result={investment:0,adjustments:0,loans:0,other:0,transfers:0};
 const keys=['investment','adjustments','loans','other'];
 for(const a of bridge.details){
  const values=keys.map(k=>a[k]);
  if(!values.every(finite)||!finite(a.transfers)||typeof a.includedInCash!=='boolean')return null;
  if(a.includedInCash&&a.transfers!==0){
   if(!finite(a.cashRate)||a.cashRate<=0)return null;
   result.transfers+=a.transfers*a.cashRate*displayFactor;
  }
  if(values.every(v=>v===0))continue;
  const rate=accountRate(a.name)?.perUsd;
  if(!finite(rate)||rate<=0)return null;
  for(const k of keys)result[k]+=a[k]/rate*displayFactor;
 }
 const total=Object.values(result).reduce((a,b)=>a+b,0);
 const net=bridge.net+total;
 return [...Object.values(result),total,net].every(finite)?{...result,total,net}:null;
}

/* R133: the adjustment card excludes loans; the cashflow result still includes
 * the signed loan movement exactly once. Receivables are valued separately. */
export function splitCashMovement(bridgeSummary){
 if(!bridgeSummary||!['investment','adjustments','other','transfers','loans','total','net'].every(k=>finite(bridgeSummary[k])))return null;
 const adjustment=bridgeSummary.investment+bridgeSummary.adjustments+bridgeSummary.other+bridgeSummary.transfers;
 const loan=bridgeSummary.loans,net=bridgeSummary.net;
 const tolerance=Math.max(1e-8,Math.max(Math.abs(bridgeSummary.total),Math.abs(adjustment),Math.abs(loan))*1e-12);
 if(![adjustment,loan,net,adjustment+loan].every(finite)||Math.abs(adjustment+loan-bridgeSummary.total)>tolerance)return null;
 return {adjustment,loan,net};
}

/* Current Overview assets use the same snapshot and display conversion. */
export function currentAssetSummary(snapshot,factor){
 if(snapshot?.verified!==true||!finite(factor)||factor<=0||
   ![snapshot.cash,snapshot.investments,snapshot.receivable].every(v=>finite(v)&&v>=0))return null;
 const cash=snapshot.cash*factor,investment=snapshot.investments*factor,receivable=snapshot.receivable*factor;
 const total=(snapshot.cash+snapshot.investments+snapshot.receivable)*factor;
 return [cash,investment,receivable,total].every(finite)?{cash,investment,receivable,total}:null;
}

/* Breakdown only: never add these inflows/outflows again to the net adjustment. */
export function investmentMovementBreakdown(summary,audit){
 const inv=audit?.groups?.find(g=>g.kind==='investment');
 if(!summary||!inv?.complete||![summary.investment,inv.inflow,inv.outflow,inv.net].every(finite)||inv.inflow<0||inv.outflow<0)return null;
 const tolerance=Math.max(1e-8,Math.max(Math.abs(summary.investment),inv.inflow,inv.outflow)*1e-12);
 if(Math.abs(inv.inflow-inv.outflow-summary.investment)>tolerance||Math.abs(inv.net-summary.investment)>tolerance)return null;
 return {inflow:inv.inflow,outflow:inv.outflow};
}

/* Loan inflows and outflows are a breakdown of the existing adjustment. */
export function loanMovementBreakdown(summary,audit){
 const loan=audit?.groups?.find(g=>g.kind==='loans');
 if(!summary||!loan?.complete||![summary.loans,loan.inflow,loan.outflow,loan.net].every(finite))return null;
 const tolerance=Math.max(1e-8,Math.abs(summary.loans)*1e-12);
 if(Math.abs(loan.inflow-loan.outflow-summary.loans)>tolerance||Math.abs(loan.net-summary.loans)>tolerance)return null;
 return {inflow:loan.inflow,outflow:loan.outflow};
}

/* Reconcile the period movement to the current Overview cash valuation.
 * Every term is derived from recorded native legs. Transfers are never income or expense.
 */
export function cashBalanceRollforward(bridge,accountRate,factor){
 if(!bridge?.verified||!bridge.flowVerified||!finite(factor)||factor<=0||!Array.isArray(bridge.details))return null;
 const movement=cashMovementSummary(bridge,accountRate,factor);
 if(!movement)return null;
 let opening=0,after=0,rateBasis=0;
 for(const a of bridge.details){
  const keys=['ordinary','investment','adjustments','loans','other'];
  if(![a.opening,a.after,a.transfers,...keys.map(k=>a[k])].every(finite))return null;
  if(a.includedInCash){
   if(!finite(a.cashRate)||a.cashRate<=0)return null;
   opening+=a.opening*a.cashRate*factor;
   after+=a.after*a.cashRate*factor;
  }
  const nativeFlow=keys.reduce((sum,k)=>sum+a[k],0);
  if(nativeFlow!==0){
   const rate=accountRate?.(a.name)?.perUsd;
   if(!finite(rate)||rate<=0)return null;
   rateBasis+=nativeFlow*((a.includedInCash?a.cashRate:0)-1/rate)*factor;
  }
 }
 const clamp=bridge.cashClamp;
 const transfers=movement.transfers; // Already included in movement.net.
 const calculated=movement.net+opening+after+rateBasis+clamp;
 if(![opening,after,transfers,rateBasis,clamp,calculated,bridge.cash].every(finite))return null;
 const tolerance=Math.max(1e-8,Math.max(Math.abs(calculated),Math.abs(bridge.cash))*1e-12);
 return {opening,after,transfers,rateBasis,clamp,calculated,currentCash:bridge.cash,
  verified:Math.abs(calculated-bridge.cash)<=tolerance};
}
