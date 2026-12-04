// Real Chromium, real pinned SDK, mock Auth only. Every request intercepted.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright-core';
import {buildEnrollmentHtml} from './personal-v2112-gold-enrollment-page.mjs';
const sdk=await readFile(process.env.QA_SDK_FILE);
const sdkIntegrity='sha384-'+createHash('sha384').update(sdk).digest('base64');
const owner='00000000-0000-4000-8000-000000000001',factor='00000000-0000-4000-8000-000000000002',challenge='00000000-0000-4000-8000-000000000003';
const email='qa_gold_v2112@example.com',origin='https://gold-qa.invalid',staging='https://ldivswlhtgmznzwhzsoi.supabase.co';
const assets=new Map([['/enroll.html',{body:buildEnrollmentHtml({owner,key:'sb_publishable_fixture_not_a_real_key_1234',sdkIntegrity}),contentType:'text/html'}],['/qa-assets/supabase-2.57.4.js',{body:sdk,contentType:'text/javascript'}]]);
for(const n of ['gold-enrollment-start.mjs','personal-v2112-gold-enrollment-page.mjs','personal-v2112-gold-mfa-enrollment.mjs'])assets.set('/'+n,{body:await readFile(new URL(n,import.meta.url)),contentType:'text/javascript'});
const browser=await chromium.launch({executablePath:process.env.QA_CHROME,headless:true,args:['--no-sandbox','--disable-background-networking']});
let unexpected=0,passed=0;
const check=(v,name)=>{assert.ok(v,name);passed++;};
try{
 for(const scenario of ['complete','wrong-owner','existing-factor','missing-sdk']){
  const context=await browser.newContext({serviceWorkers:'block'});
  const page=await context.newPage();
  let enrolled=false,verified=false,signedOut=0,login=0,enrollCalls=0,verifyCalls=0;
  const now=Math.floor(Date.now()/1000),actualOwner=scenario==='wrong-owner'?challenge:owner;
  const user=()=>({id:actualOwner,email,aud:'authenticated',role:'authenticated',is_anonymous:false,app_metadata:{provider:'email',providers:['email']},user_metadata:{},created_at:new Date().toISOString(),factors:enrolled||scenario==='existing-factor'?[{id:factor,factor_type:'totp',friendly_name:'MMHVAULT Gold QA',status:verified||scenario==='existing-factor'?'verified':'unverified',created_at:new Date().toISOString(),updated_at:new Date().toISOString()}]:[]});
  const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
  const token=()=>b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:actualOwner,iss:staging+'/auth/v1',aud:'authenticated',role:'authenticated',exp:now+600,iat:now,aal:verified?'aal2':'aal1',amr:[{method:'password',timestamp:now}],session_id:challenge,is_anonymous:false})+'.fixture';
  const session=()=>({access_token:token(),token_type:'bearer',expires_in:600,refresh_token:'synthetic-refresh-not-real',user:user()});
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),m=req.method();
   if(u.origin===origin&&m==='GET'&&assets.has(u.pathname)){
    if(scenario==='missing-sdk'&&u.pathname.endsWith('supabase-2.57.4.js'))return route.fulfill({status:404,body:''});
    return route.fulfill({status:200,...assets.get(u.pathname)});
   }
   if(u.origin===origin&&u.pathname==='/favicon.ico')return route.fulfill({status:204});
   const cors={'access-control-allow-origin':origin,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-expose-headers':'*','cache-control':'no-store'};
   if(u.origin===staging){
    const p=u.pathname+u.search;
    const allowed=['/auth/v1/token?grant_type=password','/auth/v1/user','/auth/v1/factors','/auth/v1/factors/'+factor+'/challenge','/auth/v1/factors/'+factor+'/verify','/auth/v1/logout?scope=local'];
    if(m==='OPTIONS'&&allowed.includes(p))return route.fulfill({status:204,headers:cors});
    let data;
    if(m==='POST'&&p===allowed[0]){const b=req.postDataJSON();assert.equal(b.email,email);assert.equal(b.password,'fixture-not-a-password');login++;data=session();}
    else if(m==='GET'&&p===allowed[1])data=user();
    else if(m==='GET'&&p===allowed[2])data={all:user().factors,totp:user().factors};
    else if(m==='POST'&&p===allowed[2]){enrollCalls++;enrolled=true;data={id:factor,type:'totp',totp:{qr_code:'<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30"/></svg>',secret:'fixture-not-a-secret',uri:'otpauth://totp/fixture'}};}
    else if(m==='POST'&&p===allowed[3])data={id:challenge,type:'totp',expires_at:now+300};
    else if(m==='POST'&&p===allowed[4]){verifyCalls++;const b=req.postDataJSON();assert.equal(b.code,'123456');assert.equal(b.challenge_id,challenge);verified=true;data=session();}
    else if(m==='POST'&&p===allowed[5]){signedOut++;return route.fulfill({status:204,headers:cors});}
    if(data!==undefined)return route.fulfill({status:200,headers:cors,contentType:'application/json',body:JSON.stringify(data)});
   }
   unexpected++;return route.abort('blockedbyclient');
  });
  await page.goto(origin+'/enroll.html');
  if(scenario==='missing-sdk'){
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('unavailable'));
   check(await page.locator('#submit').isDisabled(),'SDK failure blocks submit');
   check(login===0,'no auth on SDK failure');
  }else{
   await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Dedicated Auth-Staging'));
   await page.locator('#password').fill('fixture-not-a-password');
   await page.locator('#submit').click();
   if(scenario==='complete'){
    await page.locator('#qr').waitFor({state:'visible'});
    check(await page.locator('#password').inputValue()==='','password cleared');
    check((await page.locator('#qr').getAttribute('src')).startsWith('data:image/svg+xml'),'private image');
    await page.locator('#code').fill('123456');
    await page.locator('#confirm').click();
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('App access remains closed'));
    check(enrollCalls===1&&verifyCalls===1&&signedOut===1,'one enrollment verification signout');
    check(await page.locator('#code').inputValue()==='','OTP cleared');
    check(await page.locator('#qr').isHidden(),'QR removed');
    check(await page.locator('#qr').getAttribute('src')===null,'QR source cleared');
   }else{
    await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Enrollment stopped'));
    check(enrollCalls===0&&verifyCalls===0,'wrong identity/existing factor denied');
    check(await page.locator('#qr').isHidden(),'QR absent');
   }
   check(login===1,'one synthetic login');
   check(await page.evaluate(()=>Object.keys(localStorage).length===0&&Object.keys(sessionStorage).length===0),'no session persistence');
  }
  await context.close();
 }
 check(unexpected===0,'zero unexpected browser requests');
 console.log(JSON.stringify({passed,unexpected,scope:'actual Chromium + pinned SDK; mocked Auth only; NO real network, NO real login',sdkIntegrity}));
}finally{await browser.close();}
