/* M004 R8 isolated deletion eligibility contract — synthetic only.
 * NOT imported by the APP. No database requests, writes, permissions or deployment.
 * The proof is an abstract server-side contract, never a trusted browser flag.
 * Existing nodes cannot be classified as never-used by absence of live records:
 * the staging transaction trigger has no DELETE event; past deleted records may be absent.
 * A complete historical baseline and a permanent usage marker are prerequisites
 * for strict never-used semantics. Existing unknown nodes remain archive-only.
 * RLS-filtered lists cannot establish absence (especially MFA-protected budgets).
 * Production implementation must lock configuration against transaction/budget writes,
 * verify owner, revision and full references inside the same database transaction,
 * and preserve the existing guard for every other node and for canonical roots.
 * This fixture is not evidence of PostgreSQL concurrency or production behavior.
 */
function deletionDecision({owner,ids,nodeId,config,proof}={}){
 const deny=reason=>({allowed:false,reason});
 const validId=x=>typeof x==='string'&&x.length>0&&x.length<=180&&x.trim()===x;
 const validRoot=x=>x&&['type','transaction','category'].every(k=>validId(x[k]));
 const sameRoot=(a,b)=>validRoot(a)&&validRoot(b)&&['type','transaction','category'].every(k=>a[k]===b[k]);
 if(!validId(owner)||!validRoot(ids)||!validId(nodeId)||config?.owner!==owner||!Number.isSafeInteger(config?.revision)||!Array.isArray(config?.roots))return deny('invalid-scope');
 const roots=config.roots.filter(r=>sameRoot(r?.ids,ids));
 if(roots.length!==1||!Array.isArray(roots[0]?.nodes))return deny('invalid-root');
 const nodes=roots[0].nodes;
 if(nodes.some(n=>!validId(n?.id)||!(n.parent===null||validId(n.parent)))||new Set(nodes.map(n=>n.id)).size!==nodes.length)return deny('invalid-tree');
 if(!nodes.some(n=>n.id===nodeId))return deny('missing-node');
 if(nodes.some(n=>n.parent===nodeId))return deny('has-children');
 if(proof?.owner!==owner||proof?.revision!==config.revision||!sameRoot(proof?.ids,ids)||proof?.nodeId!==nodeId||proof?.locked!==true||proof?.complete!==true||!Array.isArray(proof?.transactionPaths)||!Array.isArray(proof?.budgetKeys)||!Array.isArray(proof?.historicalUsage))return deny('unverified-evidence');
 // All reference evidence must originate within one locked server transaction.
 // This fixture does not establish that provenance or supply runtime authorization.
 const refs=proof.transactionPaths;
 if(refs.some(r=>!validRoot(r?.ids)||!Array.isArray(r.path)||!r.path.length||r.path.some(x=>!validId(x))))return deny('invalid-reference');
 if(refs.some(r=>sameRoot(r.ids,ids)&&r.path.includes(nodeId)))return deny('transaction-reference');
 const budgets=proof.budgetKeys;
 if(budgets.some(r=>!validRoot(r?.ids)||!validId(r.nodeId)))return deny('invalid-reference');
 if(budgets.some(r=>sameRoot(r.ids,ids)&&r.nodeId===nodeId))return deny('budget-reference');
 const usage=proof.historicalUsage;
 if(usage.some(r=>!validRoot(r?.ids)||!validId(r.nodeId)))return deny('invalid-reference');
 if(usage.some(r=>sameRoot(r.ids,ids)&&r.nodeId===nodeId))return deny('historical-reference');
 if(proof.historyComplete!==true)return deny('history-unknown');
 return {allowed:true,reason:'verified-unused-leaf'};
}
const cases=[
  [
    "unused leaf",
    {},
    {},
    "verified-unused-leaf"
  ],
  [
    "no proof",
    {},
    null,
    "unverified-evidence"
  ],
  [
    "wrong member",
    {},
    {
      "owner": "other"
    },
    "unverified-evidence"
  ],
  [
    "stale revision",
    {},
    {
      "revision": 6
    },
    "unverified-evidence"
  ],
  [
    "unlocked scan",
    {},
    {
      "locked": false
    },
    "unverified-evidence"
  ],
  [
    "partial/RLS-filtered scan",
    {},
    {
      "complete": false
    },
    "unverified-evidence"
  ],
  [
    "historical baseline unknown",
    {},
    {
      "historyComplete": false
    },
    "history-unknown"
  ],
  [
    "child present",
    {
      "child": true
    },
    {},
    "has-children"
  ],
  [
    "transaction uses node",
    {},
    {
      "transactionPaths": [
        {
          "ids": {
            "type": "expense",
            "transaction": "personal",
            "category": "dining"
          },
          "path": [
            "breakfast",
            "leaf"
          ]
        }
      ]
    },
    "transaction-reference"
  ],
  [
    "transaction uses ancestor",
    {
      "nodeId": "breakfast"
    },
    {
      "nodeId": "breakfast",
      "transactionPaths": [
        {
          "ids": {
            "type": "expense",
            "transaction": "personal",
            "category": "dining"
          },
          "path": [
            "breakfast"
          ]
        }
      ]
    },
    "has-children"
  ],
  [
    "budget allocation",
    {},
    {
      "budgetKeys": [
        {
          "ids": {
            "type": "expense",
            "transaction": "personal",
            "category": "dining"
          },
          "nodeId": "leaf"
        }
      ]
    },
    "budget-reference"
  ],
  [
    "deleted transaction historical use",
    {},
    {
      "historicalUsage": [
        {
          "ids": {
            "type": "expense",
            "transaction": "personal",
            "category": "dining"
          },
          "nodeId": "leaf"
        }
      ]
    },
    "historical-reference"
  ],
  [
    "same id other root",
    {},
    {
      "transactionPaths": [
        {
          "ids": {
            "type": "expense",
            "transaction": "personal",
            "category": "transport"
          },
          "path": [
            "leaf"
          ]
        }
      ]
    },
    "verified-unused-leaf"
  ],
  [
    "malformed transaction proof",
    {},
    {
      "transactionPaths": [
        {
          "path": [
            "leaf"
          ]
        }
      ]
    },
    "invalid-reference"
  ],
  [
    "malformed budget proof",
    {},
    {
      "budgetKeys": [
        {
          "ids": {
            "type": "expense",
            "transaction": "personal",
            "category": "dining"
          }
        }
      ]
    },
    "invalid-reference"
  ],
  [
    "missing node",
    {
      "nodeId": "missing"
    },
    {
      "nodeId": "missing"
    },
    "missing-node"
  ],
  [
    "duplicate node",
    {
      "duplicate": true
    },
    {},
    "invalid-tree"
  ],
  [
    "proof wrong root",
    {},
    {
      "ids": {
        "type": "expense",
        "transaction": "personal",
        "category": "transport"
      }
    },
    "unverified-evidence"
  ]
];
function runCases(cases){
 const ids={type:'expense',transaction:'personal',category:'dining'};
 return cases.map(([name,variant,override,expected])=>{
 const nodeId=variant.nodeId??'leaf',nodes=[{id:'breakfast',parent:null},{id:'leaf',parent:'breakfast'}];
 if(variant.child)nodes.push({id:'child',parent:'leaf'});
 if(variant.duplicate)nodes.push({id:'leaf',parent:null});
 const config={owner:'synthetic-member',revision:7,roots:[{ids,nodes}]};
 const proof=override===null?null:{owner:'synthetic-member',revision:7,ids,nodeId,locked:true,complete:true,historyComplete:true,transactionPaths:[],budgetKeys:[],historicalUsage:[],...override};
 const result=deletionDecision({owner:'synthetic-member',ids,nodeId,config,proof});
 return {name,expected,actual:result.reason,pass:result.reason===expected&&result.allowed===(expected==='verified-unused-leaf')};
 });
}
const results=runCases(cases);
for(const result of results)if(!result.pass)throw new Error(JSON.stringify(result));
console.log('M004 deletion contract: '+results.length+' synthetic cases passed');
