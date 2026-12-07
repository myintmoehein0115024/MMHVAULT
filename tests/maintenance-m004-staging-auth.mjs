import assert from 'node:assert/strict';
import {createM004VerifiedSession,createM004SessionCheck} from '../js/mmhvault-nested-staging-auth-m004.mjs';
async function runTests(create,check,assert){
 const p="abcdefghijklmnopqrst",u="00000000-0000-4000-8000-000000000001",s="00000000-0000-4000-8000-000000000002";
 let t=1000,n=0,userCalls=0,claimCalls=0,fail=false,revoked=false;
 const ok=(v,m)=>{assert(v,m);n++};
 const initial={iss:"https://"+p+".supabase.co/auth/v1",aud:"authenticated",role:"authenticated",aal:"aal2",is_anonymous:false,sub:u,session_id:s,exp:1100,iat:900};
 let claims={...initial},user={id:u,is_anonymous:false};
 const auth={getClaims:async()=>{claimCalls++;return fail?{error:true}:{data:{claims}}},getUser:async()=>{userCalls++;return {data:{user}}}};
 const token="abc.def.ghi",v=create({enabled:true,expectedProject:p,runtimeProject:p,auth,now:()=>t});
 ok(await create()(token)===null,"default closed");
 let bad=false;try{create({enabled:true,expectedProject:p,runtimeProject:"zyxwvutsrqponmlkjihg",auth})}catch{bad=true}ok(bad,"wrong runtime project");
 ok(await v("not-a-token")===null&&claimCalls===0,"malformed token rejected");
 fail=true;ok(await v(token)===null&&userCalls===0,"invalid signature result");fail=false;
 for(const patch of [{iss:"https://wrong.supabase.co/auth/v1"},{aud:"anon"},{role:"service_role"},{aal:"aal1"},{is_anonymous:true},{is_anonymous:undefined},{session_id:null},{sub:"bad"},{exp:1000},{exp:"1100"},{iat:1010}]){
  claims={...initial,...patch};ok(await v(token)===null,"claim rejection "+Object.keys(patch)[0]);
 }
 ok(userCalls===0,"claims denied before getUser");
 claims={...initial};user={id:s,is_anonymous:false};ok(await v(token)===null,"user mismatch");
 user={id:u,is_anonymous:true};ok(await v(token)===null,"anonymous server user");
 user={id:u,is_anonymous:false};const result=await v(token);ok(result?.userId===u&&result?.sessionId===s&&result?.expiresAt===1100,"verified session candidate");
 let queries=0;const c={query:async(sql,params)=>{queries++;ok(sql.includes("session_active")&&params[0]===u&&params[1]===s&&params[2]==="1100","parameterized check");return {rows:[{active:!revoked}]}}};
 const verify=check({enabled:true,expectedProject:p,now:()=>t});
 ok(await check()(c,result)===false,"session check closed");
 ok(await verify(c,{...result,project:"other"})===false&&queries===0,"project mismatch before DB");
 ok(await verify(c,result)===true,"active session");
 revoked=true;ok(await verify(c,result)===false,"revoked session");
 ok(await verify({query:async()=>{throw Error("missing function")}},result)===false,"storage fails closed");
 t=1100;ok(await verify(c,result)===false&&queries===2,"expired before DB");
 return n;
}
console.log('PASS: '+await runTests(createM004VerifiedSession,createM004SessionCheck,(v,m)=>assert.ok(v,m))+' M004 verified session fixture assertions');
