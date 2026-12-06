/* M003 guarded writes; requires separately approved database token/trigger contract. */
export function isBudgetToken(v){return typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)}
function sameBudgetMap(a,b){return !!a&&!!b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&typeof a[k]==='number'&&Number.isFinite(a[k])&&a[k]>=0&&typeof b[k]==='number'&&b[k]===a[k])}
export async function persistBudgetM003({db,payload,expectedToken,fields,makeToken=()=>crypto.randomUUID(),current=()=>true}){
 if(!current())throw Error('Budget context changed. Reload before saving.');
 if(expectedToken!==null&&!isBudgetToken(expectedToken))throw Error('Budget version unavailable. Reload before saving.');
 if(!payload||!sameBudgetMap(payload.category_budgets,payload.category_budgets)||!sameBudgetMap(payload.personal_category_budgets,payload.personal_category_budgets)||typeof payload.monthly_amount!=='number'||!Number.isFinite(payload.monthly_amount)||payload.monthly_amount<0)throw Error('Invalid budget amounts.');
 const token=makeToken();if(!isBudgetToken(token)||token===expectedToken)throw Error('Budget version unavailable.');
 const values={...payload,budget_write_token:token};
 let query;
 if(expectedToken===null){query=db.from('budgets').insert(values);}
 else{const {user_id,budget_month,...patch}=values;query=db.from('budgets').update({...patch,budget_expected_token:expectedToken}).eq('user_id',user_id).eq('budget_month',budget_month).eq('budget_write_token',expectedToken);}
 const {data,error}=await query.select(fields).maybeSingle();
 if(error){if(error.code==='23505'||error.code==='23514')throw Error('Budget changed or protected. Reload before saving.');throw error;}
 if(!data)throw Error('Budget changed on another device. Reload before saving.');
 if(data.user_id!==payload.user_id||data.budget_month!==payload.budget_month||data.currency!==payload.currency||data.budget_write_token!==token||data.budget_expected_token!==null||Number(data.monthly_amount)!==payload.monthly_amount||!sameBudgetMap(payload.category_budgets,data.category_budgets)||!sameBudgetMap(payload.personal_category_budgets,data.personal_category_budgets))throw Error('Saved budget could not be verified. Reload before retrying.');
 return data;
}

/* Category rename is a guarded secondary sync, not a cross-table transaction. */
export async function syncBudgetCategoryRenameM003({db,owner,group,oldName,newName,current=()=>true,makeToken=()=>crypto.randomUUID()}){
 if(!['Expense','Personal'].includes(group)||oldName===newName)return {changed:0,review:0};
 if(!owner||typeof oldName!=='string'||!oldName||typeof newName!=='string'||!newName||!current())throw Error('Budget category context unavailable.');
 const fields='user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token,updated_at';
 const key=group==='Personal'?'personal_category_budgets':'category_budgets';
 let after=null,changed=0,review=0;
 for(;;){
  if(!current())throw Error('Budget context changed.');
  let q=db.from('budgets').select(fields).eq('user_id',owner).order('budget_month',{ascending:true}).limit(100);
  if(after!==null)q=q.gt('budget_month',after);
  const {data,error}=await q;if(error)throw error;
  if(!Array.isArray(data)||data.length>100)throw Error('Budget category records unavailable.');
  if(!data.length)break;
  for(const row of data){
   if(!current())throw Error('Budget context changed.');
   if(row?.user_id!==owner||typeof row.budget_month!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.budget_month)||(after!==null&&row.budget_month<=after))throw Error('Budget category context invalid.');
   after=row.budget_month;
   const map=row[key];
   if(!sameBudgetMap(map,map)){review++;continue;}
   if(!Object.hasOwn(map,oldName))continue;
   const targetExists=Object.hasOwn(map,newName);
   if(targetExists&&map[oldName]>0&&map[newName]>0){review++;continue;}
   if(!isBudgetToken(row.budget_write_token)||row.budget_expected_token!==null){review++;continue;}
   const next=Object.fromEntries(Object.entries(map).filter(([k])=>k!==oldName));
   Object.defineProperty(next,newName,{value:targetExists&&map[newName]>0?map[newName]:map[oldName],enumerable:true,writable:true,configurable:true});
   const payload={user_id:owner,budget_month:row.budget_month,currency:row.currency,monthly_amount:Number(row.monthly_amount),category_budgets:row.category_budgets,personal_category_budgets:row.personal_category_budgets,[key]:next};
   try{await persistBudgetM003({db,payload,expectedToken:row.budget_write_token,fields,makeToken,current});changed++;}
   catch(e){if(!current())throw e;review++;}
  }
  if(data.length<100)break;
 }
 return {changed,review};
}
