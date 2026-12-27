let dictionary;
const url='wordlist.txt';
function getDictionary(){
 return dictionary??=fetch(url).then(r=>{
  if(!r.ok)throw Error('Word list unavailable');
  return r.text();
 }).then(async t=>{
  const pin=url.split('?v=')[1];
  if(pin&&crypto.subtle){
   const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t));
   const actual=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
   if(actual!==pin)throw Error('Dictionary version mismatch');
  }
  if(!t.trim())throw Error('Incomplete word list');
  const set=new Set(t.split('\n').filter(w=>/^[A-Z]{3,12}$/.test(w)));
  if(!set.size)throw Error('Empty dictionary');
  return set;
 }).catch(e=>{dictionary=undefined;throw e});
}
self.onmessage=async({data:{id,words,guesses}})=>{
 try{
  const dict=await getDictionary();
  // Reuse the game dictionary without loading a second copy per photo.
  const result=guesses
   ? (await import('./photo-resolver.mjs')).resolveRoll(guesses,dict)
   : new Set(words.filter(word=>dict.has(word)));
  self.postMessage({id,result});
 }catch{self.postMessage({id,error:true})}
};
