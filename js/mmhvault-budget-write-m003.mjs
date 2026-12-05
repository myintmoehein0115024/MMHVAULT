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
