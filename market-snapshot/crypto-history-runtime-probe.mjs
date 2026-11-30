// Isolated synthetic runtime probe only. Never bind to an existing Worker or production storage.
import { createHistorySqlTransaction } from './crypto-history-sql-adapter.mjs';
import { createHistoryStore, HISTORY_SCHEMA } from './crypto-history-store.mjs';
import { createQuoteHistoryReader } from './crypto-history-reader.mjs';
const DAY=86400000, END=60*DAY, SOURCE='fixture-only', SYMBOL='TESTUSDT';
export async function runHistoryRuntimeProbe(storage, { isolatedFixture=false }={}) {
 if(isolatedFixture!==true || typeof storage?.transactionSync!=='function' || typeof storage?.sql?.exec!=='function')return {status:'disabled'};
 // Dedicated empty test object only. One attempt, including failed attempts, is permanent.
 const claimed=storage.transactionSync(()=>{
  const tables=storage.sql.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").toArray();
  if(tables.length)return false;
  storage.sql.exec('CREATE TABLE crypto_fixture_claim_v1 (id INTEGER PRIMARY KEY)');
  storage.sql.exec('INSERT INTO crypto_fixture_claim_v1 VALUES (1)');
  storage.sql.exec(HISTORY_SCHEMA);
  return true;
 });
 if(!claimed)return {status:'not-empty-or-attempted'};
 let now=END-30*DAY, checks=0;
 const usage={rowsRead:0,rowsWritten:0,statements:0,complete:true};
 const transaction=createHistorySqlTransaction(storage,{onUsage:m=>{usage.rowsRead+=m.rowsRead;usage.rowsWritten+=m.rowsWritten;usage.statements+=m.statements;usage.complete=usage.complete&&m.complete&&m.committed}});
 const policy={source:SOURCE,retentionAllowed:true,publicationAllowed:true,maxRetentionMs:30*DAY},allowedSymbols=new Set([SYMBOL]),clock=()=>now;
 const store=createHistoryStore({transaction,policy,allowedSymbols,clock});
 const reader=createQuoteHistoryReader({readSnapshots:store.readSnapshots,policy,allowedSymbols,clock});
 function check(ok){if(!ok)throw Error('fixture assertion failed');checks++}
 try{
  for(const [offset,price] of [[30,1],[7,2],[1,3],[0,4]]){
   now=END-offset*DAY;
   check(await store.append({version:1,source:SOURCE,asOf:now,fetchedAt:now,quotes:[{symbol:SYMBOL,unit:'USDT',price,at:now}]}));
  }
  const before=usage.rowsWritten;
  for(const [range,count] of [['24H',2],['7D',3],['30D',4]]){
   const view=await reader.readHistory({symbol:SYMBOL,range});
   check(view?.covered===true&&view.observations.length===count);
  }
  check(usage.rowsWritten===before);
  now=END+31*DAY;
  check(await store.pruneExpired());
  check((await reader.readHistory({symbol:SYMBOL,range:'30D'}))?.observations.length===0);
  check(usage.complete);
  return {status:'passed',checks,usage};
 }catch{return {status:'failed',checks,usage}}
}
