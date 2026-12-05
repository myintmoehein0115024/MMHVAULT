// Local workerd only. No account credentials, remote bindings or deployment.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {Miniflare} from 'miniflare';
const token=randomBytes(32).toString('hex'),now=Date.now();
const bindings={MARKET_QA_ENABLED:'1',MARKET_QA_START_MS:String(now-1000),MARKET_QA_UNTIL_MS:String(now+120000),MARKET_QA_TOKEN_SHA256:createHash('sha256').update(token).digest('hex'),MARKET_PUBLIC_ENABLED:'0',MARKET_REFRESH_ENABLED:'0',MARKET_CRON_TEST_ENABLED:'0',MARKET_TRIGGER_PROBE_ENABLED:'0'};
const paths=['qa/personal-v2112-landing-board-durable-worker.mjs','qa/personal-v2112-landing-board-durable-store.mjs','landing-assets/public-market-board-service-v2112.mjs','landing-assets/public-market-board-v2112.mjs','js/mmhvault-shared-market-display-v2112.mjs'];
const modules=paths.map(path=>({type:'ESModule',path,contents:readFileSync(path,'utf8')}));
const options={modules,compatibilityDate:'2026-05-01',host:'127.0.0.1',port:0,cf:false,bindings,durableObjects:{PUBLIC_MARKET:{className:'PublicMarketSnapshot',useSQLite:true}},outboundService:()=>new Response('External fetch prohibited',{status:403})};
const mf=new Miniflare(options);
let passed=0;const check=(x,msg)=>{assert.ok(x,msg);passed++};
const url='https://qa.invalid/__mmh-landing-board-qa';
const send=(t=token,u=url,method='POST')=>mf.dispatchFetch(u,{method,headers:{'X-MMH-QA-Token':t}});
try{
 check((await send('0'.repeat(64))).status===404,'wrong token');
 check((await send(token,url,'GET')).status===404,'method');
 check((await send(token,'https://qa.invalid/v1/public-market-board')).status===404,'public route closed');
 const rs=await Promise.all([send(),send()]);
 const statuses=rs.map(r=>r.status).sort();
 assert.deepEqual(statuses,[200,409],JSON.stringify(await Promise.all(rs.map(r=>r.clone().json().catch(()=>null)))));
 passed++;
 const result=await rs.find(r=>r.status===200).json();
 check(result.pass===true&&result.syntheticOnly===true,'synthetic result');
 check(result.mockProviderCalls===2&&result.realProviderCalls===0,'source limits');
 check(result.consumerReads===2&&result.concurrentRefreshes===8,'shared data and concurrency');
 check(result.cacheCleanup===true&&result.oneShotMarkerRetained===true,'SQLite cleanup and replay marker');
 check((await send()).status===409,'repeat denied');
 console.log(JSON.stringify({passed,localWorkerd:true,sqliteDurableObject:true,realProviderCalls:0,remoteCloudflare:false}));
}finally{await mf.dispose()}
