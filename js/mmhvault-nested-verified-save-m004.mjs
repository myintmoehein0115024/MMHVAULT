/* Synthetic-only M004 save gate. No live endpoint or financial writes. */
import {buildOrdinarySaveContract} from './mmhvault-nested-financial-contract-m004.mjs';
import {assessSyntheticSpend} from './mmhvault-nested-balance-parity-m004.mjs';
export function prepareVerifiedSyntheticSave({snapshot,...args}){
 const owner=args.scope?.owner;
 const current=()=>!!owner&&args.scope?.syntheticOnly===true&&args.scope.ready===true&&args.scope.aal==='aal2'&&args.scope.configOwner===owner&&args.scope.ledgerOwner===owner&&!args.scope.conflict&&snapshot?.syntheticOnly===true&&snapshot.owner===owner&&snapshot.ready===true&&snapshot.isCurrent?.()===true;
 if(!current())return {status:'unverified',plan:null,ledgerRetry:false};
 let assessment=null;
 try{
  const plan=buildOrdinarySaveContract({...args,availableBalance:({owner:who,account})=>{
   if(who!==owner||!current())throw Error('Owner changed');
   assessment=assessSyntheticSpend({owner,account,snapshot,amount:args.draft.fromAmount});
   if(!assessment.allowCandidate)throw Error('Balance compatibility review required');
   return {owner,account,amount:assessment.databaseRuleBalance,complete:true};
  }});
  if(!current())return {status:'unverified',plan:null,ledgerRetry:false};
  if(plan.status!=='candidate')return {status:plan.status,plan:null,ledgerRetry:false};
  return {status:'synthetic-candidate',plan,assessment,ledgerRetry:false};
 }catch{
  if(!current())return {status:'unverified',plan:null,ledgerRetry:false};
  return {status:assessment&&!assessment.allowCandidate?assessment.status:'unverified',plan:null,assessment,ledgerRetry:false};
 }
}
