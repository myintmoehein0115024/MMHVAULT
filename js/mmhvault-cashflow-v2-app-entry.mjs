/* Explicit opt-in app mount. The host must supply lexical bindings from app.html.
 * Does not auto-run, hide legacy UI, modify navigation or request network data. */
import {buildAdapter,makeLegacyPorts} from './mmhvault-cashflow-v2-adapter.mjs?v=balance-bridge-r121';
import {mountCashflowV2} from './mmhvault-cashflow-v2-ui.mjs?v=native-reconciliation-r125';
const mounts=new WeakMap();
export function validAppBindings(b){
 return !!b&&['owner','configOwner','config','currencies','groupOf','isLinkedInvestment'].every(k=>typeof b[k]==='function');
}
export function mountAppCashflowV2(root,bindings){
 if(!root?.ownerDocument?.defaultView||!validAppBindings(bindings))throw TypeError('Explicit app bindings required');
 if(mounts.has(root))return mounts.get(root);
 const host=root.ownerDocument.defaultView;
 let revision=0;
 const events=['mmhvault:m004-config-state','mmhvault:category-config-changed','mmhvault:config-owner-changed','mmhvault:data-state','mmhvault:data-loading','mmhvault:data-error','mmhvault:data-loaded','mmhvault:data-change','mmhvault:cache-restored','mmhvault:sync-complete','mmhvault:exchange-reference-updated','mmhvault:market-updated','mmhvault:budget-changed'];
 const invalidate=()=>{revision++};
 const cleanup=()=>{invalidate();events.forEach(event=>host.removeEventListener(event,invalidate,true))};
 events.forEach(event=>host.addEventListener(event,invalidate,true));
 let ui;
 try{
  const ports=makeLegacyPorts(host,{...bindings,revision:()=>revision});
  // Explicitly do not bind legacy estimates as verified current/historical assets.
  ui=mountCashflowV2(root,buildAdapter(ports));
 }catch(error){cleanup();throw error}
 const handle={refresh(){if(mounts.get(root)===handle)return ui.refresh()},destroy(){if(mounts.get(root)!==handle)return;mounts.delete(root);cleanup();ui.destroy()}};
 mounts.set(root,handle);return handle;
}



