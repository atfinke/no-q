// Two isolated browser contexts. Real sockets, localhost workerd and
// synthetic sender latency. Never contacts a remote game or an analytics API.
const {chromium}=require('playwright');
const {runtime,board}=require('./edge-runtime.cjs');
const assert=require('node:assert/strict');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(){
 const {mf,url}=await runtime();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM});
 try{
  async function open(link,op){
   const p=await browser.newPage({viewport:{width:900,height:710}});
   p.setDefaultTimeout(6500);
   await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
   await p.addInitScript(board=>{
    if(!localStorage.getItem('qless-device'))localStorage.setItem('qless-tabletop-v5',JSON.stringify({dice:board}));
    window.meter={sent:[],received:0,delay:0,requests:0};
    const native=window.fetch;
    window.fetch=(path,...rest)=>{
     if(String(path).startsWith('/api/'))meter.requests++;
     return native(path,...rest);
    };
    window.WebSocket=class extends WebSocket{
     constructor(...args){
      super(...args);this.addEventListener('message',()=>meter.received++);
     }
     send(data){
      meter.sent.push({op:JSON.parse(data).op,at:performance.now()});
      if(meter.delay)setTimeout(()=>super.send(data),meter.delay);
      else super.send(data);
     }
    };
   },board);
   await p.goto(link);
   if(op==='create')await p.click('#mode-together');
   await p.click('#'+op+'-room');await p.waitForSelector('#invite');await p.click('#close-room');
   return p;
  }
  const a=await open(url.href,'create'),b=await open(a.url(),'join');
  const pair=[a,b];
  const both=fn=>Promise.all(pair.map(p=>p.evaluate(fn)));
  for(const p of pair)await p.waitForFunction(()=>document.querySelector('#room-count-number').textContent==='2');
  await wait(1100);
  for(const [sender,receiver,delay,die,sign] of [[a,b,0,0,1],[b,a,90,1,-1]]){
   const counts=()=>both(()=>[meter.sent.length,meter.received,meter.requests]);
   const idle=await counts();await wait(11500);assert.deepEqual(await counts(),idle);
   const q='[data-die="'+die+'"]';
   const box=await sender.locator(q).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
   await sender.evaluate(delay=>meter.delay=delay,delay);
   await sender.mouse.move(x,y);await wait(180);
   for(const p of pair)await p.evaluate(sel=>{
    const el=document.querySelector(sel);
    window.track=[];
    function sample(){
     const r=el.getBoundingClientRect();track.push([performance.timeOrigin+performance.now(),r.x,r.y]);
     if(track.length<350)window.frame=requestAnimationFrame(sample);
    }
    sample();
   },q);
   await sender.mouse.down();
   const start=await sender.evaluate(()=>performance.timeOrigin+performance.now());
   for(let n=1;n<=36;n++){
    await sender.mouse.move(x+sign*n*3,y+80*Math.sin(n/22));await wait(11);
   }
   await wait(600);
   const stationary=await counts();await wait(550);assert.deepEqual(await counts(),stationary);
   await sender.mouse.up();await wait(1000);
   const labels=await both(()=>[...document.querySelectorAll('[data-die]')].map(e=>e.getAttribute('aria-label')));
   assert.deepEqual(labels[0],labels[1]);
   const frames=await both(()=>{cancelAnimationFrame(frame);return track});
   function stats(page){
    const samples=frames[pair.indexOf(page)];
    const first=samples.find(([t,x,y])=>t>=start&&Math.hypot(x-samples[0][1],y-samples[0][2])>2);
    assert.ok(first,'die moved');
    const moving=samples.filter(([t],i)=>i&&t>=start&&t<start+950&&Math.hypot(samples[i][1]-samples[i-1][1],samples[i][2]-samples[i-1][2])>.15);
    const gaps=moving.slice(1).map(([t],i)=>t-moving[i][0]).sort((a,b)=>a-b);
    return {firstMs:Math.round(first[0]-start),movingFrames:moving.length,p95MovingGapMs:Math.round(gaps[Math.floor(.95*gaps.length)])};
   }
   const sent=(await sender.evaluate(()=>meter.sent)).slice(idle[pair.indexOf(sender)][0]);
   const motion=sent.filter(m=>m.op==='motion');
   assert.equal(sent.filter(m=>m.op==='grab').length,1);assert.equal(sent.filter(m=>m.op==='drop').length,1);
   assert.ok(motion.length>5&&motion.length<40);
   console.log(JSON.stringify({delay,quietMs:11500,idleMessages:0,stationaryMessages:0,local:stats(sender),remote:stats(receiver),motion:motion.length,
    minimumIntervalMs:Math.round(Math.min(...motion.slice(1).map((m,i)=>m.at-motion[i].at))),finalPositionsMatch:true}));
  }
 }finally{await browser.close();await mf.dispose()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
