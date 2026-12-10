/* M004 observation transport candidate. Unmounted, default closed. Only existing QA origin and proposed dedicated route; no registration, reset, data APIs or refresh. Local input callbacks are not a UI or permission boundary. Gateway deployment equivalence, actual route, quota, server-side request limits and cleanup on failure remain unverified. Never copy tokens or credentials into chat. */
import {createM004SessionObservation} from './mmhvault-m004-auth-session-observation.mjs';
export function createM004ObservationPort({enabled=false,expiresAt,apiKey,origin,path,readLogin,readCode,fetcher,now=Date.now}={}){
 const base='https://ldivswlhtgmznzwhzsoi.supabase.co',issuer=base+'/auth/v1',host='https://mmhvault-v2-auth-qa.pages.dev',route='/m004-observation/';
 const valid=()=>enabled===true&&origin===host&&path===route&&Number.isFinite(expiresAt)&&expiresAt>now()&&expiresAt-now()<=1800000&&typeof apiKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(apiKey)&&typeof fetcher==='function'&&typeof AbortSignal.any==='function'&&typeof AbortSignal.timeout==='function';
 const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)&&x!=='00000000-0000-0000-0000-000000000000';
 const assert=x=>{if(!x)throw Error('observation stopped')};
 let stage=0,owner=null,session=null,factor=null,challenge=null,closed=false;
 const cancellation=new AbortController();
 const guardedFetch=async(url,options)=>{live();assert(typeof AbortSignal.any==='function');const result=await fetcher(url,{...options,signal:AbortSignal.any([cancellation.signal,options.signal])});live();return result};
 const counts={login:0,user:0,challenge:0,verify:0,observe:0};
 const live=()=>assert(!closed&&valid());
 const decode=t=>{try{const parts=t.split('.');if(parts.length!==3||!parts.every(x=>/^[A-Za-z0-9_-]+$/.test(x)))return null;return JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')))}catch{return null}};
 const claims=(t,aal)=>{assert(typeof t==='string'&&t.length<16000);const c=decode(t);assert(c?.iss===issuer&&c.aud==='authenticated'&&c.role==='authenticated'&&c.aal===aal&&c.is_anonymous===false&&uuid(c.sub)&&uuid(c.session_id)&&Number.isFinite(c.exp)&&c.exp*1000>now()+60000);return c};
 const binding=(t,aal)=>{const c=claims(t,aal);assert(c.sub===owner&&c.session_id===session);return c};
 const beta=u=>u?.id===owner&&u?.app_metadata?.mmhvault_auth_kind==='v2_auth_qa'&&u?.app_metadata?.mmhvault_qa_slot==='qa_v2_beta';
 const request=async(url,method,body,t)=>{live();const res=await guardedFetch(url,{method,headers:{apikey:apiKey,...(body===undefined?{}:{'Content-Type':'application/json'}),...(t?{Authorization:'Bearer '+t}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(Math.max(1,Math.min(8000,expiresAt-now())))});live();assert(res?.status===200);const data=await res.json();live();return data};
 const stop=()=>{closed=true;cancellation.abort();owner=session=factor=challenge=null};
 const record=(t,aal)=>({slot:'qa_v2_beta',owner,session,accessToken:t,aal});
 async function loginBeta(){
  live();assert(stage===0&&typeof readLogin==='function');stage=1;let v=null;
  try{v=await readLogin();live();assert(typeof v?.password==='string'&&v.password.length>=12&&v.password.length<=20&&typeof v.captcha==='string'&&v.captcha.length>=20&&v.captcha.length<=2048);counts.login++;const d=await request(base+'/functions/v1/mmh-v2-auth-qa','POST',{action:'login',username:'qa_v2_beta',password:v.password,captcha_token:v.captcha});assert(d?.code==='session'&&uuid(d.user_id));const c=claims(d.access_token,'aal1');assert(c.sub===d.user_id);owner=c.sub;session=c.session_id;const out=record(d.access_token,'aal1');stage=2;return out}catch{stop();throw Error('login unconfirmed')}finally{v=null}
 }
 async function verifiedFactor(t){
  live();assert(stage===2);stage=3;
  try{binding(t,'aal1');counts.user++;const u=await request(issuer+'/user','GET',undefined,t);assert(beta(u)&&Array.isArray(u.factors));const fs=u.factors.filter(x=>x.factor_type==='totp'&&x.status==='verified'&&uuid(x.id));assert(fs.length===1);factor=fs[0].id;stage=4;return {slot:'qa_v2_beta',owner,session,factor,type:'totp',status:'verified'}}catch{stop();throw Error('factor unconfirmed')}
 }
 async function challengeFactor(t,f){
  live();assert(stage===4&&f===factor);stage=5;
  try{binding(t,'aal1');counts.challenge++;const d=await request(issuer+'/factors/'+factor+'/challenge','POST',{},t);assert(uuid(d?.id));challenge=d.id;stage=6;return {id:challenge}}catch{stop();throw Error('challenge unconfirmed')}
 }
 async function verify(t,f,c){
  live();assert(stage===6&&f===factor&&c===challenge&&typeof readCode==='function');stage=7;let code=null;
  try{binding(t,'aal1');code=await readCode();live();assert(typeof code==='string'&&/^\d{6}$/.test(code));counts.verify++;const d=await request(issuer+'/factors/'+factor+'/verify','POST',{challenge_id:challenge,code},t);binding(d.access_token,'aal2');assert(d.access_token!==t&&(!d.user||beta(d.user)));const out=record(d.access_token,'aal2');factor=challenge=null;stage=8;return out}catch{stop();throw Error('verification unconfirmed')}finally{code=null}
 }
 async function observe(input){
  live();assert(stage===8&&input?.owner===owner&&input?.session===session&&input?.expiresAt===expiresAt);stage=9;
  try{binding(input.accessToken,'aal2');counts.observe++;return await createM004SessionObservation({enabled:true,expectedOwner:owner,expectedSession:session,expiresAt,apiKey,fetcher:guardedFetch,now}).run({accessToken:input.accessToken,confirmedLocalLogout:true})}finally{stop()}
 }
 return Object.freeze({isolated:true,loginBeta,verifiedFactor,challenge:challengeFactor,verify,observe,stop,counts:()=>Object.freeze({...counts})});
}
