/* Native Budget read-only placement; never replaces existing inputs or totals. */
export function createM004BudgetReferenceHost({enabled=false,document:doc,read,translate}={}){
 const off=()=>Object.freeze({sync:()=>false,dispose:()=>{}});
 if(enabled!==true)return off();
 if(!doc||typeof read!=='function'||typeof translate!=='function')return off();
 let slot=null,disposed=false;
 const clear=()=>{slot?.remove();slot=null};
 const anchor=()=>{const page=doc.getElementById('budget'),list=doc.getElementById('budgetCategoryListV110');return page?.classList.contains('active')&&list?.isConnected&&page.contains(list)?list:null};
 const add=(parent,tag,value,cls='')=>{const n=doc.createElement(tag);n.textContent=value;if(cls)n.className=cls;parent.append(n);return n};
 function sync(){
  clear();if(disposed)return false;
  try{
   const target=anchor();if(!target)return false;
   const view=read();if(!view?.rows?.length||anchor()!==target)return false;
   const t=translate,fmt=v=>v===null?'—':new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(v)+' '+view.currency;
   const section=doc.createElement('section');section.id='mmhM004BudgetReference';section.className='budget-panel-v110';
   add(section,'h2',t('Subcategory spending','子分类消费','အမျိုးအစားခွဲ အသုံးစရိတ်'));
   add(section,'p',t('Saved parent limits and actual spending. Child limits not connected; parent amounts include children.','已保存父分类额度与实际消费；子分类额度尚未接通，父分类金额已包含子分类。','သိမ်းထားသော မိခင်ဘတ်ဂျက်နှင့် အမှန်အသုံးစရိတ်။ အမျိုးအစားခွဲ ဘတ်ဂျက် မချိတ်ဆက်ရသေးပါ။'),'budget-method-v110');
   for(const r of view.rows){
    const row=add(section,'details','');add(row,'summary',r.group+' / '+r.category+' · '+fmt(r.spent)+' / '+fmt(r.planned));
    const ul=add(row,'ul','');for(const c of r.children)add(ul,'li',c.path.join(' / ')+' · '+fmt(c.spent)+(c.archived?' · '+t('Archived','已归档','သိမ်းဆည်းထားသော'):''));
    add(row,'small',t('Unassigned spending','未分配子分类消费','အမျိုးအစားခွဲ မသတ်မှတ်ထားသော အသုံးစရိတ်')+' '+fmt(r.unassigned));
   }
   if(anchor()!==target||doc.getElementById(section.id))return false;target.after(section);slot=section;return true;
  }catch{clear();return false}
 }
 return Object.freeze({sync,dispose(){disposed=true;clear()}});
}
