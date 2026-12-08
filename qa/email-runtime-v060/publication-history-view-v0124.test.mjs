import {projectPublicationHistory} from './publication-history-view-v0124.mjs';
function runTests(project){
 const row={publicationId:'00000000-0000-4000-8000-000000000002',status:'published',recipientCount:2,category:'updates',confirmedStep:2,requiredSteps:2,eventAt:'2026-12-08T00:00:00.000Z'},cancel={...row,publicationId:'00000000-0000-4000-8000-000000000001',status:'cancelled',category:null,confirmedStep:1};
 const resp=(records,more=false)=>({state:'available',records,more});
 const bad=(r,limit=20)=>project(r,limit).state==='unavailable';
 const tests=[
 ['empty is not outage',()=>project(resp([]),20).state==='empty'],
 ['outage is not empty',()=>bad({state:'unavailable',records:[],more:false})],
 ['rejected',()=>bad({status:'rejected'})],
 ['terminal rows',()=>project(resp([row,cancel]),20).records.length===2],
 ['valid page',()=>project(resp([row],true),1).more===true],
 ['short page with more',()=>bad(resp([row],true),2)],
 ['empty more',()=>bad(resp([],true))],
 ['over limit',()=>bad(resp([row,cancel]),1)],
 ['invalid limit',()=>[0,21,1.5,'2'].every(l=>bad(resp([]),l))],
 ['duplicate',()=>bad(resp([row,row]))],
 ['same-millisecond order preserved',()=>project(resp([cancel,row]),20).records[0].publicationId===cancel.publicationId],
 ['time ordering',()=>bad(resp([{...row,eventAt:'2026-12-07T00:00:00.000Z'},cancel]))],
 ['nonterminal',()=>bad(resp([{...row,status:'pending'}]))],
 ['published step',()=>bad(resp([{...row,confirmedStep:1}]))],
 ['cancelled step',()=>bad(resp([{...cancel,confirmedStep:2}]))],
 ['cancel category',()=>bad(resp([{...cancel,category:'updates'}]))],
 ['invalid category',()=>bad(resp([{...row,category:'other'}]))],
 ['count bounds',()=>[0,101,1.1,'2'].every(n=>bad(resp([{...row,recipientCount:n}])) )],
 ['invalid timestamp',()=>bad(resp([{...row,eventAt:'2026-02-30T00:00:00.000Z'}]))],
 ['non UTC',()=>bad(resp([{...row,eventAt:'2026-12-08T08:00:00+08:00'}]))],
 ['unknown record field',()=>bad(resp([{...row,recipientEmail:'fixture@example.invalid'}]))],
 ['unknown response field',()=>bad({...resp([row]),audit:true})],
 ['missing required key',()=>{const r={...row};delete r.category;return bad(resp([r]))}],
 ['copies data',()=>{const p=project(resp([row]),20);p.records[0].recipientCount=99;return row.recipientCount===2}],
 ['send always closed',()=>[resp([]),resp([row]),null].every(r=>project(r,20).sendEnabled===false)]
 ];return tests.map(([name,fn])=>({name,pass:fn()===true}));
}
const results=runTests(projectPublicationHistory);for(const x of results)console.log((x.pass?'PASS ':'FAIL ')+x.name);if(results.some(x=>!x.pass))throw Error('History projection regression');
