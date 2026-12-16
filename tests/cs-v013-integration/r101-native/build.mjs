// Isolated branch build only; never touch a live endpoint, auth, or database.
// A successful preview exports only public dependency metadata and synthetic test evidence.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const branch='guest-support-r94-browser-preview';
if(process.env.CONTEXT!=='branch-deploy'||process.env.BRANCH!==branch||process.env.SITE_ID!=='8008d8b7-28a9-4047-8823-60aaaacb90f3')throw Error('R101 wrong build scope');
if(process.versions.node.split('.')[0]!=='22')throw Error('R101 expected Node 22');
const source=dirname(fileURLToPath(import.meta.url));
const temp=mkdtempSync(join(tmpdir(),'mmh-r101-'));
const home=join(temp,'home'),work=join(temp,'work');mkdirSync(home);mkdirSync(work);
const userConfig=join(home,'user.npmrc'),globalConfig=join(home,'global.npmrc');writeFileSync(userConfig,'');writeFileSync(globalConfig,'');
const env={PATH:process.env.PATH||'/usr/local/bin:/usr/bin:/bin',HOME:home,TMPDIR:temp,CI:'true',npm_config_registry:'https://registry.npmjs.org/',npm_config_userconfig:userConfig,npm_config_globalconfig:globalConfig,npm_config_cache:join(temp,'cache'),npm_config_fetch_retries:'0',npm_config_fetch_timeout:'30000',SHARP_IGNORE_GLOBAL_LIBVIPS:'1'};
function run(cmd,args,label){const r=spawnSync(cmd,args,{cwd:work,env,stdio:['ignore','pipe','pipe'],encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});if(r.status!==0)throw Error('R101 '+label+' failed');console.log('R101 '+label+' passed');return r.stdout}
try{
 for(const p of ['package.json','runtime','tests'])cpSync(join(source,p),join(work,p),{recursive:true});
 run('npm',['install','--package-lock-only','--ignore-scripts','--include=optional','--no-audit','--no-fund'],'registry lock generation');
 const raw=readFileSync(join(work,'package-lock.json'),'utf8'),lock=JSON.parse(raw);
 if(lock.lockfileVersion!==3||lock.packages?.['node_modules/sharp']?.version!=='0.35.6'||lock.packages?.['node_modules/@img/sharp-linux-x64']?.version!=='0.35.6')throw Error('R101 unexpected lock');
 for(const [k,v] of Object.entries(lock.packages)){if(k&&(!v.resolved?.startsWith('https://registry.npmjs.org/')||!/^sha512-/.test(v.integrity||'')))throw Error('R101 unexpected lock source')}
 run('npm',['ci','--ignore-scripts','--include=optional','--no-audit','--no-fund'],'locked install');
 const audit=JSON.parse(run('npm',['audit','--omit=dev','--audit-level=low','--json'],'dependency audit'));
 if(audit.metadata?.vulnerabilities?.total!==0)throw Error('R101 advisory result not clean');
 run(process.execPath,['tests/r100-native-image.mjs'],'native image fixtures');
 const versions=JSON.parse(run(process.execPath,['--input-type=module','-e',"import sharp from 'sharp'; console.log(JSON.stringify({sharp:sharp.versions.sharp,vips:sharp.versions.vips}))"],'native versions'));
 const output=join(source,'../admin-netlify/public/r101-native');mkdirSync(output,{recursive:true});
 writeFileSync(join(output,'package-lock.json'),raw);
 writeFileSync(join(output,'result.json'),JSON.stringify({status:'passed',scope:'synthetic native build only',commit:process.env.COMMIT_REF||null,node:process.versions.node,platform:process.platform,arch:process.arch,versions,auditVulnerabilities:0,lockSha256:createHash('sha256').update(raw).digest('hex')},null,2)+'\n');
}finally{rmSync(temp,{recursive:true,force:true})}
