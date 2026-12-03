// QA-only browser transport probe. Reads the empty public data branch once.
// No ECB, Gold, auth, live website navigation, or repository writes.
'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const origin='https://mmhvault.com',pageURL=origin+'/__mmh_public_data_probe__';
const endpoint='https://raw.githubusercontent.com/myintmoehein0115024/MMHVAULT/personal-market-data-v2112/reference-state.json';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const ctx=await browser.newContext({serviceWorkers:'block'});
  let hits=0;const unexpected=[];
  await ctx.route('**/*',async route=>{
   const req=route.request(),url=req.url();
   if(url===pageURL&&req.isNavigationRequest())return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><meta charset=utf-8><title>Isolated transport probe</title>'});
   if(url===endpoint&&req.method()==='GET'&&hits===0){
    hits++;const headers=await req.allHeaders();
    assert.ok(!headers.authorization&&!headers.cookie,'no credentials');
    return route.continue();
   }
   unexpected.push(url);return route.abort();
  });
  const page=await ctx.newPage();let response=null;
  page.on('response',r=>{if(r.url()===endpoint)response=r});
  await page.goto(pageURL,{waitUntil:'load'});
  const result=await page.evaluate(async endpoint=>{
   const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
   try{
    const r=await fetch(endpoint,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ctl.signal});
    if(!r.ok||r.type!=='cors'||!r.body?.getReader)throw Error('public transport response rejected');
    const reader=r.body.getReader(),parts=[];let size=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)throw Error('response too large');parts.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
    const bytes=new Uint8Array(size);let n=0;for(const x of parts){bytes.set(x,n);n+=x.byteLength}
    return {status:r.status,type:r.type,contentType:r.headers.get('content-type'),cacheControl:r.headers.get('cache-control'),state:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};
   }finally{clearTimeout(timer)}
  },endpoint);
  assert.equal(hits,1);assert.deepEqual(unexpected,[]);
  assert.equal(result.status,200);assert.equal(result.type,'cors');
  assert.deepEqual(result.state,{version:1,day:'2020-01-06',snapshot:null});
  const headers=await response.allHeaders();
  assert.ok(['*',origin].includes(headers['access-control-allow-origin']));
  console.log('PUBLIC_TRANSPORT_QA',JSON.stringify({requests:hits,status:result.status,cors:headers['access-control-allow-origin'],contentType:result.contentType,cacheControl:result.cacheControl,snapshotEmpty:true,providerRequests:0}));
  await ctx.close();
 }finally{await browser.close()}
})().catch(e=>{console.error('PUBLIC_TRANSPORT_QA_FAILED',e.name,e.message);process.exitCode=1});
