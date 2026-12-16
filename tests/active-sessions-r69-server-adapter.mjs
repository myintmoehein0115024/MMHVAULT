// R69 isolated adapter candidate, NOT a deployed HTTP function.
// The trusted host supplies an authenticated, caller-scoped RPC client and
// a verified offline resolver. Never use a service-role client here.
// No caller-supplied IP, user ID or session ID is accepted.
export function createSessionReader({rpc, resolveCountry}) {
  if(typeof rpc!=='function'||typeof resolveCountry!=='function')throw new TypeError('Missing dependencies');
  return async function listOwnSessions(){
    const result=await rpc('mmh_r55_list_login_devices');
    if(result?.error)return {data:null,error:{code:result.error.code==='42501'?'42501':'SESSION_LIST_UNAVAILABLE'}};
    if(!Array.isArray(result?.data)||result.data.filter(r=>r?.current_device===true).length!==1||
       !result.data.every(r=>r&&typeof r.current_device==='boolean'&&typeof r.device_os==='string'&&typeof r.browser==='string'&&(r.session_ip===null||(typeof r.session_ip==='string'&&r.session_ip.length<=45&&/^[0-9a-fA-F:.]+$/.test(r.session_ip)))))
      return {data:null,error:{code:'INVALID_SESSION_LIST'}};
    const data=result.data.map(r=>{
      let country_code=null,country_source=null;
      try{const g=resolveCountry({session_ip:r.session_ip});
        if(r.session_ip&&g?.country_source==='db-ip-country-lite'&&/^[A-Z]{2}$/.test(g?.country_code??'')){country_code=g.country_code;country_source=g.country_source;}
      }catch{/* Keep verified session list usable if location fails. */}
      return {current_device:r.current_device,device_os:r.device_os,browser:r.browser,signed_in_at:r.signed_in_at,last_refresh_at:r.last_refresh_at,session_ip:r.session_ip,country_code,country_source};
    });
    return {data,error:null};
  };
}

export async function selfTest(){

let n=0;function check(v){if(!v)throw Error('check '+n);n++}
const row={current_device:true,device_os:'Linux',browser:'Chrome',signed_in_at:'2026-12-01',last_refresh_at:null,session_ip:'192.0.2.1',unexpected:'discard'};
let rpcCalls=0,lookupCalls=0;
const rpc=async (...args)=>{rpcCalls++;check(args.length===1&&args[0]==='mmh_r55_list_login_devices');return {data:[row],error:null}};
const resolveCountry=r=>{lookupCalls++;check(Object.keys(r).join(',')==='session_ip');return {country_code:'TH',country_source:'db-ip-country-lite',unexpected:'discard'}};
const ok=await createSessionReader({rpc,resolveCountry})({ip:'8.8.8.8',user_id:'not accepted'});
check(rpcCalls===1&&lookupCalls===1);check(ok.data[0].country_code==='TH');check(!('unexpected' in ok.data[0]));check(ok.error===null);
const denied=await createSessionReader({rpc:async()=>({error:{code:'42501',message:'private detail'}}),resolveCountry})();
check(denied.data===null&&denied.error.code==='42501'&&lookupCalls===1);check(!('message' in denied.error));
for(const data of [null,[],[row,row],[{...row,session_ip:'invalid!'}]]){const v=await createSessionReader({rpc:async()=>({data}),resolveCountry})();check(v.data===null&&v.error.code==='INVALID_SESSION_LIST')}
check(lookupCalls===1);
const fallback=await createSessionReader({rpc,resolveCountry:()=>{throw Error('reader failure')}})();check(fallback.data[0].country_code===null&&fallback.error===null);
const missing=await createSessionReader({rpc:async()=>({data:[{...row,session_ip:null}]}),resolveCountry:()=>({country_code:'TH',country_source:'db-ip-country-lite'})})();check(missing.data[0].country_code===null);
return n;

}
