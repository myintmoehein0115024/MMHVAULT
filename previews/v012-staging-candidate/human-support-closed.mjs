import {mountHumanSupportHost} from './human-support-host.mjs';
const root=document.querySelector('[data-support-host]');
if(root){
 const host=mountHumanSupportHost(root,{side:root.dataset.side,enabled:false});
 window.addEventListener('pagehide',()=>host.dispose(),{once:true});
}
