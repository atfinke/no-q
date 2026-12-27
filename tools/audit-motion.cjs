// Run after tools/build.mjs. Playwright's Chromium headless shell supports
// one BeginFrame per sample, including CSS, WAAPI, timers and canvas motion.
const {chromium}=require('playwright');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const {mkdirSync,writeFileSync}=require('node:fs');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const root=resolve(process.env.GAME||'.'),out=resolve(process.env.FRAMES||'.qa/motion');
const solution=[[6,2],[5,1],[1,2],[3,2],[7,2],[0,2],[5,3],[4,2],[5,0],[2,2],[5,2],[5,4]]
 .map(([x,y],id)=>({id,letter:'LKNWLSTBSOAE'[id],x:x*60,y:y*60,z:id}));
const board=structuredClone(solution);board[11].x+=60;
const keys='abcdef123456789'.split('').map(c=>c.repeat(32));
let base,browser;
async function post(i,op,data={}){
 const res=await fetch(base+'api/challenge',{method:'POST',headers:{'X-Qless-Device':keys[i],'Content-Type':'application/json'},body:JSON.stringify({op,...data})});
 assert(res.ok,op+' '+res.status+' '+(res.ok?'':await res.text()));
 return res.json();
}
function readFrame(){
 const rect=el=>{
  const {x,y,width,height}=el.getBoundingClientRect();
  return [x,y,width,height].map(n=>Math.round(n*100)/100);
 };
 const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
 const top=document.activeElement.closest('dialog[open]')||all('dialog[open]').at(-1),canvas=q('#result-board canvas');
 return {
  t:performance.now(),raf:window.lastFrame,viewport:[innerWidth,innerHeight],
  table:rect(q('#table')),dice:all('[data-die]').map(e=>[...rect(e),e.firstChild.textContent,e.className,e.lastChild.textContent,getComputedStyle(e).visibility]),
  panel:top&&[top.id,...rect(top),+getComputedStyle(top).opacity,top.scrollTop],
  editor:all('#edit-grid button:not(:empty)').map(e=>[...rect(e),e.textContent]),
  boards:all('.player-board').map(rect),peers:all('.peer').map(e=>[...rect(e),+getComputedStyle(e).opacity,+getComputedStyle(e.lastChild).opacity]),
  result:canvas&&[...rect(canvas),+getComputedStyle(canvas).opacity],confetti:!q('#parade').hidden,
  animations:document.getAnimations().filter(a=>a.playState==='running').length
 };
}
async function setup({width=390,height=700,hz=60,dice=board,i=0,url=base,code,slow=0,reduced=false}={}){
 const phone=width<=480;
 const p=await browser.newPage({viewport:{width,height},hasTouch:phone,isMobile:phone,reducedMotion:reduced?'reduce':'no-preference'});
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 const c=await p.context().newCDPSession(p);
 await p.addInitScript(({dice,key,device})=>{
  window.net={delay:0,offline:false};
  // WebSocket frames share ordering even when the simulated delay changes.
  window.WebSocket=class extends WebSocket{
   constructor(...args){
    super(...args);net.socket=this;this.next=0;
    if(net.offline)this.close();
   }
   send(message){
    const now=performance.now();
    this.next=Math.max(this.next,now+net.delay);
    if(this.next===now)return super.send(message);
    setTimeout(()=>{if(this.readyState===1)super.send(message)},this.next-now);
   }
  };
  let seed=78532;
  Math.random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
  localStorage.setItem('qless-device',device);
  localStorage.setItem(key,JSON.stringify({dice}));
  localStorage.setItem(key+'-clock',JSON.stringify({start:Date.now()-34000}));
  requestAnimationFrame(function tick(t){window.lastFrame=t;requestAnimationFrame(tick)});
 },{dice,key:'qless-tabletop-v5'+(code?'-challenge-'+code:''),device:keys[i]});
 let elapsed=0;
 const holds=[];
 const wait=ms=>new Promise(release=>holds.push({at:elapsed+ms,release}));
 const options={lag:0,offline:false};
 async function network(delay,offline=false){
  options.lag=delay;options.offline=offline;
  await p.evaluate(({delay,offline})=>{
   net.delay=delay;net.offline=offline;
   if(offline)net.socket?.close();
  },{delay,offline});
 }
 await p.route('**/*',async r=>{
  const req=r.request(),u=req.url();
  if(u.startsWith('https://api.dictionaryapi.dev/')){
   const word=u.split('/').at(-1);
   await wait(330);
   return r.fulfill({json:[{word,license:{name:'CC BY-SA 3.0'},sourceUrls:['https://en.wiktionary.org/wiki/'+word],meanings:[{partOfSpeech:'noun',definitions:[{definition:'A sample definition for '+word+'.'}]}]}]});
  }
  if(!u.startsWith(base)&&!u.startsWith('blob:'))return r.abort();
  if(options.slowSave&&u.endsWith("api/history")&&req.postDataJSON().op==="save")await wait(1330);
  if(slow&&u.endsWith('api/challenge')&&req.postDataJSON().op==='start')await wait(slow);
  if(u.includes('/api/room')){
   if(options.offline)return r.abort();
   if(options.lag)await wait(options.lag);
  }
  return r.continue();
 });
 await p.goto(url,{waitUntil:'domcontentloaded'});
 const {virtualTimeTicksBase:origin}=await c.send("Emulation.setVirtualTimePolicy",{policy:"pause"});
 const step=1000/hz;
 const clockStart=await p.evaluate(()=>performance.now());
 let ticks=0;
 async function frame(dir,index){
  const next=Math.round(++ticks*step*1000)/1000;
  const advance=Math.max(.1,clockStart+next-await p.evaluate(()=>performance.now()));elapsed=next;
  for(let j=holds.length-1;j>=0;j--)if(holds[j].at<=next)holds.splice(j,1)[0].release();
  const done=once(c,'Emulation.virtualTimeBudgetExpired');
  await c.send('Emulation.setVirtualTimePolicy',{policy:'advance',budget:advance});
  await done;
  const {screenshotData}=await c.send('HeadlessExperimental.beginFrame',{frameTimeTicks:origin+elapsed,interval:step,...(dir&&{screenshot:{format:'png'}})});
  if(!dir)return;
  const info=await p.evaluate(readFrame);
  writeFileSync(dir+'/'+String(index).padStart(4,'0')+'.png',Buffer.from(screenshotData,'base64'));
  return info;
 }
 function record(name){
  const dir=out+'/'+name,frames=[];
  mkdirSync(dir,{recursive:true});
  async function capture(){frames.push(await frame(dir,frames.length))}
  function finish(){
   const gaps=frames.slice(1).map((f,k)=>f.raf-frames[k].raf);
   const misses=gaps.filter(n=>Math.abs(n-step)>.3).length;
   writeFileSync(dir+'/frames.json',JSON.stringify({name,hz,frames,errors,misses}));
   console.log(name,frames.length,'timing mismatches',misses,'last',frames.at(-1).panel||'board',errors);
   assert.deepEqual(errors,[]);
   return frames;
  }
  return {capture,finish};
 }
 async function run(name,count,action,peer){
  const output=record(name);
  const other=peer&&['duo','sync','race'].includes(name)?peer.record(name+'-peer'):null;
  for(let j=0;j<count;j++){
   await action?.(j);
   if(other)await other.capture();else if(peer)await peer.frame();
   await output.capture();
  }
  other?.finish();
  return output.finish();
 }
 async function skip(n){for(let j=0;j<n;j++)await frame()}
 const click=s=>p.evaluate(s=>{
  const el=document.querySelector(s);
  if(!el?.getClientRects().length||el.disabled)throw Error('Unavailable '+s+' '+document.body.innerText.slice(-280));
  el.focus({preventScroll:true});el.click();
 },s);
 const input=(s,value)=>p.evaluate(([s,v])=>{const el=document.querySelector(s);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))},[s,value]);
 const center=id=>p.evaluate(id=>{const r=document.querySelector('[data-die="'+id+'"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]},id);
 const send=(method,params)=>{c.send(method,params).catch(e=>errors.push(e.message));return c.send("Runtime.evaluate",{expression:"void 0"})};
 const touch=(type,x,y)=>send("Input.dispatchTouchEvent",{type:"touch"+type,touchPoints:x==null?[]:[{x,y}]});
 let down=false;
 const mouse=(type,x,y)=>{if(type!=="mouseMoved")down=type==="mousePressed";return send("Input.dispatchMouseEvent",{type,x,y,button:down||type==="mouseReleased"?"left":"none",buttons:+down,clickCount:type==="mouseMoved"?0:1})};
 const key=(id,key)=>p.evaluate(([id,key])=>document.querySelector('[data-die="'+id+'"]').dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true})),[id,key]);
 return {p,c,run,record,frame,click,skip,center,mouse,touch,key,input,options,network};
}
async function solo(){
 const {p,run,skip,click,touch,center,key}=await setup();
 await skip(12);
 const [x,y]=await center(11),[u,v]=await center(0);
 await run('touch',77,async f=>{
  if(f===3)await touch('Start',x,y);
  if(f>=4&&f<=24)await touch('Move',x+Math.sin((f-3)*Math.PI/21)*58,y+(v-y)*(f-3)/21);
  if(f===36)await touch('End');
  if(f===42)await touch('Start',...await center(11));
  if(f>=43&&f<=50)await touch('Move',u-(f-42)*9,v+(f-42)*5);
  if(f===51)await touch('Cancel');
 });
 const [a,b]=await center(5);
 await run('bounds',65,async f=>{
  if(f===2)await touch('Start',a,b);
  if(f>2&&f<=15)await touch('Move',a+(1-a)*(f-2)/13,b+(53-b)*(f-2)/13);
  if(f===28)await touch('End');
  if(f===37)await key(5,'ArrowLeft');
 });
 await run('roll',42,f=>f===3&&click('#roll'));
 await run('resize',40,async f=>{
  if(f===3)await click('#roll');
  if(f===16)await p.setViewportSize({width:700,height:390});
  if(f===28)await p.setViewportSize({width:390,height:700});
 });
 await p.close();
}
async function fast(){
 const {p,run,skip,click,center,mouse}=await setup({width:960,height:640,hz:120});
 await skip(12);
 const [x,y]=await center(1);
 await run('desktop',108,async f=>{
  if(f===2){await mouse("mousePressed",x,y)}
  if(f>=3&&f<=55)await mouse("mouseMoved",x-(f-2)*5,y+84*Math.sin((f-2)/16));
  if(f===56)await mouse("mouseReleased",x-265,y-14);
 });
 await run('roll120',76,f=>f===3&&click('#roll'));
 await p.close();
}
async function solve(){
 const {p,run,skip,click,key}=await setup();
 await skip(20);
 await run('win',190,f=>f===3&&key(11,'ArrowLeft'));
 // Virtual time starves Chromium's idle PNG encoder. Encode the same canvas before the next frame.
 await p.evaluate(()=>{HTMLCanvasElement.prototype.toBlob=function(cb,type){const bytes=Uint8Array.from(atob(this.toDataURL(type).split(',')[1]),c=>c.charCodeAt(0));cb(new Blob([bytes],{type}))}});
 await run('share',76,async f=>{const s={3:'#result-share',32:'#share-time',46:'#share-time',60:'#share-solution button'}[f];if(s)await click(s)});
 await run('return',34,f=>f===4&&click('#keep-playing'));
 await run('history',100,async f=>{
  const s={2:'#history-open',20:'#history-rows button',40:'#history-back',58:'#history-records',78:'#history-games'}[f];
  if(s)await click(s);
 });
 await run('editor',86,async f=>{
  const s={2:'#history-add',20:'#enter-board',42:'#history-back',63:'#history-done'}[f];
  if(s)await click(s);
 });
 await p.close();
}
async function panels(){
 const cells=[[2,4],[1,0],[0,1],[1,1],[3,4],[0,0],[3,0],[0,4],[6,6],[1,4],[2,0],[4,0]];
 const dice=solution.map((d,i)=>({...d,x:cells[i][0]*60,y:cells[i][1]*60}));
 const {p,run,skip,click}=await setup({dice,width:900,height:640});
 await skip(20);
 await run('words',76,async f=>{
  const s={2:'#check',52:'#close-review'}[f];if(s)await click(s);
 });
 await p.close();
 const r=await setup({reduced:true});
 await r.skip(12);
 await r.run('reduced',51,async f=>{
  if(f===2)await r.key(11,'ArrowLeft');
  const s={25:'#keep-playing',30:'#roll',35:'#history-open',41:'#history-done'}[f];if(s)await r.click(s);
 });
 await r.p.close();
}
async function challenge(){
 const {code}=await post(0,'create',{board:solution,name:'Ari',mode:'physical'});
 const url=base+'?challenge='+code;
 const g=await setup({i:1,url});
 await g.run('join',58,async f=>{
  if(f===17)await g.input('.challenge-name input','Bea');
  if(f===20)await g.click('#challenge-dialog .time-option input');
  if(f===34)await g.click('#challenge-play');
 });
 await g.p.close();
 await post(1,'submit',{code,board:solution});
 for(let i=2;i<5;i++){
  await post(i,'start',{code,name:['Cam','Dale','Eli'][i-2]});
  await post(i,'submit',{code,board:solution});
 }
 for(const width of [390,960]){
  const {p,run,skip,click,mouse}=await setup({width,height:660,i:width===390?0:1});
  await skip(15);
  await run(width===390?'unread':'compare',width===390?144:110,async f=>{
   if(f===2)await click('#history-open');
   if(f===19)await click('.recent-row');
   if(f===42&&width===390&&await p.evaluate(()=>!document.querySelector('#challenge-new').hidden))await click('#challenge-new');
   if(f===40&&width===960){
    const [x,y]=await p.evaluate(()=>{const r=document.querySelector('.compare-board').getBoundingClientRect();return [r.x+40,r.y+40]});
    await mouse('mouseMoved',x,y);
   }
   const k=f-(width===390?35:0);
   if(k===55)await click('.compare-board');
   if(k===75)await click('#challenge-back');
   if(k===94)await click('#challenge-done');
  });
  if(width===390)await run('alerts',58,async f=>{
   const s={1:'#history-games',24:'#history-challenges',39:'#history-done'}[f];if(s)await click(s);
  });
  await p.close();
 }
 await post(5,'start',{code});
 const dice=solution.map(d=>({...d,x:d.x+240,y:d.y-180}));dice[11].x=900;
 for(const slow of [0,600]){
  const r=await setup({i:5,url,code,dice:dice.slice().reverse(),width:376,height:660,slow});
  const frames=await r.run(slow?'resume':'instant',slow?72:31);
  const shown=frames.filter(f=>f.dice.length);
  assert(shown.length>=18);
  for(const f of shown)assert.deepEqual(f.dice,shown[0].dice);
  await r.p.close();
 }
}
async function together(){
 const a=await setup({i:6,width:900,height:640});
 await a.skip(12);
 await a.run('room',62,async f=>{
  if(f===3)await a.click('#mode-together');
  if(f===18)await a.input('#player-name','Ari');
  if(f===23)await a.click('#create-room');
  if(f===44)await a.click('#close-room');
 });
 const b=await setup({i:7,url:a.p.url()});await a.p.bringToFront();
 await b.skip(15);await b.input('#player-name','Bea');await b.click('#join-room');await b.skip(18);await b.click('#close-room');await b.skip(18);
 const [x,y]=await b.center(0),[u,v]=await a.center(2);
 await a.run('duo',119,async f=>{
  if(f===4)await b.touch('Start',x,y);
  if(f>=7&&f<=56)await b.touch('Move',x-(f-6)*3.6,y-90*Math.sin((f-6)*.042));
  if(f===15)await a.mouse('mousePressed',u,v);
  if(f>=16&&f<=45)await a.mouse('mouseMoved',u+3*(f-15),v+4*(f-15));
  if(f===46)await a.mouse('mouseReleased',u+90,v+120);
  if(f===24)await a.network(85);
  if(f===57)await b.touch('End');
  if(f===70)await a.network(0);
 },b);
 await b.p.bringToFront();await b.run('idle',113,async f=>{
  if(f<=27)await a.mouse('mouseMoved',u+f*9,v+f*3);
  if(f===88)await a.mouse('mouseMoved',20,14);
 },a);
 await a.p.bringToFront();await a.run('sync',165,async f=>{
  if(f===3)await a.network(0,true);
  if(f===12)await b.key(3,'ArrowDown');
  if(f===34){await a.network(0);await a.p.evaluate(()=>window.dispatchEvent(new Event('online')))}
  if(f===86)await b.click('#roll');
 },b);
 const labels=p=>p.evaluate(()=>[...document.querySelectorAll('[data-die]')].map(e=>e.getAttribute('aria-label')));
 assert.deepEqual(await labels(a.p),await labels(b.p));
 // Compete for a single die. Both clients start before the first lock is visible.
 const [ax,ay]=await a.center(6),[bx,by]=await b.center(6);
 await a.run('race',81,async f=>{
  if(f===2){
   await b.network(110);
   await b.touch('Start',bx,by);
   await a.mouse('mousePressed',ax,ay);
  }
  if(f>=3&&f<=23){
   await b.touch('Move',bx+(195-bx)*(f-2)/22,by+3*(f-2));
   await a.mouse('mouseMoved',ax-4*(f-2),ay+2*(f-2));
  }
  if(f===24){await b.touch('End');await a.mouse('mouseReleased',ax-84,ay+42);await b.network(0)}
 },b);
 assert.deepEqual(await labels(a.p),await labels(b.p));
 await b.p.bringToFront();await b.run('modes',74,async f=>{
  const s={2:'#mode-together',21:'#leave-room',40:'#mode-together',55:'#close-room'}[f];
  if(s)await b.click(s);
 },a);
 await a.p.close();await b.p.close();
}
async function edges(){
 const {p,run,skip,key,click,options}=await setup({i:8,width:360,height:656});
 options.slowSave=true;
 await skip(25);
 await run('badge',110,async f=>{
  if(f===2)await key(11,'ArrowLeft');
 });
 await run('invite',72,async f=>{
  const s={2:'#result-challenge',17:'#challenge-dialog .time-option input',29:'#challenge-done',46:'#result-challenge',50:'#challenge-done'}[f];
  if(s)await click(s);
 });
 await click('#keep-playing');await skip(27);
 await run('clock',60,async f=>{
  const s={2:'#clock-toggle',16:'#clock-toggle',27:'#roll'}[f];if(s)await click(s);
 });
 await run('interrupt',53,async f=>{
  if(f===3)await click('#roll');
  if(f===15)await p.emulateMedia({reducedMotion:'reduce'});
  if(f===22)await p.emulateMedia({reducedMotion:'no-preference'});
  if(f===25)await click('#history-open');
  if(f===30)await click('#history-done');
 });
 await p.close();
 const r=await setup({i:9,width:800,height:380});
 await r.skip(22);
 await r.run('wide',119,async f=>{
  if(f===3)await r.key(11,'ArrowLeft');
  if(f===85)await r.click('#keep-playing');
 });
 await r.p.close();
}
async function openEditor(){
 const {p,run,skip,click,touch}=await setup({i:10,height:780});
 await skip(15);
 for(const s of ['#history-open','#history-add','#enter-board']){await click(s);await skip(20)}
 await click('#edit-grid button:nth-child(55)');
 await p.evaluate(()=>{
  for(const ch of 'SKA')[...document.querySelectorAll('#letter-keys button')].find(el=>el.innerText===ch).click();
 });
 const center=()=>p.evaluate(()=>{
  const r=[...document.querySelectorAll('#edit-grid button')].find(b=>b.textContent==='S').getBoundingClientRect();
  return [r.x+r.width/2,r.y+r.height/2];
 });
 return {p,run,click,touch,center};
}
async function manual(){
 const {p,run,click,touch,center}=await openEditor();
 const [x,y]=await center();
 await run('manual',76,async f=>{
  if(f===4)await touch('Start',x,y);
  if(f>4&&f<=24)await touch('Move',x+2.4*(f-4),y+3.25*(f-4));
  if(f===25)await touch('End');
  if(f===40)await click('#rotate');
  if(f===58)await click('#undo');
 });
 await p.close();
}
async function interruptions(){
 const {p,run,touch,center}=await openEditor();
 let x,y;
 await run('regrab',54,async f=>{
  if(f===3||f===36)await p.evaluate(()=>{
   const s=[...document.querySelectorAll('#edit-grid button')].find(b=>b.textContent==='S');
   s.focus();s.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',shiftKey:true,bubbles:true}));
  });
  if(f===6){[x,y]=await center();await touch('Start',x,y)}
  if(f>=9&&f<=19)await touch('Move',x+(f-8)*4,y-(f-8)*4);
  if(f===20)await touch('Cancel');
 });
 await p.close();
 const r=await setup({i:11});
 await r.skip(15);await r.key(11,'ArrowLeft');await r.skip(79);
 const frames=await r.run('preference',44,async f=>{
  if(f===12)await r.p.emulateMedia({reducedMotion:'reduce'});
  if(f===35)await r.click('#keep-playing');
 });
 assert(frames[10].confetti);
 await r.p.close();
}
async function main(){
 const server=fork(root+'/tools/preview.mjs',[],{cwd:root,env:{...process.env,QLESS_HOST:'127.0.0.1',QLESS_DB:':memory:',PORT:String(14000+process.pid%30000)}});
 try{
  const [port]=await once(server,'message');
  base='http://127.0.0.1:'+port+'/';
  browser=await chromium.launch({args:['--enable-begin-frame-control','--run-all-compositor-stages-before-draw','--disable-threaded-animation','--disable-threaded-scrolling','--deterministic-mode']});
  const scenes={solo,fast,solve,panels,challenge,together,edges,manual,interruptions};
  for(const name of process.argv.length>2?process.argv.slice(2):Object.keys(scenes))await scenes[name]();
 }finally{await browser?.close();server.kill()}
}
main().catch(e=>{console.error(e);process.exitCode=1});
