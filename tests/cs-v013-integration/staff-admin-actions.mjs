// Disabled, isolated server-side Admin orchestration. No route, production access or credentials.
// Separate live Admin identity verification and durable admission are mandatory.
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0&&x<2147483647;
const shape=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===keys;
function createStaffAdminActions({enabled=false,fixtureOnly=false,approvedAdmin=false,verifyAdmin,admit,store,credentialWorker,randomUuid}={}){
 const ready=enabled===true&&fixtureOnly===true&&approvedAdmin===true&&typeof store?.manage==='function'&&typeof store?.replaceIpRules==='function'&&[verifyAdmin,admit,credentialWorker,randomUuid].every(x=>typeof x==='function');
 const deny=()=>({ok:false,error:'admin_action_denied'});
 return async function execute(input,context){
  if(!ready||!input||typeof input.action!=='string')return deny();
  const action=input.action;
  if(action==='create'){
   if(!shape(input,'account,action')||typeof input.account!=='string'||!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(input.account))return deny();
  }else if(action==='set_password'){
   if(!shape(input,'action,epoch,password,revision,staffId')||!uuid(input.staffId)||!positive(input.epoch)||!positive(input.revision)||typeof input.password!=='string'||Array.from(input.password).length<12||Buffer.byteLength(input.password,'utf8')>256)return deny();
  }else if(action==='replace_ip_rules'){
   if(!shape(input,'action,allowUnlisted,epoch,rules,staffId')||!uuid(input.staffId)||!positive(input.epoch)||typeof input.allowUnlisted!=='boolean'||!Array.isArray(input.rules)||input.rules.length>32||input.rules.some(v=>!shape(v,'effect,network')||!['allow','deny'].includes(v.effect)||typeof v.network!=='string'||v.network.length>49||!/^[0-9a-fA-F:.]+\/[0-9]{1,3}$/.test(v.network))||input.allowUnlisted!==!input.rules.some(v=>v.effect==='allow'))return deny();
  }else if(['reset','enable','disable','revoke'].includes(action)){
   if(!shape(input,'action,epoch,staffId')||!uuid(input.staffId)||!positive(input.epoch))return deny();
  }else return deny();
  let password;
  try{
   const admin=await verifyAdmin(context);
   if(admin?.verified!==true||admin.active!==true||admin.aal!==2||!uuid(admin.id))return deny();
   const staffId=action==='create'?randomUuid():input.staffId,epoch=action==='create'?0:input.epoch;
   if(!uuid(staffId))return deny();
   const binding={adminId:admin.id,staffId,epoch,action};
   // Admit must be durable, server-owned, rate-limited and fail closed on uncertain commit.
   if(await admit(binding)!==true)return deny();
   if(action==='set_password'){
    const id=randomUuid();if(!uuid(id))return deny();
    password=input.password;
    const v=await credentialWorker({operation:'derive',subject:staffId,actor:admin.id,epoch,revision:input.revision,permit:'permit-'+id,password});
    if(v?.ok!==true||v.stage!=='credential_saved_disabled')return deny();
    // No auto-enable; UI must fetch the new authoritative version before proceeding.
    return {ok:true,stage:'credential_saved_disabled',staffId};
   }
   if(action==='replace_ip_rules'){
    const state=await store.replaceIpRules({...binding,rules:input.rules.map(v=>({network:v.network,effect:v.effect})),allowUnlisted:input.allowUnlisted});
    return state==='saved'||state==='unchanged'?{ok:true,stage:state,staffId}:deny();
   }
   const state=await store.manage({...binding,account:action==='create'?input.account:null});
   if(state!=='saved')return state==='mfa_required'?{ok:false,error:'mfa_required'}:deny();
   return {ok:true,stage:'saved',staffId};
  }catch{return deny()}
  finally{password=''}
 };
}
export {createStaffAdminActions};
