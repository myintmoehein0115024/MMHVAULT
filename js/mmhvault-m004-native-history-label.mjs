/* Native history display only. Never supplies a financial grouping key.
 * Accept safe numeric IDs from the existing JSON reader, never rounded IDs.
 */
import {readM004NativeEntry} from './mmhvault-m004-native-entry-save.mjs';
export function nativeHistoryLabel({enabled=false,owner,row,currentGroup}={}){
 if(enabled!==true||!owner||row?.user_id!==owner)return {status:'closed'};
 const id=typeof row.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0?String(row.id):row.id;
 const result=readM004NativeEntry({owner,row:{...row,id}});
 if(result.status==='legacy')return {status:'legacy'};
 if(!['verified-path','historical-only'].includes(result.status))return {status:'unverified'};
 const entry=result.entry;
 const label=[entry.canonical.category,...entry.path.map(n=>n.name)].join(' / ');
 // The existing APP group resolver supplies currentGroup, not the saved
 // snapshot. Unknown or conflicting group evidence cannot verify attribution.
 const hints=[row.transaction_group,row.group].filter(x=>x!==null&&x!==undefined&&x!=='');
 const mismatch=hints.some(x=>x!==entry.canonical.group)||(currentGroup!==undefined&&currentGroup!==entry.canonical.group);
 return {status:result.status==='historical-only'||mismatch?'historical-only':'verified',label};
}
