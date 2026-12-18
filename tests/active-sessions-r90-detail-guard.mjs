import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(process.argv[2]||'js/mmhvault-n10-a7-83-security-center.js','utf8');
let fn=source.slice(source.indexOf('async function resolveLocalDetailCountry('),source.indexOf('function openDetails(row)'));
assert(fn.includes('await import('));
fn=fn.replace("await import('./mmhvault-session-country-r90.mjs')",'await getModule()');
const run=Function('getModule',`
let detailCountryTicket=1,version=4,owner='synthetic-a',loaded=true,selected={session_ip:'8.8.8.8'},rows=[selected],dialog={open:true},detailCountryPending=true,detailLocalCountry=null,rendered=0,shown=true;
const visible=()=>shown,countryCodes=new Set(['US']),renderDetails=()=>{rendered++};
`+fn+`
return {begin:()=>resolveLocalDetailCountry(selected,1,4,'synthetic-a'),state:()=>({detailLocalCountry,detailCountryPending,rendered}),
 invalidate(mode){if(mode==='ticket')detailCountryTicket++;if(mode==='version')version++;if(mode==='owner')owner='synthetic-b';if(mode==='row')selected={session_ip:'1.1.1.1'};if(mode==='hidden')shown=false;if(mode==='closed')dialog.open=false;if(mode==='rows')rows=[];if(mode==='unloaded')loaded=false;}};
`);
for(const mode of ['valid','ticket','version','owner','row','hidden','closed','rows','unloaded']){
 let release;
 const result=new Promise(r=>{release=r});
 const env=run(async()=>({lookupCountry:()=>result}));
 const p=env.begin();if(mode!=='valid')env.invalidate(mode);release('US');await p;
 const state=env.state();assert.deepEqual(state,mode==='valid'?{detailLocalCountry:'US',detailCountryPending:false,rendered:1}:{detailLocalCountry:null,detailCountryPending:true,rendered:0});
}
assert(source.includes('const countryLookupReleaseVerified=false;')&&source.includes('const historySourceVerified=false;'));
console.log('PASS actual detail completion guard: account, dialog, page, row, version, ticket and load invalidation');
