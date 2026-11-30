import assert from 'node:assert/strict';
import {planHistoryWriteBudget as plan} from './history-write-budget.mjs';
// Synthetic units, not verified Cloudflare costs or production configuration.
const p={verified:true,dailyRowsRead:10000,dailyRowsWritten:1000,appendRowsRead:100,appendRowsWritten:30,cleanupRowsRead:1000,cleanupRowsWritten:200,cleanupRuns:2,requestedAppends:96};
assert.deepEqual(plan(p),{maxAppends:20,cleanupRuns:2,reservedRead:2000,reservedWritten:400,plannedRowsRead:4000,plannedRowsWritten:1000});
assert.equal(plan({...p,dailyRowsRead:2500}).maxAppends,5);
assert.equal(plan({...p,requestedAppends:3}).maxAppends,3);
assert.equal(plan({...p,dailyRowsWritten:400}),null);
assert.equal(plan({...p,dailyRowsWritten:399}),null);
assert.equal(plan({...p,dailyRowsRead:1999}),null);
assert.equal(plan({...p,verified:false}),null);
assert.equal(plan({}),null);
assert.equal(plan(null),null);
for(const [key,value] of [['dailyRowsRead',5000001],['dailyRowsWritten',100001],['requestedAppends',97],['cleanupRuns',0],['cleanupRowsWritten',-1],['appendRowsRead',1.5],['appendRowsWritten',Infinity],['cleanupRuns',Number.MAX_SAFE_INTEGER],['appendRowsRead','100'],['cleanupRowsRead',undefined]])assert.equal(plan({...p,[key]:value}),null);
let combinations=0;
for(let budget=1;budget<=150;budget++)for(let cost=1;cost<=20;cost++){
 const input={...p,dailyRowsWritten:budget,appendRowsWritten:cost,cleanupRowsWritten:7,cleanupRuns:2};
 const actual=plan(input),expected=Math.max(0,Math.min(96,Math.floor((budget-14)/cost),80));
 assert.equal(actual?.maxAppends??0,expected);
 if(actual){assert.ok(actual.plannedRowsWritten<=budget);assert.ok(actual.plannedRowsRead<=input.dailyRowsRead);assert.equal(actual.reservedWritten,14)}
 combinations++;
}
console.log(JSON.stringify({passed:true,combinations,syntheticOnly:true}));
