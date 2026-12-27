// Private, local full-dictionary smoke. Only use redistribution-cleared
// candidates. Never print test words or upload any generated artifacts.
const {chromium}=require('playwright');
const {runtime,key}=require('./edge-runtime.cjs');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
async function main(){
 const {assignDice}=await import('../dist/dice.mjs');
 const {allowed}=await import('../dist/server/lexicon.mjs');
 const sample=new Set(readFileSync('examples/wordlist.txt','utf8').split(/\s+/));
 const {url,mf,call}=await runtime();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 try{
  const words=(await (await fetch(url+'wordlist.txt')).text()).split('\n').filter(w=>/^[A-Z]{3,12}$/.test(w));
  assert.ok(words.length>50000);
  const word=words.find(w=>w.length===12&&!sample.has(w)&&assignDice([...w].map((letter,x)=>({letter,x,y:0}))));
  assert.ok(word&&allowed(word));
  const board=assignDice([...word].map((letter,x)=>({letter,x,y:0})));
  const p=await browser.newPage();await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
  await p.goto(url.href);
  const matched=await p.evaluate(word=>new Promise((resolve,reject)=>{
   const worker=new Worker('/word-worker.mjs',{type:'module'});
   const timer=setTimeout(()=>reject(Error('Validation timed out')),7000);
   worker.onmessage=({data})=>{
    clearTimeout(timer);resolve(data.result?.size===1&&data.result.has(word));worker.terminate();
   };
   worker.postMessage({id:9,words:[word,word+'!']});
  }),word);
  assert.ok(matched);
  await call(42,{op:'save',gameId:key(112),board,solvedAt:Date.now(),elapsedMs:25},'history');
  const check=await call(42,{op:'records'},'history');
  assert.ok(check.entries[0].solution.words[0]===word);
  const start=performance.now();
  for(const item of words)if(!allowed(item))throw Error('Server membership failed');
  console.log({browserAndServerAccepted:true,words:words.length,localLookupMs:Math.round(performance.now()-start)});
 }finally{await browser.close();await mf.dispose()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
