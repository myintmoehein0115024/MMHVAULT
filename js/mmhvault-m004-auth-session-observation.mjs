/* M004 Auth-Staging observation candidate. Not imported by the APP.
 * Accepts an existing authorized test session from a reviewed local host only.
 * No login, refresh, credential storage, SQL or production support. */
const origin='https://ldivswlhtgmznzwhzsoi.supabase.co';
const issuer=origin+'/auth/v1';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)&&v!=='00000000-0000-0000-0000-000000000000';
const decode=t=>{try{const p=t.split('.');if(p.length!==3||!p.every(x=>/^[A-Za-z0-9_-]+$/.test(x)))return null;return JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')))}catch{return null}};
const allowedCode=v=>['session_not_found','bad_jwt','session_expired','user_not_found'].includes(v)?v:'other';
const publicKey=k=>typeof k==='string'&&( /^sb_publishable_[A-Za-z0-9_-]+$/.test(k)||(()=>{const p=decode(k);return p?.role==='anon'&&p?.ref==='ldivswlhtgmznzwhzsoi'})());
export function createM004SessionObservation({enabled=false,expectedOwner,expectedSession,expiresAt,apiKey,fetcher=globalThis.fetch,now=Date.now}={}){
  let used=false;
  const closed=()=>Object.freeze({status:'blocked',reads:0,signouts:0});
  return Object.freeze({async run({accessToken,confirmedLocalLogout=false}={}){
    if(used||enabled!==true||confirmedLocalLogout!==true||!uuid(expectedOwner)||!uuid(expectedSession)||!publicKey(apiKey)||typeof fetcher!=='function')return closed();
    const current=now(),limit=Number(expiresAt);
    if(!Number.isFinite(current)||!Number.isFinite(limit)||limit<=current||limit-current>30*60*1000)return closed();
    const claims=typeof accessToken==='string'&&accessToken.length<16000?decode(accessToken):null;
    if(!claims||claims.iss!==issuer||claims.sub!==expectedOwner||claims.role!=='authenticated'||claims.aud!=='authenticated'||claims.aal!=='aal2'||claims.is_anonymous!==false||!uuid(claims.session_id)||claims.session_id!==expectedSession||!Number.isFinite(claims.exp)||claims.exp*1000<=current+60000)return closed();
    used=true;
    let reads=0,signouts=0,stage='before';
    // The approved host must bind expectedSession to its newly authenticated dedicated Beta session.
    // This module cannot establish that provenance by itself.
    const valid=()=>now()<limit&&now()<claims.exp*1000;
    const result=(status,extra={})=>Object.freeze({status,stage,reads,signouts,...extra});
    const request=async(kind)=>{
      if(!valid())throw Error('expired');
      const read=kind==='user';
      if(read){if(reads>=2)throw Error('limit');reads++}else{if(signouts>=1)throw Error('limit');signouts++}
      return await fetcher(issuer+(read?'/user':'/logout?scope=local'),{
        method:read?'GET':'POST',headers:{apikey:apiKey,Authorization:'Bearer '+accessToken},
        redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(Math.max(1,Math.min(8000,limit-now(),claims.exp*1000-now())))
      });
    };
    try{
      const pre=await request('user');
      if(pre.status!==200)return result('before-rejected',{http:pre.status});
      let user=await pre.json();
      const match=user?.id===expectedOwner&&user?.app_metadata?.mmhvault_auth_kind==='v2_auth_qa'&&user?.app_metadata?.mmhvault_qa_slot==='qa_v2_beta';user=null;
      if(!match||!valid())return result('owner-or-expiry-mismatch');
      stage='logout';
      const out=await request('logout');
      if(out.status!==204&&out.status!==200)return result('logout-unconfirmed',{http:out.status});
      stage='after';
      const post=await request('user');
      if(!valid())return result('inconclusive-expiry',{http:post.status});
      if(post.status===200)return result('still-accepted',{http:200});
      let body;try{body=await post.json()}catch{}
      const code=allowedCode(body?.error_code??body?.code);body=null;
      if(!valid())return result('inconclusive-expiry',{http:post.status,code});
      return result([401,403].includes(post.status)&&code==='session_not_found'?'observed-session-not-found':'inconclusive-rejection',{http:post.status,code});
    }catch{return result('stopped-no-retry')}
    finally{accessToken=null}
  }});
}
