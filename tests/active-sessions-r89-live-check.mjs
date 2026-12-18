// R89: opt-in, read-only live acceptance against the isolated Auth-Staging project.
// Inputs are short-lived synthetic account tokens from an approved secure channel.
// Never run this file against production or print credentials or returned rows.
import { strict as assert } from 'node:assert';
const HOST = 'https://ldivswlhtgmznzwhzsoi.supabase.co';
const DEADLINE = Date.parse('2026-12-19T00:00:00Z');
const RPC = HOST + '/rest/v1/rpc/mmh_r55_list_login_devices';
const ENDPOINT = HOST + '/functions/v1/mmh-r89-session-country-qa';
const KEY = process.env.MMH_QA_ANON_KEY;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const FIELDS = ['current_device','device_os','browser','signed_in_at','last_refresh_at','session_ip'];
const EXTRA = ['country_code','country_source'];
let budget = 18, passed = 0, missing = 0;
const check = (truth, code) => { if (!truth) throw Error(code); };
function claims(token) {
  check(typeof token === 'string' && token.length <= 8192 && JWT.test(token), 'BAD_TOKEN_FORMAT');
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); }
  catch { throw Error('BAD_TOKEN_PAYLOAD'); }
}
function input(name, aal, expired = false) {
  const token = process.env['MMH_QA_'+name+'_TOKEN'];
  const id = process.env['MMH_QA_'+name+'_ID'];
  const c = claims(token);
  const email=process.env['MMH_QA_'+name+'_EMAIL'];
  check(typeof email==='string'&&/^mmh-r[0-9]+-[a-z0-9-]+@(?:example\.invalid|example\.com)$/i.test(email)&&c.email===email,'NOT_SYNTHETIC_FIXTURE');
  check(UUID.test(id) && c.sub === id && c.iss === HOST+'/auth/v1' && c.role === 'authenticated' &&
        c.aal === aal && UUID.test(c.session_id) && Number.isFinite(c.exp), 'BAD_FIXTURE_SCOPE');
  check(expired ? c.exp <= Date.now()/1000 : c.exp > Date.now()/1000+30, 'BAD_FIXTURE_EXPIRY');
  return {token,id,email,session:c.session_id};
}
async function request(url,{fixture,method='POST',body,anonymous=false}={}) {
  check(Date.now()<DEADLINE,'QA_WINDOW_CLOSED');
  check(budget-- > 0,'REQUEST_BUDGET_EXHAUSTED');
  check([RPC,ENDPOINT,HOST+'/auth/v1/user',ENDPOINT+'?ip=192.0.2.1'].includes(url),'URL_DENIED');
  const headers = {apikey:KEY, 'Cache-Control':'no-store'};
  if(!anonymous) headers.Authorization = 'Bearer '+fixture.token;
  if(body !== undefined) headers['Content-Type']='application/json';
  const res = await fetch(url,{method,headers,body,redirect:'error',signal:AbortSignal.timeout(25000)});
  const reader=res.body?.getReader();let bytes=0,chunks=[];
  if(reader)try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;check(bytes<=1048576,'RESPONSE_TOO_LARGE');chunks.push(Buffer.from(part.value));}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  let data=null;try{data=JSON.parse(Buffer.concat(chunks,bytes).toString('utf8'));}catch{}
  return {status:res.status,data,cache:res.headers.get('cache-control')||''};
}
function report(name){passed++;console.log('PASS '+name);}
function incomplete(name){missing++;console.log('PENDING '+name);}
function rows(data){
  check(Array.isArray(data)&&data.filter(r=>r?.current_device===true).length===1,'INVALID_RPC_LIST');
  check(data.every(r=>r&&typeof r.current_device==='boolean'&&typeof r.device_os==='string'&&typeof r.browser==='string'&&
    (r.session_ip===null||typeof r.session_ip==='string'&&r.session_ip.length<=45)),'INVALID_RPC_ROW');
  return data;
}
function canonical(data){return data.map(r=>JSON.stringify(FIELDS.map(k=>r[k]))).sort();}
function denied(response,field='ACCESS_DENIED'){
  check([401,403].includes(response.status),'EXPECTED_DENIAL');
  check(response.data?.data==null,'DENIAL_RETURNED_ROWS');
  if(response.status===403) check(response.data?.error?.code===field||response.data?.code==='42501','DENIAL_CODE');
}
async function verifiedUser(fixture){
  const r=await request(HOST+'/auth/v1/user',{fixture,method:'GET'});
  check(r.status===200&&r.data?.id===fixture.id&&r.data?.role==='authenticated'&&r.data?.is_anonymous!==true,'USER_VERIFICATION_FAILED');
  // Synthetic accounts must be identified by an independently approved test
  // fixture manifest; additionally require a reserved, non-deliverable email.
  check(r.data.email===fixture.email,'NOT_SYNTHETIC_FIXTURE');
}
async function authorized(name,fixture,expectedCountry){
  const rpc=await request(RPC,{fixture,body:'{}'});
  check(rpc.status===200,'RPC_NOT_AUTHORIZED');
  const baseline=rows(rpc.data);
  const res=await request(ENDPOINT,{fixture});
  check(res.status===200&&res.data?.error===null&&res.data?.country_is_estimate===true,'COUNTRY_API_FAILED');
  check(/(?:^|,|\s)no-store(?:,|\s|$)/i.test(res.cache),'CACHE_NOT_DISABLED');
  check(res.data.attribution==='IP Geolocation by DB-IP'&&res.data.attribution_url==='https://db-ip.com/','ATTRIBUTION_MISSING');
  const list=rows(res.data.data);
  check(list.every(r=>Object.keys(r).length===FIELDS.length+EXTRA.length&&Object.keys(r).every(k=>FIELDS.includes(k)||EXTRA.includes(k))&&
    ((r.country_code===null&&r.country_source===null)||(r.session_ip&&/^[A-Z]{2}$/.test(r.country_code)&&r.country_source==='db-ip-country-lite'))),'BAD_RESPONSE_FIELDS');
  // The recorded refresh timestamp may advance between requests. Match every
  // other authoritative field, including the exact recorded session IP.
  assert.deepEqual(canonical(list.map(r=>({...r,last_refresh_at:null}))),canonical(baseline.map(r=>({...r,last_refresh_at:null}))), 'RPC_ENDPOINT_DIFFERENCE');
  if(expectedCountry) check(list.some(r=>r.country_code===expectedCountry),'EXPECTED_COUNTRY_MISSING');
  // At least one real resolved country is required to call the hosted join verified.
  check(list.some(r=>r.country_code&&r.country_source==='db-ip-country-lite'),'COUNTRY_JOIN_NOT_PROVEN');
  report(name);
}
async function main(){
  check(process.env.MMH_R89_LIVE_APPROVED==='yes'&&Date.now()<DEADLINE,'EXPLICIT_QA_WINDOW_REQUIRED');
  check(typeof KEY==='string'&&KEY.length<8192,'PUBLIC_KEY_REQUIRED');
  if(JWT.test(KEY))check(claims(KEY).role==='anon','SERVICE_KEY_FORBIDDEN');
  else check(/^sb_publishable_[A-Za-z0-9_-]+$/.test(KEY),'SERVICE_KEY_FORBIDDEN');
  const a=input('A','aal1'),b1=input('B1','aal1'),b2=input('B2','aal2');
  const c=process.env.MMH_QA_C_TOKEN?input('C','aal1'):null;
  const expired=process.env.MMH_QA_EXPIRED_TOKEN?input('EXPIRED','aal1',true):null;
  check(a.id!==b1.id&&b1.id===b2.id&&(!c||c.id!==a.id&&c.id!==b1.id)&&(!expired||expired.id===a.id),'FIXTURE_ID_MISMATCH');
  for(const f of [a,b1,b2,...(c?[c]:[])])await verifiedUser(f);
  report('verified staging synthetic identities');
  denied(await request(ENDPOINT,{anonymous:true}));report('anonymous denied');
  if(expired){denied(await request(ENDPOINT,{fixture:expired}));report('expired JWT denied')}else incomplete('expired signed JWT fixture');
  if(c){denied(await request(ENDPOINT,{fixture:c}));report('non-allowlisted synthetic user denied')}else incomplete('independent non-allowlisted synthetic fixture');
  const mfa=await request(RPC,{fixture:b1,body:'{}'});denied(mfa);
  denied(await request(ENDPOINT,{fixture:b1}));report('enrolled AAL1 denied by both paths');
  const malformed=await request(ENDPOINT+'?ip=192.0.2.1',{fixture:a});
  check(malformed.status===405&&malformed.data?.data==null,'ARBITRARY_IP_NOT_REJECTED');report('arbitrary IP parameter rejected');
  const body=await request(ENDPOINT,{fixture:a,body:'{"session_id":"00000000-0000-0000-0000-000000000000"}'});
  check(body.status===405&&body.data?.data==null,'ARBITRARY_BODY_NOT_REJECTED');report('arbitrary body rejected');
  await authorized('AAL1 eligible own list and hosted country',a,process.env.MMH_QA_A_COUNTRY);
  await authorized('AAL2 own list and hosted country',b2,process.env.MMH_QA_B_COUNTRY);
  console.log('R89 live checks passed: '+passed+'; pending: '+missing+'; remaining requests: '+budget+'; administrative cleanup must be verified separately');
  if(missing)process.exitCode=2;
}
if(process.argv.includes('--describe')) {
  console.log('R89 staging-only real HTTPS acceptance runner (no network in describe mode).');
  console.log('Requires explicitly approved temporary endpoint, two synthetic fixture identities, AAL1/AAL2 tokens and public project key via environment. Expired and independent non-allowlisted fixtures are optional inputs; their absence makes the result partial.');
  console.log('No accounts, tokens, functions or fixtures are created/deleted by this runner; cleanup is a separate administrative step.');
} else main().catch(e=>{console.error('R89 live acceptance stopped: '+(/^[A-Z][A-Z_]+$/.test(e?.message||'')?e.message:'CHECK_FAILED'));process.exitCode=1});
