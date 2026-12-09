// Offline review packaging only. No dependencies or deployment.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const baseline="0a4da8c00b08294e1e7d96f9f64343f9d8b62077";
const manifest=[
  {
    "name": "mmhvault-nested-categories-m004.mjs",
    "sha": "be6109d89c0a5d6ef44be85af28a5b76e6532ccc"
  },
  {
    "name": "mmhvault-v11-manage-hierarchy-model.mjs",
    "sha": "612aaf01083f327f86863c8cc687bf8dba32833d"
  },
  {
    "name": "mmhvault-nested-persistence-m004.mjs",
    "sha": "77543dae9ea26b87ff7e620dceb4b80a433640fc"
  },
  {
    "name": "mmhvault-cashflow-v2-core.mjs",
    "sha": "78920b6d542e67e59491e6de35e0b17801d1dd9d"
  },
  {
    "name": "mmhvault-budget-link-m002.mjs",
    "sha": "0a22d2b6186b767a142ef2ba4df1f7ed64d8ba7a"
  },
  {
    "name": "mmhvault-budget-details-m003.mjs",
    "sha": "d2f3250541f63e93c849f64da46f817305fcd6be"
  },
  {
    "name": "mmhvault-nested-budget-projection-m004.mjs",
    "sha": "841b7a558d51908e087d17ad6ffe19920728237b"
  },
  {
    "name": "mmhvault-nested-child-budget-m004.mjs",
    "sha": "89c67157649f037a63942f74f92fa45d950d84bc"
  },
  {
    "name": "mmhvault-nested-child-budget-wire-m004.mjs",
    "sha": "5d27cf24e705d47c478fd1edcbf62095726ca286"
  },
  {
    "name": "mmhvault-nested-child-budget-read-m004.mjs",
    "sha": "cadf58da365b442a49fc9c4511c3eb9b58b680b2"
  },
  {
    "name": "mmhvault-nested-budget-compat-m004.mjs",
    "sha": "b25368bff1ce016c96d5be78352c893938c783fe"
  },
  {
    "name": "mmhvault-nested-daily-source-m004.mjs",
    "sha": "1d47304356e6d02d60708860afabe96bf6e8ceb4"
  },
  {
    "name": "mmhvault-budget-v2-preview-m004.mjs",
    "sha": "1d520cbd0aa31a4cbac9fa6dcea804376534e296"
  }
];
const gitBlob=s=>createHash('sha1').update('blob '+Buffer.byteLength(s)+'\0').update(s).digest('hex');
const sources=manifest.map(({name,sha})=>{const s=readFileSync('js/'+name,'utf8');if(gitBlob(s)!==sha)throw Error('Source changed: '+name);return s});
const html=readFileSync('tests/m004-budget-v2-preview.html','utf8');
if(gitBlob(html)!=="58d0a7325d951f01044d1f06fc2f19e4e2acdd25")throw Error('Template changed');
function bundleOffline(names,sources,html,revision){
 const map=new Map(),segments=[];
 for(let i=0;i<names.length;i++){
  const name=names[i],source=sources[i],deps=[];
  const body=source.replace(/^import \{([^}]+)\} from ['"]\.\/([^?'"]+)(?:\?[^'"]+)?['"];?$/gm,(_,keys,file)=>{
   if(!map.has(file)||!keys.split(",").every(k=>/^[A-Za-z_$][\w$]*$/.test(k.trim())))throw Error("Unsupported dependency "+file);
   deps.push(`const {${keys}}=${map.get(file)};`);return "";
  });
  const exports=[...body.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map(m=>m[1]);
  if(name==="mmhvault-cashflow-v2-core.mjs"){
   if(!/^export const \{summarize,project,reconcile\}=createCashflowCore\(\);$/m.test(body))throw Error("Unexpected core exports");
   exports.push("summarize","project","reconcile")
  }
  const plain=body.replace(/^export (?=(?:async )?(?:function|const|class) )/gm,"");
  if(/^\s*(?:import|export)\s/m.test(plain)||/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|serviceWorker)\s*(?:[.(\[])/.test(plain))throw Error("Unexpected module IO or syntax "+name);
  const id="M"+i;segments.push(`// ${name}\nconst ${id}=(()=>{\n${deps.join("\n")}\n${plain}\nreturn Object.freeze({${exports.join(",")}});\n})();`);map.set(name,id);
 }
 const script=segments.join("\n")+"\nconst {createBudgetV2Preview}="+map.get("mmhvault-budget-v2-preview-m004.mjs")+";\n";
 if(/<\/script/i.test(script))throw Error("Unsafe script terminator");
 const marker="import {createBudgetV2Preview} from '../js/mmhvault-budget-v2-preview-m004.mjs';";
 if(html.split(marker).length!==2||html.split('<script type="module">').length!==2)throw Error("Unexpected preview template");
 const result=html.replace('<script type="module">','<script>\n"use strict";').replace(marker,()=>script).replace('<meta charset="utf-8">','<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">').replace("MMHVAULT · ISOLATED PREVIEW","MMHVAULT · OFFLINE PREVIEW").replace("Synthetic data only · No connection to your account · Edits remain in this page.","Offline demo · Synthetic data only · No account, cloud save or persistent storage.").replace("</main>","<p class=\"muted\">Offline review build · "+revision.slice(0,7)+" · Reloading resets demo changes.</p>\n</main>");
 return {html:result,script};
}
writeFileSync('tests/m004-budget-offline-review.html',bundleOffline(manifest.map(x=>x.name),sources,html,baseline).html);
