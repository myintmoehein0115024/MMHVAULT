import assert from 'node:assert/strict';
import {createPgStaffAdminStore} from './pg-staff-admin-store.mjs';
const adminId='11111111-1111-4111-8111-111111111111',staffId='22222222-2222-4222-8222-222222222222',role='cs_v013_admin_worker';
const input={adminId,staffId,epoch:1,action:'disable',account:null};
let passed=0,mode='',calls=[],closed=[],connections=0;
const ck=(a,b)=>{assert.deepEqual(a,b);passed++};
const connect=async()=>{connections++;return{async query(sql,args){calls.push({sql,args});if(sql==='BEGIN')return{command:mode==='begin_bad'?'ROLLBACK':'BEGIN'};if(sql==='COMMIT'){if(mode==='commit_lost')throw Error('fixture');return mode==='commit_missing'?{}:{command:mode==='commit_bad'?'ROLLBACK':'COMMIT'}}if(sql.includes('FROM pg_roles'))return{rows:[{role,login:role,restricted:true,no_membership:true,tls:mode!=='no_tls'}]};if(sql.includes('.reserve_admin_action('))return{rows:[{ok:true}]};if(sql.includes('.manage(')||sql.includes('.replace_staff_ip_rules(')){if(mode==='write_error')throw Error('fixture');return{rows:[{state:'saved'}]}}return{command:sql}},async close(opts){closed.push(opts);if(mode==='close_error')throw Error('fixture')}}};
const opts={enabled:true,fixtureOnly:true,reviewedIsolation:true,approvedAdmin:true,connect};
const attempt=async(fn)=>{try{return await fn()}catch(e){return e.message}};
const reset=m=>{mode=m;calls=[];closed=[];connections=0};
const store=createPgStaffAdminStore(opts);
for(const flag of ['enabled','fixtureOnly','reviewedIsolation','approvedAdmin'])ck(await attempt(()=>createPgStaffAdminStore({...opts,[flag]:false}).manage(input)),'admin_store_unavailable');ck(connections,0);
reset('');ck(await store.manage(input),'saved');ck(calls.at(-1).sql,'COMMIT');ck(closed,[{discard:false}]);ck(connections,1);
reset('begin_bad');ck(await attempt(()=>store.manage(input)),'admin_store_unavailable');ck(calls.map(x=>x.sql),['BEGIN']);ck(closed,[{discard:true}]);
for(const m of ['commit_bad','commit_missing','commit_lost']){reset(m);ck(await attempt(()=>store.manage(input)),'admin_store_unavailable');ck(calls.filter(x=>x.sql==='COMMIT').length,1);ck(calls.some(x=>x.sql==='ROLLBACK'),false);ck(connections,1);ck(closed,[{discard:true}]);reset(m);ck(await store.admit(input),false)}
for(const m of ['no_tls','write_error']){reset(m);ck(await attempt(()=>store.manage(input)),'admin_store_unavailable');ck(calls.at(-1).sql,'ROLLBACK');ck(closed,[{discard:true}]);}
reset('commit_bad');ck(await attempt(()=>store.replaceIpRules({adminId,staffId,epoch:1,rules:[],allowUnlisted:true})),'admin_store_unavailable');ck(calls.some(x=>x.sql==='ROLLBACK'),false);
reset('close_error');ck(await attempt(()=>store.manage(input)),'admin_store_unavailable');ck(connections,1);
reset('');ck(await store.admit(input),true);ck(calls.at(-1).sql,'COMMIT');
console.log(JSON.stringify({passed,node:process.version,driver:'mock',liveDatabase:false}));
