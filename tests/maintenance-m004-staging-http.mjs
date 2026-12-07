import assert from 'node:assert/strict';
import {createM004HttpHandler} from '../js/mmhvault-nested-staging-http-m004.mjs';
async function runHttpTests(create,assert){
 const p="abcdefghijklmnopqrst",origin="https://staging.example.com",base="https://"+p+".supabase.co/functions/v1/mmhvault-m004-staging",op="00000000-0000-4000-8000-000000000001";
 let calls=[],reads=0,n=0;
 const ok=(v,m)=>{assert(v,m);n++};
 const dispatch=async x=>{calls.push(x);return {status:200,body:{route:x.route}}};
 const d=create({enabled:true,expectedProject:p,previewOrigin:origin,dispatch,decode:bytes=>String.fromCharCode(...bytes)});
 function req(suffix="/snapshot",method="GET",headers={},body=null){
  const h={origin,authorization:"Bearer a.b.c",...headers};
  return {url:base+suffix,method,headers:{get:k=>h[k]??null},body:body===null?null:{getReader(){let once=false;return {read:async()=>{reads++;if(once)return {done:true};once=true;return {done:false,value:typeof body==="string"?Uint8Array.from([...body].map(x=>x.charCodeAt(0))):body}},cancel:async()=>{},releaseLock:()=>{}}}}};
 }
 ok((await create()(req())).status===503,"default closed");
 ok((await d(req("/snapshot","GET",{origin:"https://other.example.com"}))).status===403,"origin denied");
 ok((await d({...req(),url:"https://wrong.example.com/snapshot"})).status===404,"wrong endpoint");
 ok((await d(req("/snapshot","GET",{authorization:"Bearer sb_secret_fake"}))).status===401,"API key not JWT");
 ok((await d(req("/snapshot","GET",{authorization:null}))).status===401,"missing auth");
 ok((await d(req("/manage","GET"))).status===405,"wrong method");
 ok(calls.length===0&&reads===0,"invalid requests no dispatch");
 let r=await d(req());ok(r.status===200&&r.headers["cache-control"]==="no-store"&&r.headers["access-control-allow-origin"]===origin,"snapshot");
 ok(calls[0].token==="a.b.c"&&calls[0].body===undefined,"snapshot envelope");
 r=await d(req("/receipt?operationId="+op));ok(r.status===200&&calls.at(-1).body.operationId===op,"receipt path");
 r=await d(req("/receipts?after=&limit=8"));ok(r.status===200&&calls.at(-1).body.after===null&&calls.at(-1).body.limit===8,"pagination");
 ok((await d(req("/receipt?operationId="+op+"&owner=other"))).status===404,"no extra query owner");
 ok((await d(req("/receipts?after=&limit=9"))).status===404,"bounded pagination");
 ok((await d(req("/snapshot","OPTIONS",{"access-control-request-method":"GET","access-control-request-headers":"authorization, apikey"}))).status===204,"preflight");
 ok((await d(req("/snapshot","OPTIONS",{"access-control-request-method":"GET","access-control-request-headers":"x-owner"}))).status===403,"unknown header preflight");
 ok((await d(req("/manage","POST",{"content-type":"text/plain"},"{}"))).status===415,"JSON required");
 ok((await d(req("/manage","POST",{"content-type":"application/json","content-length":"100001"},"{}"))).status===413,"declared size cap");
 ok(reads===0,"invalid body metadata not read");
 ok((await d(req("/manage","POST",{"content-type":"application/json"},new Uint8Array(100001)))).status===413,"stream size cap");
 ok((await d(req("/manage","POST",{"content-type":"application/json"},"{"))).status===400,"invalid JSON");
 ok((await d(req("/manage","POST",{"content-type":"application/json"},"[]"))).status===400,"array body denied");
 ok((await d(req("/manage","POST",{"content-type":"application/json"},'{"a":1}'))).status===200&&calls.at(-1).body.a===1,"valid parsed request");
 ok((await d(req("/snapshot","GET",{},"{}"))).status===400,"GET body denied");
 const failure=create({enabled:true,expectedProject:p,previewOrigin:origin,dispatch:async()=>{throw Error("internal detail")}});
 r=await failure(req());ok(r.status===503&&r.body.error==="unavailable","generic failure");
 return n;
}
console.log('PASS: '+await runHttpTests(createM004HttpHandler,(v,m)=>assert.ok(v,m))+' M004 HTTP adapter fixture assertions');
