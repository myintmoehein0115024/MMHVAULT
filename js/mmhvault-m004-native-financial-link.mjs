/* Read-only bridge to native immutable entry snapshots. No new totals or writes.
 * Only a canonical matching snapshot may be attributed to a current root.
 * An invalid native snapshot never falls back to a legacy association.
 */
import {readM004NativeEntry} from './mmhvault-m004-native-entry-save.mjs';
export function resolveM004FinancialLink({enabled=false,owner,row,included,legacyLink=null}={}){
 if(enabled!==true||row?.m004_entry==null)return {source:'legacy',link:legacyLink};
 const id=typeof row.id==='number'&&Number.isSafeInteger(row.id)&&row.id>0?String(row.id):row.id;
 const v=readM004NativeEntry({owner,row:{...row,id}});
 const entry=v.entry;
 if(v.status!=='verified-path'||!entry||entry.canonical.group!==included?.group||entry.canonical.category!==included?.category||
    [row.transaction_group,row.group].some(x=>x!==null&&x!==undefined&&x!==''&&x!==entry.canonical.group))return {source:'native',link:null,unverified:true};
 return {source:'native',link:{recordId:v.recordId,ids:entry.ids,canonical:entry.canonical,path:entry.path}};
}
