import {createNativeNoticeConnection} from './admin-native-notice-connection-v0126.mjs';
async function runTests(create){
 const actor="00000000-0000-4000-8000-000000000001",session="00000000-0000-4000-8000-000000000002",id="00000000-0000-4000-8000-000000000003",other="00000000-0000-4000-8000-000000000004";
 const row={publicationId:id,status:"published",recipientCount:2,category:"updates",confirmedStep:2,requiredSteps:2,eventAt:"2026-12-08T00:00:00.000Z"};
 const page=(records=[],more=false)=>({state:"available",records,more});let calls=0,mutations=0,clock=1000,sid=session,invalidator,reply=page([row]),duringRead=null;
 const deps={enabled:true,scope:{mode:"isolated-staging-review",actorId:actor,expires:2000},readVerifiedSession:async()=>({actorId:actor,sessionId:sid,accessToken:"fixture.fixture.fixture"}),isHostCurrent:()=>true,subscribeInvalidation:f=>{invalidator=f;return()=>{}},createDurablePublicationClient:()=>({request:async()=>{mutations++;throw Error("no writes")},lock(){},state:()=>({})}),policy:{normalize:x=>x},journal:{runExclusive(){throw Error("no journal changes")}},transport:async()=>{mutations++;throw Error("no transport")},readDirectoryFromServer:async()=>({complete:true,rows:[{id:other,label:"Fixture"}]}),readHistoryFromServer:async()=>{calls++;duringRead?.();return reply},newId:()=>id,now:()=>clock,makeAbortController:()=>({signal:{aborted:false},abort(){this.signal.aborted=true}}),schedule:()=>1,unschedule:()=>{}};
 const tests=[];const check=(name,pass)=>tests.push({name,pass:pass===true});
 const closed=await create({...deps,enabled:false});check("default closed",closed.enabled===false&&calls===0);
 let c=await create(deps);check("fixture connection",c.enabled===true);
 check("directory preserved",(await c.readDirectory()).length===1);
 check("valid history",(await c.readHistory({limit:20})).records.length===1);
 const found=await c.inspectHistory({publicationId:id});check("terminal record",found.state==="terminal_record"&&found.record.status==="published"&&!found.mayRetry&&!found.mayAcknowledge);
 const missing=await c.inspectHistory({publicationId:other});check("missing never authorizes retry",missing.state==="not_in_page"&&!missing.mayRetry&&!missing.mayAcknowledge);
 reply=page();check("empty compatibility",(await c.readHistory({limit:20})).state==="available");
 check("empty is not proof of failure",(await c.inspectHistory({publicationId:id})).state==="not_in_page");
 reply=page([{...row,recipientEmail:"fixture@example.invalid"}]);check("reject extra private field",(await c.inspectHistory({publicationId:id})).state==="unavailable");
 reply=page([row,row]);check("reject duplicate",(await c.inspectHistory({publicationId:id})).state==="unavailable");
 reply=page([row]);duringRead=()=>{sid=other};check("session change rejects response",(await c.inspectHistory({publicationId:id})).state==="unavailable");
 sid=session;duringRead=null;c=await create(deps);duringRead=()=>invalidator();check("invalidation rejects response",(await c.inspectHistory({publicationId:id})).state==="unavailable");
 duringRead=null;c=await create(deps);clock=2000;const before=calls;check("expiry no request",(await c.inspectHistory({publicationId:id})).state==="unavailable"&&calls===before);
 check("no mutations",mutations===0);return tests;
}
const results=await runTests(createNativeNoticeConnection);for(const x of results)console.log((x.pass?'PASS ':'FAIL ')+x.name);if(results.some(x=>!x.pass))throw Error('Regression');
