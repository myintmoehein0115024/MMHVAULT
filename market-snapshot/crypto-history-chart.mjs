// Offline chart renderer; it never fetches, persists or authorizes observations.
import {projectQuoteHistory} from './crypto-history-projection.mjs';
const COPY={en:{empty:'No verified historical prices available',partial:'Insufficient observations for this range',points:'Recorded observations',gaps:'Only recorded points; gaps are not interpolated'},zh:{empty:'暂无已验证历史行情',partial:'此时间范围的实际记录不足',points:'实际记录点',gaps:'仅显示实际记录点，不补齐缺失价格'},my:{empty:'အတည်ပြုထားသော ဈေးနှုန်းမှတ်တမ်း မရှိပါ',partial:'ဤကာလအတွက် မှတ်တမ်း မလုံလောက်ပါ',points:'မှတ်တမ်းတင်ထားသော အချက်များ',gaps:'မှတ်တမ်းရှိသည့် အချက်များသာ ပြသပါသည်'}};
export function renderQuoteHistoryChart(container,input,lang='en'){
 const doc=container.ownerDocument,c=COPY[lang]||COPY.en,locale=lang==='zh'?'zh-CN':lang==='my'?'my':'en';
 const view=projectQuoteHistory(input);
 container.replaceChildren();
 const note=text=>{const p=doc.createElement('p');p.className='mv2-note';p.textContent=text;container.append(p)};
 if(!view||!view.covered){note(view?.observations.length?c.partial:c.empty);return false}
 const points=view.observations;
 const lo=Math.min(...points.map(p=>p.price)),hi=Math.max(...points.map(p=>p.price));
 const fmt=v=>new Intl.NumberFormat(locale,{maximumSignificantDigits:10}).format(v);
 const date=v=>new Intl.DateTimeFormat(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}).format(v)+' UTC';
 const ns='http://www.w3.org/2000/svg';
 const element=(tag,attrs)=>{const el=doc.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el};
 const svg=element('svg',{viewBox:'0 0 640 220',width:'100%',role:'img','aria-label':`${view.range} · ${c.points} · ${view.unit}`});
 const axis=element('path',{d:'M 16 16 V 204 H 624',stroke:'currentColor','stroke-opacity':'.3',fill:'none'});svg.append(axis);
 for(const p of points){
  const x=16+608*(p.time-view.start)/(view.end-view.start),y=hi===lo?110:204-188*(p.price-lo)/(hi-lo);
  const dot=element('circle',{cx:x,cy:y,r:3,fill:'currentColor'});
  const title=element('title',{});title.textContent=`${date(p.time)} · ${fmt(p.price)} ${view.unit}`;dot.append(title);svg.append(dot);
 }
 container.append(svg);
 note(`${date(view.start)} — ${date(view.end)} · ${fmt(lo)} – ${fmt(hi)} ${view.unit} · ${points.length} ${c.points}`);
 note(c.gaps);
 return true;
}
