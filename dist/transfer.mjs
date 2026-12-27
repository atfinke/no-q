// A portable, encrypted copy of this browser's credentials and pending work.
// No network, URL credentials, auto-import, arbitrary storage keys or merging.
const magic=new TextEncoder().encode('No Q backup 1\n');
const id=/^[a-f0-9]{32}$/;
const local=/^qless-(device|name|clock-(on|solo)|challenge-(name|time)|tabletop-v[45](-challenge-[a-f0-9]{32})?(-clock)?|(position|submission):[a-f0-9]{32}|outbox:[a-f0-9]{32}:[A-Z0-9,;]+|invite:(physical:)?[A-Z]{12}:.+)$/s;
const seat=/^qless-seat:[a-f0-9]{32}$/;
export const maxSize=12*1024*1024;
const invalid=()=>{throw Error('Invalid backup')};
function validate(entries){
 if(!Array.isArray(entries)||!entries.length||entries.length>12000)invalid();
 const seen=new Set();
 for(const entry of entries){
  if(!Array.isArray(entry)||entry.length!==2)invalid();
  const [key,value]=entry;
  if(typeof key!=='string'||key.length>1024||(!local.test(key)&&!seat.test(key))||
   seen.has(key)||typeof value!=='string'||value.length>262144)invalid();
  seen.add(key);
  if(key==='qless-device'||key.startsWith('qless-invite:')){
   if(!id.test(value))invalid();
  }else if(seat.test(key)){
   if(!id.test(JSON.parse(value)?.token))invalid();
  }else if(key.startsWith('qless-outbox:')){
   const item=JSON.parse(value);
   if(item.op!=='save'||item.gameId!==key.split(':')[1]||item.board?.length!==12)invalid();
  }else if(key.startsWith('qless-submission:')){
   const item=JSON.parse(value);
   if((item?.board??item)?.length!==12)invalid();
  }else if(key.startsWith('qless-tabletop-')||key.startsWith('qless-position:')){
   JSON.parse(value);
  }
 }
 if(!seen.has('qless-device'))invalid();
 return entries;
}
function collect(storage,match){
 return Object.keys(storage).filter(k=>match.test(k)).map(k=>[k,storage.getItem(k)]);
}
const importKey=raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
export async function backup(storage,session){
 const entries=validate([...collect(storage,local),...collect(session,seat)]);
 const raw=crypto.getRandomValues(new Uint8Array(32));
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=new TextEncoder().encode(JSON.stringify(entries));
 const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:magic},await importKey(raw),bytes);
 const file=new Blob([magic,iv,sealed],{type:'application/octet-stream'});
 if(file.size>maxSize)invalid();
 return {file,code:btoa(String.fromCharCode(...raw))};
}
export async function restore(file,code,storage,session){
 if(!file.size||file.size>maxSize)invalid();
 const data=new Uint8Array(await file.arrayBuffer());
 if(!magic.every((byte,i)=>data[i]===byte))invalid();
 const iv=data.slice(magic.length,magic.length+12);
 const raw=Uint8Array.from(atob(code.trim()),c=>c.charCodeAt(0));
 if(raw.length!==32)invalid();
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:magic},await importKey(raw),data.slice(magic.length+12));
 const entries=validate(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)));
 // Check after decryption and immediately before synchronous writes. Restore
 // the identity last so a quota failure can't switch accounts.
 const prior=collect(storage,local).sort(([a],[b])=>a<b?-1:a>b?1:0);
 const untouched=prior.every(([k])=>['qless-device','qless-tabletop-v5','qless-tabletop-v5-clock'].includes(k))
  &&session.getItem('noq-first-board')===JSON.stringify(prior);
 if((prior.length&&!untouched)||collect(session,seat).length)throw Error('occupied');
 const added=[],links=[];
 try{
  for(const [key] of prior)storage.removeItem(key);
  for(const [key,value] of entries.sort(([a],[b])=>Number(a==='qless-device')-Number(b==='qless-device'))){
   const store=seat.test(key)?session:storage;
   if(store.getItem(key)!==null)throw Error('occupied');
   store.setItem(key,value);
   added.push([store,key]);
   if(store.getItem(key)!==value)throw Error('storage');
   if(seat.test(key))links.push('?room='+key.split(':')[1]);
   if(key.startsWith('qless-submission:'))links.push('?challenge='+key.split(':')[1]);
  }
 }catch(error){
  for(const [store,key] of added.reverse())store.removeItem(key);
  for(const [key,value] of prior)storage.setItem(key,value);
  throw error;
 }
 session.removeItem('noq-first-board');
 return links;
}
