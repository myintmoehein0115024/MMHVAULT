// Isolated planning core. No storage binding, network, schedule or deployment.
// Every ceiling must be independently verified for the dedicated workload.
const MAX_ROWS_READ=5000000,MAX_ROWS_WRITTEN=100000,MAX_REFRESHES=96;
const positive=n=>Number.isSafeInteger(n)&&n>0;
export function planHistoryWriteBudget(policy={}){
 if(policy?.verified!==true)return null;
 const {dailyRowsRead,dailyRowsWritten,appendRowsRead,appendRowsWritten,cleanupRowsRead,cleanupRowsWritten,cleanupRuns,requestedAppends}=policy;
 if(![dailyRowsRead,dailyRowsWritten,appendRowsRead,appendRowsWritten,cleanupRowsRead,cleanupRowsWritten,cleanupRuns,requestedAppends].every(positive)||dailyRowsRead>MAX_ROWS_READ||dailyRowsWritten>MAX_ROWS_WRITTEN||requestedAppends>MAX_REFRESHES)return null;
 // Verified per-operation bounds must include ledger, index and maintenance overhead.
 if(cleanupRuns>Math.floor(dailyRowsRead/cleanupRowsRead)||cleanupRuns>Math.floor(dailyRowsWritten/cleanupRowsWritten))return null;
 const reservedRead=cleanupRuns*cleanupRowsRead,reservedWritten=cleanupRuns*cleanupRowsWritten;
 const maxAppends=Math.min(requestedAppends,Math.floor((dailyRowsRead-reservedRead)/appendRowsRead),Math.floor((dailyRowsWritten-reservedWritten)/appendRowsWritten));
 if(maxAppends<1)return null;
 return Object.freeze({maxAppends,cleanupRuns,reservedRead,reservedWritten,plannedRowsRead:reservedRead+maxAppends*appendRowsRead,plannedRowsWritten:reservedWritten+maxAppends*appendRowsWritten});
}
