// Detached synthetic preview only. Never mount on the production Market card.
import {validatePublicReference,referenceDisplay} from './public-crypto-reference-candidate.mjs';
const codes=Object.freeze(['BTC','ETH','BNB','SOL','XRP','DOGE']);
const previewLabels=Object.freeze({en:'Synthetic preview only',zh:'仅模拟数据预览',my:'နမူနာဒေတာသာ'});
export function renderReferencePreview(root,raw,lang,now){
 if(!root||root.getAttribute('data-lm-reference-preview')!=='synthetic-only')return false;
 const status=root.querySelector('[data-lm-reference-status]'),source=root.querySelector('.lm-foot a');
 if(!status||!source)return false;
 const nodes=codes.map(symbol=>{
  const price=root.querySelector('[data-lm-quote="'+symbol+'"]'),row=price?.closest('tr');
  const cells=row?.querySelectorAll('td'),unit=row?.querySelector('.lm-identity small');
  return {price,change:cells?.length===2?cells[1]:null,unit};
 });
 if(nodes.some(n=>!n.price||!n.change||!n.unit))return false;
 const model=referenceDisplay(validatePublicReference(raw,now),lang,now);
 const key=typeof lang==='string'?lang.toLowerCase().split('-')[0]:'en';
 const notice=Object.hasOwn(previewLabels,key)?previewLabels[key]:previewLabels.en;
 for(let i=0;i<codes.length;i++){
  const node=nodes[i],entry=model.entries[i];
  node.unit.textContent=entry.symbol+' / USD';
  node.price.textContent=entry.price;
  node.change.textContent=entry.change;
  node.change.dataset.lmChangeState=entry.state;
 }
 status.textContent=notice+' · '+model.status+' · '+model.period;
 source.removeAttribute('href');
 source.textContent=notice+(model.source?' · '+model.source:'');
 return true;
}
