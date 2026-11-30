import {createSupabaseIdentityVerifier} from './personal-market-supabase-identity.mjs';
import {createPersonalMarketAuthorizer} from './personal-market-auth.mjs';
export async function run(){
 let count=0;const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error('assertion '+(count+1));count++};
 const subject='11111111-1111-4111-8111-111111111111',sessionId='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333',issuer='https://fixture.supabase.co/auth/v1',token='mock.signed.token',now=1800000000000;
 const good={iss:issuer,aud:'authenticated',role:'authenticated',is_anonymous:false,sub:subject,session_id:sessionId,exp:now/1000+60};
 let c=good,user={id:subject,is_anonymous:false},session=true,claimError=null,userError=null,checks=0,userCalls=0;
 const auth={getClaims:async t=>({data:{claims:c},error:t===token?claimError:Error('invalid')}),getUser:async()=>{userCalls++;return {data:{user},error:userError}}};
 const options={auth,expectedIssuer:issuer,clock:()=>now,sessionActive:async x=>{checks++;eq(x,{subject,sessionId});return session}};
 const verify=createSupabaseIdentityVerifier(options);
 eq(await verify(token),{subject});
 const bad=[{iss:'https://other.supabase.co/auth/v1'},{aud:'anon'},{role:'service_role'},{is_anonymous:true},{is_anonymous:undefined},{exp:now/1000},{exp:'9999999999'},{session_id:undefined},{sub:'invalid'}];
 for(const patch of bad){c={...good,...patch};eq(await verify(token),null)}
 eq(userCalls,1);c=good;claimError=Error('invalid signature');eq(await verify(token),null);claimError=null;
 eq(await verify('wrong.signed.token'),null);eq(await verify(''),null);
 user={id:other,is_anonymous:false};eq(await verify(token),null);
 user={id:subject,is_anonymous:true};eq(await verify(token),null);
 user={id:subject,is_anonymous:false};userError=Error('unavailable');eq(await verify(token),null);userError=null;
 session=false;eq(await verify(token),null);
 session='true';eq(await verify(token),null);
 session=true;eq(await createSupabaseIdentityVerifier({...options,sessionActive:async()=>{throw Error('offline')}})(token),null);
 eq(await createSupabaseIdentityVerifier({...options,sessionActive:undefined})(token),null);
 eq(await createSupabaseIdentityVerifier({...options,expectedIssuer:'https://fixture.supabase.co/auth/v1/'})(token),null);
 let time=now;eq(await createSupabaseIdentityVerifier({...options,clock:()=>time,sessionActive:async()=>{time=now+60000;return true}})(token),null);
 let grant={subject,status:'active',personal:true,business:false};
 const authorize=createPersonalMarketAuthorizer({verifyIdentity:verify,loadEntitlement:async()=>grant});
 eq(await authorize('Bearer '+token),{authorized:true,audience:'personal'});
 grant={...grant,business:true};eq(await authorize('Bearer '+token),{authorized:true,audience:'personal'});
 grant={...grant,personal:false};eq(await authorize('Bearer '+token),{authorized:false});
 grant={...grant,personal:true,status:'revoked'};eq(await authorize('Bearer '+token),{authorized:false});
 grant={...grant,status:'active'};session=false;eq(await authorize('Bearer '+token),{authorized:false});
 return count;
}
console.log('Supabase identity adapter assertions:',await run());
