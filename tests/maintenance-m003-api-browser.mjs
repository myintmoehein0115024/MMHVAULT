/* M003 isolated browser acceptance runner; NOT an app integration or deployment.
 * Pass two already signed-in, independently created Auth-Staging clients.
 * No credentials or tokens are requested, returned or logged.
 */
import {persistBudgetM003} from '../js/mmhvault-budget-write-m003.mjs';
const TABLE='m003_budget_api_qa';
const STAGING='https://ldivswlhtgmznzwhzsoi.supabase.co';
const MOCK='00000000-0000-4000-8000-0000000000b1';
const FIELDS='user_id,budget_month,currency,monthly_amount,category_budgets,personal_category_budgets,budget_write_token,budget_expected_token';
const check=(v,label)=>{if(!v)throw new Error('QA failed: '+label)};
const month='2099-02-01', duplicateMonth='2099-03-01';
async function identity(client){
 check(client?.supabaseUrl?.replace(/\/$/,'')===STAGING,'staging URL');
 const {data:u,error:ue}=await client.auth.getUser();check(!ue&&u?.user?.id,'authenticated user');
 const {data:s,error:se}=await client.auth.getSession();check(!se&&s?.session?.user?.id===u.user.id,'session context');
 const jwt=s.session.access_token.split('.')[1];check(jwt,'session claims');
 const base=jwt.replace(/-/g,'+').replace(/_/g,'/');
 const claims=JSON.parse(atob(base.padEnd(Math.ceil(base.length/4)*4,'=')));
 check(claims.sub===u.user.id&&claims.aal==='aal2'&&typeof claims.session_id==='string','AAL2 session');
 return {id:u.user.id,sessionId:claims.session_id};
}
const adapter=client=>({from(name){check(name==='budgets','fixed writer adapter');return client.from(TABLE)}});
const read=async(client,owner,m)=>{
 const {data,error}=await client.from(TABLE).select(FIELDS).eq('user_id',owner).eq('budget_month',m).maybeSingle();
 check(!error,'read fixture');return data;
};
const write=(client,payload,expectedToken)=>persistBudgetM003({db:adapter(client),payload,expectedToken,fields:FIELDS});
export async function runM003IsolatedBudgetAcceptance(a,b){
 const A=await identity(a),B=await identity(b);
 check(A.id===B.id&&A.sessionId!==B.sessionId,'independent sessions of same MFA identity');
 const user_id=A.id,checks=[];
 const pass=x=>checks.push(x);
 const base={user_id,budget_month:month,currency:'THB',monthly_amount:15000,category_budgets:{Shared:3500},personal_category_budgets:{Shared:7000}};
 check(await read(a,user_id,month)===null&&await read(a,user_id,duplicateMonth)===null,'fresh fixture; no automatic retry');
 const old=await write(a,base,null);pass('exact_insert_readback');
 const p1={...base,currency:'USD',monthly_amount:428.57,category_budgets:{Shared:100},personal_category_budgets:{Shared:200}};
 const p2={...base,currency:'JPY',monthly_amount:64285.71,category_budgets:{Shared:15000},personal_category_budgets:{Shared:30000}};
 const race=await Promise.allSettled([write(a,p1,old.budget_write_token),write(b,p2,old.budget_write_token)]);
 const winners=race.filter(x=>x.status==='fulfilled'),losers=race.filter(x=>x.status==='rejected');
 check(winners.length===1&&losers.length===1&&/another device|changed or protected/i.test(String(losers[0].reason?.message)),'one CAS winner and expected conflict');
 const winner=winners[0].value,actual=await read(a,user_id,month);
 check(actual?.budget_write_token===winner.budget_write_token&&actual.budget_expected_token===null&&actual.currency===winner.currency&&Number(actual.monthly_amount)===Number(winner.monthly_amount)&&JSON.stringify(actual.category_budgets)===JSON.stringify(winner.category_budgets)&&JSON.stringify(actual.personal_category_budgets)===JSON.stringify(winner.personal_category_budgets),'winner persisted');
 pass('two_session_CAS_requests_one_winner');
 const duplicate={...base,budget_month:duplicateMonth};
 const creates=await Promise.allSettled([write(a,duplicate,null),write(b,duplicate,null)]);
 const failed=creates.filter(x=>x.status==='rejected');
 check(creates.filter(x=>x.status==='fulfilled').length===1&&failed.length===1&&/changed or protected/i.test(String(failed[0].reason?.message)),'duplicate create conflict');pass('two_session_duplicate_insert');
 const legacy={user_id,budget_month:month,currency:'THB',monthly_amount:1,category_budgets:{}};
 const up=await a.from(TABLE).upsert(legacy,{onConflict:'user_id,budget_month',defaultToNull:false}).select(FIELDS);
 check(up.error?.code==='23514','legacy protected upsert blocked');
 const del=await a.from(TABLE).delete().eq('user_id',user_id).eq('budget_month',month);
 check(del.error?.code==='23514','legacy protected delete blocked');
 check((await read(a,user_id,month))?.budget_write_token===winner.budget_write_token,'protected row unchanged');pass('legacy_protection');
 const other=await read(a,MOCK,'2099-01-01');check(other===null,'cross-owner read blocked');
 const cross=await a.from(TABLE).update({monthly_amount:0}).eq('user_id',MOCK).eq('budget_month','2099-01-01').select(FIELDS);
 check(!cross.error&&Array.isArray(cross.data)&&cross.data.length===0,'cross-owner update blocked');
 const crossDelete=await a.from(TABLE).delete().eq('user_id',MOCK).eq('budget_month','2099-01-01').select(FIELDS);
 check(!crossDelete.error&&Array.isArray(crossDelete.data)&&crossDelete.data.length===0,'cross-owner delete blocked');pass('synthetic_cross_owner_denial');
 const clear={...base,currency:winner.currency,monthly_amount:0,category_budgets:{},personal_category_budgets:{}};
 const cleared=await write(a,clear,winner.budget_write_token);pass('guarded_clear');
 const oldSave=await a.from(TABLE).upsert(legacy,{onConflict:'user_id,budget_month',defaultToNull:false}).select(FIELDS).maybeSingle();
 check(!oldSave.error&&oldSave.data?.budget_write_token!==cleared.budget_write_token&&oldSave.data?.budget_expected_token===null&&Number(oldSave.data?.monthly_amount)===1,'legacy save after clear');pass('legacy_after_clear');
 // No retry, no touching real budgets. Operator must revoke/drop the fixture
 // after this run or after any failure. Only labels are returned.
 return {pass:true,checks};
}
