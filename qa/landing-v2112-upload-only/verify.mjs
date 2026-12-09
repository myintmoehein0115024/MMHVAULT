// Offline preflight only. Never invokes Wrangler, provider APIs, or Cloudflare.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const cfgBytes=readFileSync(new URL('./wrangler.json',import.meta.url));
const sourcePath=new URL('../personal-v2112-delivery-worker-bundle.mjs',import.meta.url);
const source=readFileSync(sourcePath),cfg=JSON.parse(cfgBytes);
let passed=0;
function check(x,m){assert.ok(x,m);passed++}
check(blob(cfgBytes)==='d246b6476d5b890026a2e9bf268286e58f93dc8b','exact closed config');
check(blob(source)==='201666bb8767815761da8d16fc1b26c476938272','exact approved bundle');
check(cfg.name==='mmhvault-landing-v2112-isolated'&&cfg.main==='../personal-v2112-delivery-worker-bundle.mjs','existing worker and entry only');
check(cfg.compatibility_date==='2026-05-01'&&cfg.compatibility_flags.length===0,'historical compatibility retained');
check(cfg.workers_dev===false&&cfg.preview_urls===false&&cfg.routes.length===0&&cfg.triggers.crons.length===0,'no ingress or schedule');
check(cfg.no_bundle===true&&cfg.find_additional_modules===false,'no extra module discovery');
check(cfg.keep_vars===false&&Object.keys(cfg.vars).length===18&&Object.values(cfg.vars).every(v=>v==='0'),'all plain-text gates and budgets closed');
check(JSON.stringify(cfg.durable_objects.bindings)===JSON.stringify([{name:'PUBLIC_MARKET',class_name:'PublicMarketSnapshot'}]),'only existing self-bound class');
check(!('migrations' in cfg)&&!('exports' in cfg)&&!('assets' in cfg)&&!('services' in cfg),'no resource lifecycle operation');
check(cfg.observability.enabled===false&&cfg.logpush===false,'logs disabled');
check(!/^\s*import\s/m.test(source.toString('utf8')),'standalone bundle');
check(spawnSync(process.execPath,['--check',fileURLToPath(sourcePath)],{stdio:'pipe'}).status===0,'syntax');
console.log(JSON.stringify({uploadPreflightChecks:passed,remoteRequests:0,configBlob:blob(cfgBytes),sourceBlob:blob(source),scope:'offline checks only; Wrangler schema/remote retention not tested'}));
