// Word Check is authoritative locally. This lookup only supplies optional text.
const cache=new Map();
// ESDB is a spelling list, not a morphological dictionary. Only add
// individually verified forms; a trailing s alone is not evidence.
const verifiedForms=new Map([['chromes','chrome']]);

// Keep the first occurrence's reading order within each verdict. Duplicate
// spellings share one definition but retain their individual directions.
export function reviewGroups(runs,valid){
 const groups=new Map();
 for(const {word,label} of runs){
  if(!groups.has(word))groups.set(word,{word,labels:[],valid:valid.has(word)});
  groups.get(word).labels.push(label);
 }
 return [...groups.values()].sort((a,b)=>Number(a.valid)-Number(b.valid));
}

// Comparison words are already validated. Keep speculative work small even
// on a long thread. A selected word skips the queue via definitionFor and
// shares any in-flight lookup. Dropping a view cancels only queued work.
export function comparisonPreloader(){
 const queue=new Set();
 let active=0;
 function pump(){
  while(active<3&&queue.size){
   const word=queue.values().next().value;
   queue.delete(word);
   active++;
   definitionFor(word).finally(()=>{active--;pump()});
  }
 }
 function add(players){
  for(const player of players){
   for(const word of player.words){
    const key=word.toLowerCase();
    if(!cache.has(key))queue.add(key);
    if(queue.size>=36)break;
   }
   if(queue.size>=36)break;
  }
  pump();
 }
 return {add,cancel:()=>queue.clear()};
}

// Use a complete first sense in the summary. Word Check keeps the extra context.
export function resultDefinition(text){
 const first=text.split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
 if(first.length<80)return first;
 const short=first.split(/, (?:especially |usually |frequently |comprising |when |of (?:highly |various )|cultivated )|; /)[0];
 return short.length>=30&&short!==first?short+'.':first;
}

export function definitionText(meaning,compact=false){
 const text=compact?resultDefinition(meaning.text):meaning.text;
 return meaning.formOf?'Form of '+meaning.formOf+': '+text:text;
}

// Wait for a settled board. A move can invalidate the list even while the
// local word worker is still loading its dictionary.
export function createDefinitionPreloader(acceptedWords){
 let timer,revision=0;
 function cancel(){
  clearTimeout(timer);
  revision++;
 }
 function schedule(words){
  cancel();
  const current=revision;
  const unique=[...new Set(words.map(({word})=>word))];
  if(!unique.length)return;
  timer=setTimeout(async()=>{
   try{
    const valid=await acceptedWords(unique);
    if(current===revision)for(const word of valid)void definitionFor(word);
   }catch{/* Word Check can retry the local dictionary later. */}
  },320);
 }
 return {schedule,cancel};
}

async function lookup(word){
 const response=await fetch('https://api.dictionaryapi.dev/api/v2/entries/en/'+word,{
  credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(3500)
 });
 if(response.status===404)return undefined; // Definitive provider miss, not an unusable entry.
 if(!response.ok)throw new Error('Dictionary unavailable');
 for(const entry of await response.json()){
  if(entry?.word!==word||entry.license?.name!=='CC BY-SA 3.0')continue;
  // Inflected entries can credit the root word first.
  const source=entry.sourceUrls?.find(url=>typeof url==='string'&&/^https:\/\/en\.wiktionary\.org\/wiki\/[a-zA-Z'-]+$/.test(url));
  if(!source)continue;
  for(const {partOfSpeech:part,definitions} of entry.meanings){
   if(typeof part!=='string'||!/^[a-z -]{1,28}$/.test(part))continue;
   for(const {definition} of definitions){
    if(typeof definition!=='string')continue;
    let text=definition.trim();
    // Keep the primary sense when a second clause is what made it long.
    if(text.length>180&&text.includes(';'))text=text.split(';',1)[0].trimEnd()+'.';
    if(!text||text.length>280||/[<>]/.test(text)||/^(plural|alternative (form|spelling)) of /i.test(text))continue;
    return {text,part,source};
   }
  }
 }
 return null;
}

async function lookupDefinition(word){
 const exact=await lookup(word);
 if(exact!==undefined)return exact;
 const base=verifiedForms.get(word);
 if(!base)return null;
 const meaning=await lookup(base);
 return meaning?{...meaning,part:'base form',formOf:base}:null;
}

export async function definitionFor(word){
 if(typeof word!=='string'||!/^[a-z]{3,12}$/i.test(word))return null;
 const key=word.toLowerCase();
 if(!cache.has(key)){
  // Share in-flight requests and misses. Allow a retry after network failures.
  const request=lookupDefinition(key).catch(()=>{
   if(cache.get(key)===request)cache.delete(key);
   return null;
  });
  if(cache.size>=96)cache.delete(cache.keys().next().value);
  cache.set(key,request);
 }
 return cache.get(key);
}
