/* Personal summary ratios — display only. Inputs are unrounded, same-scope totals. */
export function incomeShare(amount,income){
 if(!Number.isFinite(amount)||!Number.isFinite(income)||income<=0)return null;
 const ratio=amount/income;return Number.isFinite(ratio)&&Number.isFinite(ratio*100)?ratio:null;
}
export function summaryShares(t,complete=true){
 const unavailable={income:null,expense:null,net:null};
 if(complete!==true||!t||![t.income,t.expense,t.net].every(Number.isFinite)||t.income<0||t.expense<0)return unavailable;
 const expected=t.income-t.expense,tolerance=Math.max(1e-8,Math.max(t.income,t.expense,Math.abs(t.net))/1e12);
 if(!Number.isFinite(expected)||Math.abs(expected-t.net)>tolerance)return unavailable;
 return {income:incomeShare(t.income,t.income),expense:incomeShare(t.expense,t.income),net:incomeShare(t.net,t.income)};
}
export function ratioPercent(share,locale='en'){
 if(!Number.isFinite(share)||!Number.isFinite(share*100))return '—';
 return new Intl.NumberFormat(locale,{style:'percent',minimumFractionDigits:2,maximumFractionDigits:2}).format(Object.is(share,-0)?0:share);
}
export function ratioFill(share){
 return Number.isFinite(share)?Math.min(100,Math.abs(share)*100):0;
}
// Integration seam: caller supplies exact, current monthly totals and readiness.
// Never parse formatted amount text, inspect user records or recompute transaction filters.
export function renderTransactionSummaryRatios(root,totals,locale='en',complete=true){
 const ids=[['hcIncome','income'],['hcExpense','expense'],['hcRemaining','net']];
 if(!root?.querySelector)return false;
 const cards=ids.map(([id,key])=>({key,amount:root.querySelector('#'+id)}));
 if(cards.some(x=>!x.amount?.parentElement)||new Set(cards.map(x=>x.amount.parentElement)).size!==3)return false;
 const shares=summaryShares(totals,complete);
 for(const {key,amount} of cards){
  const parent=amount.parentElement,doc=parent.ownerDocument;
  let row=parent.querySelector(':scope > .mmh-summary-ratio');
  if(!row){row=doc.createElement('div');row.className='mmh-summary-ratio';const label=doc.createElement('small'),bar=doc.createElement('progress');bar.max=100;bar.setAttribute('aria-hidden','true');row.append(label,bar);parent.append(row)}
  const share=shares[key];row.dataset.tone=key==='expense'||key==='net'&&Number.isFinite(share)&&share<0?'negative':'positive';
  row.querySelector('small').textContent=ratioPercent(share,locale);row.querySelector('progress').value=ratioFill(share);
 }
 return true;
}
