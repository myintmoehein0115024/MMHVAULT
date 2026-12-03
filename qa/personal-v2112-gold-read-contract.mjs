// QA-only adapter. Never forward a finance request, even on fixture failure.
const staging='https://ldivswlhtgmznzwhzsoi.supabase.co';
const tables=new Set(['transactions','investments','custom_investments','crypto_wallet_movements','personal_configuration','exchange_rates']);
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-MMH-QA':'synthetic-only'}});
const deny=()=>json({message:'QA request denied'},403);
export function createReadContract({bridge}={}){
 if(typeof bridge?.handle!=='function')throw Error('explicit isolated bridge required');
 return async function read(input,init={}){
  let req,u;try{req=new Request(input,init);u=new URL(req.url)}catch{return deny()}
  if(req.method!=='GET'||u.origin!==staging||u.username||u.password||u.hash||!u.pathname.startsWith('/rest/v1/'))return deny();
  const table=u.pathname.slice(9);if(!tables.has(table))return deny();
  const allowed=new Set(['select','user_id','order','offset','limit']);
  for(const k of u.searchParams.keys())if(!allowed.has(k)||u.searchParams.getAll(k).length!==1)return deny();
  if(!u.searchParams.has('user_id'))return deny();
  const select=u.searchParams.get('select')||'*';
  if(select!=='*'&&!/^[a-z_][a-z0-9_]*(,[a-z_][a-z0-9_]*)*$/i.test(select))return deny();
  const order=u.searchParams.get('order');if(order&&!/^(id|inv_date|tx_date|movement_date|user_id|created_at)\.(asc|desc)$/.test(order))return deny();
  const integer=(s,fallback)=>s===null?fallback:/^\d{1,6}$/.test(s)?Number(s):NaN;
  let offset=integer(u.searchParams.get('offset'),0),limit=integer(u.searchParams.get('limit'),500);
  if(req.headers.has('range')){
   const m=/^(\d{1,6})-(\d{1,6})$/.exec(req.headers.get('range'));
   if(!m||u.searchParams.has('offset')||u.searchParams.has('limit'))return deny();
   offset=Number(m[1]);limit=Number(m[2])-offset+1;
  }
  if(!Number.isInteger(offset)||!Number.isInteger(limit)||offset<0||limit<0||limit>500)return deny();
  let raw;try{raw=await bridge.handle({url:req.url,method:req.method,authorization:req.headers.get('authorization')||''})}catch{return deny()}
  if(!raw?.ok)return deny();
  let rows;try{rows=await raw.json()}catch{return deny()}
  if(!Array.isArray(rows)||rows.length>500||rows.some(x=>!x||typeof x!=='object'||Array.isArray(x)))return deny();
  if(order){const [key,dir]=order.split('.');rows.sort((a,b)=>String(a[key]??'').localeCompare(String(b[key]??''))*(dir==='asc'?1:-1));}
  rows=rows.slice(offset,offset+limit);
  if(select!=='*')rows=rows.map(row=>Object.fromEntries(select.split(',').map(k=>[k,row[k]??null])));
  // Supabase GET maybeSingle requests JSON arrays and unwraps on the client.
  // Explicit single-object media type is handled separately, with cardinality failure.
  if(req.headers.get('accept')==='application/vnd.pgrst.object+json')return rows.length===1?json(rows[0]):json({code:'PGRST116',message:'Expected exactly one fixture row'},406);
  return json(rows);
 };
}
