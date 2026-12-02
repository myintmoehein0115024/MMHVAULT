// Isolated read-only reference panel. Not mounted in the live App.
// No account data, network calls, storage or valuation integration.
import {FX_CODES} from './public-market-v2112.mjs';
import {marketReferenceView} from './public-market-v2112-shared-reader.mjs';
const copy={
 en:{title:'Reference exchange rates',base:'Base currency',source:'Source: ECB statistics · MMHVAULT calculation · information only',none:'No verified reference rate available'},
 zh:{title:'参考汇率',base:'基准货币',source:'来源：ECB 统计数据 · MMHVAULT 换算 · 仅供参考',none:'暂无有效参考汇率'},
 my:{title:'ရည်ညွှန်း ငွေလဲနှုန်းများ',base:'အခြေခံငွေကြေး',source:'ရင်းမြစ်: ECB စာရင်းအင်း · MMHVAULT တွက်ချက်မှု · ကိုးကားရန်သာ',none:'အတည်ပြု ရည်ညွှန်းနှုန်း မရရှိသေးပါ'}
};
const codes=['USD',...FX_CODES];
export function mountReferencePanel(host,{read,clock=Date.now,language='en'}={}){
 if(!host||typeof read!=='function')throw TypeError('explicit host and reference reader required');
 const doc=host.ownerDocument,el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n};
 host.classList.add('mmh-reference-preview');
 const head=el('header'),title=el('h2'),label=el('label'),select=el('select'),note=el('p'),table=el('table'),body=el('tbody');
 for(const code of codes){const option=el('option',code);option.value=code;select.append(option)}
 label.append(el('span'),select);head.append(title,label);table.append(body);host.replaceChildren(head,note,table);
 let lang=Object.hasOwn(copy,language)?language:'en';
 function render(){
  const c=copy[lang],v=marketReferenceView(read(),clock(),select.value);
  title.textContent=c.title;label.firstChild.textContent=c.base;note.textContent=v.date?c.source+' · '+v.date:c.none;
  host.lang=lang==='zh'?'zh-CN':lang;body.replaceChildren();
  const rates=v.quotes,usd=v.date&&select.value!=='USD'&&Number.isFinite(rates[select.value])&&select.value!=='USD'?marketReferenceView(read(),clock(),'USD').quotes[select.value]:null;
  const fmt=new Intl.NumberFormat(lang==='zh'?'zh-CN':lang,{minimumFractionDigits:4,maximumFractionDigits:4});
  for(const code of codes.filter(x=>x!==select.value)){
   const row=el('tr'),name=el('th',code),value=el('td');name.scope='row';value.dataset.referenceCode=code;
   const n=code==='USD'?Number.isFinite(usd)&&usd>0?1/usd:null:rates[code];
   value.textContent=Number.isFinite(n)?fmt.format(n):'—';row.append(name,value);body.append(row);
  }
 }
 select.addEventListener('change',render);render();
 return Object.freeze({render,setLanguage(next){if(Object.hasOwn(copy,next)){lang=next;render()}},destroy(){select.removeEventListener('change',render);host.replaceChildren()}});
}
