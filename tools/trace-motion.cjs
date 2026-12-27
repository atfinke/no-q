const {chromium}=require('playwright');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');
const {gzipSync}=require('node:zlib');
const {resolve,dirname}=require('node:path');
const dir=resolve(process.argv[2]||'.qa/motion/realtime'),root=resolve(process.env.GAME||'.');
fs.mkdirSync(dirname(dir),{recursive:true});
const board=[[6,2],[5,1],[1,2],[3,2],[7,2],[0,2],[5,3],[4,2],[5,0],[2,2],[5,2],[6,4]]
 .map(([x,y],id)=>({id,letter:'LKNWLSTBSOAE'[id],x:x*60,y:y*60,z:id}));
async function main(){
 const server=fork(root+'/tools/preview.mjs',[],{cwd:root,env:{...process.env,QLESS_HOST:'127.0.0.1',QLESS_DB:':memory:',PORT:String(14000+process.pid%30000)}});
 let browser;
 try{
  const [port]=await once(server,'message');
  const base='http://127.0.0.1:'+port+'/';
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:900,height:640}});
  const c=await page.context().newCDPSession(page);
  await page.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.abort());
  await page.addInitScript(board=>{
   let seed=78532;
   Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
   localStorage.setItem('qless-tabletop-v5',JSON.stringify({dice:board}));
  },board);
  await page.goto(base);await page.waitForTimeout(900);
  const trace=[];
  c.on('Tracing.dataCollected',e=>trace.push(...e.value));
  await c.send('Tracing.start',{categories:'devtools.timeline,disabled-by-default-devtools.timeline.frame,blink.user_timing,cc',transferMode:'ReportEvents'});
  const frames=await page.evaluate(async()=>{
   const frames=[];
   const tick=()=>new Promise(r=>requestAnimationFrame(t=>{frames.push(t);r(t)}));
   const wait=async ms=>{const end=performance.now()+ms;while(await tick()<end){}};
   const q=s=>document.querySelector(s);
   for(const [label,action,ms] of [
    ['win',()=>q('[data-die="11"]').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft'})),3120],
    ['return',()=>q('#keep-playing').click(),440],
    ['history',()=>q('#history-open').click(),330],
    ['records',()=>q('#history-records').click(),370],
    ['dismiss',()=>q('#history-done').click(),280],
    ['roll',()=>q('#roll').click(),580],
    ['reroll',()=>q('#roll').click(),580],
    ['roll-again',()=>q('#roll').click(),580]
   ]){
    performance.mark(label);action();await wait(ms);
   }
   return frames;
  });
  const finished=once(c,'Tracing.tracingComplete');await c.send('Tracing.end');await finished;
  const deltas=frames.slice(1).map((n,i)=>Math.round((n-frames[i])*10)/10).sort((a,b)=>a-b);
  const stats={samples:frames.length,median:deltas[Math.floor(deltas.length/2)],p95:deltas[Math.floor(deltas.length*.95)],max:deltas.at(-1),gapsOver25:deltas.filter(n=>n>25).length};
  for(const name of ['Layout','UpdateLayoutTree','Paint','FireAnimationFrame','DrawFrame','DroppedFrame']){
   const list=trace.filter(e=>e.name===name).map(e=>(e.dur||0)/1000);
   stats[name]={count:list.length,max:Math.max(...list,0),total:+list.reduce((a,b)=>a+b,0).toFixed(2)};
  }
  fs.writeFileSync(dir+'-trace.json.gz',gzipSync(JSON.stringify({traceEvents:trace})));
  fs.writeFileSync(dir+'-metrics.json',JSON.stringify({stats,frames},null,2));
  console.log(dir,stats);
 }finally{await browser?.close();server.kill()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
