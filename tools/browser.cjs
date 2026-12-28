// Optional Chromium integration checks with throwaway data and mocked definitions.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const {mkdirSync}=require('node:fs');
const {chromium,webkit}=require('playwright');
const board=[[6,2],[5,1],[1,2],[3,2],[7,2],[0,2],[5,3],[4,2],[5,0],[2,2],[5,2],[5,4]]
 .map(([x,y],id)=>({id,letter:'LKNWLSTBSOAE'[id],x:x*60,y:y*60,z:id}));
const keys=['a','b','c'].map(c=>c.repeat(32));
let base,browser,server;
before(async()=>{
 mkdirSync('.qa',{recursive:true});
 server=fork('tools/preview.mjs',[],{env:{...process.env,QLESS_HOST:'127.0.0.1',QLESS_DB:':memory:',PORT:'0'}});
 const [port]=await once(server,'message');
 base='http://127.0.0.1:'+port+'/';
 browser=process.env.WEBKIT?await webkit.launch({executablePath:process.env.WEBKIT}):await chromium.launch({executablePath:process.env.CHROMIUM});
});
after(async()=>{
 server?.kill();
 await browser?.close();
});
async function post(i,op,data={}){
 const response=await fetch(base+'api/challenge',{method:'POST',
  headers:{'X-Qless-Device':keys[i],'Content-Type':'application/json'},body:JSON.stringify({op,...data})});
 assert(response.ok,op+' '+response.status);
 return response.json();
}

test('the complete No Q wordmark fits beside the mode switch on small screens',async()=>{
 const p=await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:'reduce'});
 await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 await p.goto(base);
 const heading=p.getByRole('heading',{name:'No Q',exact:true});
 assert.equal(await heading.textContent(),'No Q');
 for(const width of [320,375,390]){
  await p.setViewportSize({width,height:680});
  const mark=await heading.locator('.brand-mark').boundingBox();
  const modes=await p.locator('.play-mode').boundingBox();
  assert(mark&&mark.x+mark.width<modes.x);
  assert.equal((await heading.innerText()).replace(/\s+/g,' '),'No Q');
 }
 await p.close();
});

test('offline validation or save retries without reopening Records',{timeout:30000},async()=>{
 for(const failure of ['save','wordlist','storage']){
  const p=await browser.newPage({viewport:{width:375,height:780},reducedMotion:'reduce'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  let saves=0,fail=true;
  await p.addInitScript(board=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice:board})),board);
  await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
  if(failure==='storage')await p.addInitScript(()=>{
   const set=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
    if(key.startsWith('noq-outbox:'))throw Error('Storage full');
    return set.call(this,key,value);
   };
  });
  await p.route('**/wordlist.txt*',r=>fail&&failure==='wordlist'?r.abort():r.continue());
  await p.route('**/api/history',async r=>{
   if(r.request().postDataJSON().op==='save'){
    if(fail&&failure!=='wordlist')return r.abort();
    saves++;
   }
   return r.continue();
  });
  await p.goto(base);
  await p.waitForTimeout(1200);
  if(await p.locator('#keep-playing').isVisible())await p.click('#keep-playing');
  await p.click('#history-open');
  await p.click('#history-records');
  await p.waitForSelector('.record-totals',{timeout:4000});
  assert.doesNotMatch(await p.innerText('#personal-records'),/waiting to save|solutions/i);
  if(failure==='storage'){
   assert.match(await p.innerText('#personal-records'),/keep this tab open/i);
   assert(await p.getByRole('button',{name:'Try Again'}).isVisible());
  }else assert.equal(await p.locator('.record-error').count(),0);
  if(failure==='save')assert.equal(await p.innerText('.record-totals strong'),'1');

  await p.screenshot({path:'.qa/'+failure+'-after.png'});
  fail=false;
  const saved=p.waitForResponse(r=>r.url().endsWith('/api/history')&&r.request().postDataJSON().op==='save'&&r.ok());
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await saved;
  await p.waitForSelector('.record-error',{state:'detached'});
  await p.waitForSelector('.record-row',{timeout:4000});
  assert.equal(await p.locator('.record-totals strong').first().innerText(),'1');
  assert.equal(saves,1);

  assert.deepEqual(errors,[]);
  await p.close();
 }
});

test('independent profiles share times, read alerts and prefetch authorized comparisons',{timeout:30000},async()=>{
 const errors=[];
 const ctx=async (i,width)=>{
  const page=await browser.newPage({viewport:{width,height:800},isMobile:width<=400,hasTouch:width<=400,reducedMotion:'reduce'});
  page.setDefaultTimeout(3500);
  page.on('pageerror',e=>errors.push(e.message));
  page.requestsSeen=[];
  await page.addInitScript(key=>localStorage.setItem('noq-device',key),keys[i]);
  await page.route('**/api.dictionaryapi.dev/**',async r=>{
   const word=r.request().url().split('/').at(-1);
   page.requestsSeen.push(word);
   await new Promise(r=>setTimeout(r,400));
   await r.fulfill({json:[{word,license:{name:'CC BY-SA 3.0'},sourceUrls:['https://en.wiktionary.org/wiki/'+word],meanings:[{partOfSpeech:'noun',definitions:[{definition:'A sample definition for '+word+'.'}]}]}]});
  });
  return page;
 };
 const [a,b,c]=await Promise.all([ctx(0,390),ctx(1,320),ctx(2,1060)]);
 // Keep the host's Solo dice apart so a random word cannot prefetch on load or reload.
 const solo=board.map((die,i)=>({...die,x:(i%4)*120,y:Math.floor(i/4)*120}));
 await a.addInitScript(dice=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice})),solo);
 const {code}=await post(0,'create',{board,name:'Ari',mode:'physical'});
 const url=base+'?challenge='+code;
 await a.goto(base);await b.goto(url);
 await b.waitForSelector('#challenge-play');
 assert.equal(await b.innerText('#challenge-title'),'Challenge');
 assert.equal(b.requestsSeen.length,0);
 assert.equal(await b.locator('.challenge-host .game-time').count(),0);
 const startRequest=b.waitForRequest(r=>r.url()===base+'api/challenge'&&r.postDataJSON()?.op==='start');
 await b.locator('.challenge-name input').fill('Bea');await b.click('#challenge-play');await b.waitForSelector('[data-die]');
 const profile=(await startRequest).postDataJSON().profile;
 assert.equal(profile,await b.evaluate(()=>JSON.parse(localStorage.getItem('noq-play-v1')).profile));
 assert.notEqual(profile,keys[1]);
 await b.evaluate(({board,code})=>localStorage.setItem('noq-tabletop-v1-challenge-'+code,JSON.stringify({dice:board})),{code,board});
 await b.reload();await b.waitForSelector('#result-challenge');
 await b.click('#result-challenge');await b.waitForSelector('.player-board');
 const times=page=>page.locator('.player-caption').evaluateAll(rows=>rows.map(r=>r.querySelector('.game-time')?.textContent??''));
 assert.match((await times(b))[0],/\d\d:\d\d/);
 assert.equal((await times(b))[1],'');
 await b.screenshot({path:'.qa/compare-phone.png'});
 await c.goto(url);await c.waitForSelector('#challenge-play');
 await c.locator('.challenge-name input').fill('Cam');
 await c.uncheck('#challenge-dialog .time-option input');await c.click('#challenge-play');
 await c.waitForSelector('[data-die]');
 await post(2,'submit',{code,board});
 await c.reload();await c.waitForSelector('.player-board');
 assert.equal((await times(c))[0],'');
 await c.screenshot({path:'.qa/compare-desktop.png'});
 // The unread dot survives a reload.
 await a.reload();await a.waitForSelector('#history-open[data-alert]');
 assert.equal(await a.locator('#history-open').evaluate(el=>getComputedStyle(el,'::after').content),'""');
 await a.click('#history-open');await a.waitForSelector('.recent-row .new-boards');
 assert.equal(await a.getAttribute('#history-challenges','aria-pressed'),'true');
 assert.equal(await a.locator('#history-challenges').evaluate(el=>getComputedStyle(el,'::after').display),'none');
 assert.equal(await a.locator('.recent-row .game-time').count(),0);
 await a.screenshot({path:'.qa/challenges-phone.png'});
 await a.locator('.recent-row').first().click();await a.waitForSelector('.player-board');
 await a.waitForFunction(()=>document.querySelectorAll('.player-board').length===3);
 assert.deepEqual(a.requestsSeen.sort(),['skate','snowball']);
 await a.screenshot({path:'.qa/compare-host.png'});
 await a.locator('.compare-board').nth(2).click();await a.waitForSelector('.board-words p');
 assert.equal(await a.locator('#challenge-dialog .panel-head .game-time').count(),0);
 assert.equal(a.requestsSeen.length,2);
 await a.click('#challenge-back');await a.waitForSelector('#challenge-done');
 assert.equal(await a.locator('#challenge-dialog .panel-head .game-time').count(),0);
 // Let the read receipts for both guests clear the toolbar dot.
 await a.locator('.compare-board').nth(1).click();await a.waitForSelector('.board-words p');
 await a.click('#challenge-back');await a.waitForSelector('#challenge-done');
 await a.waitForSelector('#history-open:not([data-alert])',{state:'attached'});
 await a.click('#challenge-done');await a.click('#history-challenges');
 await a.click('#history-done');await a.click('#clock-toggle');await a.goto(url);await a.waitForSelector('.player-board');
 assert.deepEqual(await times(a),['','','']);
 await b.goto(base);await b.click('#history-open');await b.click('#history-games');await b.waitForSelector('#history-status:not(:empty)');
 assert.match(await b.innerText('#history-status'),/Challenges/);
 await b.click('#history-records');await b.waitForSelector('.record-row');assert.match(await b.innerText('#personal-records'),/Fastest Challenge/);
 await b.screenshot({path:'.qa/records-phone.png'});
 await b.click('#history-challenges');await b.waitForSelector('.recent-row');
 assert.match(await b.innerText('.recent-row'),/You ·\s+\d\d:\d\d/);
 await b.screenshot({path:'.qa/recent-phone.png'});
 assert.deepEqual(errors,[]);
 await Promise.all([a.close(),b.close(),c.close()]);

});

test('sharing a challenge uses a bare URL with a logo and no preview toggle',async()=>{
 const p=await browser.newPage({viewport:{width:390,height:760},reducedMotion:'reduce'});
 p.setDefaultTimeout(5000);
 await p.addInitScript(board=>{
  localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice:board}));
  navigator.share=async data=>window.shared=data;
 },board);
 await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 await p.goto(base);
 await p.click('#result-challenge');
 assert.deepEqual(await p.locator('#challenge-dialog .time-option').allTextContents(),['Include time']);
 await p.locator('.challenge-name input').fill('Alex');
 await p.click('#challenge-send');
 await p.waitForFunction(()=>window.shared?.url);
 const shared=await p.evaluate(()=>window.shared);
 assert.deepEqual(Object.keys(shared),['url']);
 const html=await (await fetch(shared.url)).text();
 assert(!shared.url.includes('Alex'));
 assert.match(html,/property="og:title" content="Alex challenged you to No Q"/);
 assert.match(html,/property="og:image" content="https:\/\/[^"]+\/images\/challenge\.png/);
 await p.close();
});

test('cold resume restores before first paint and keeps touch working',{timeout:40000},async()=>{
 const guest=keys[1];
 const {code}=await post(0,'create',{board});
 const saved=board.map(d=>({...d,x:d.x+240,y:d.y-180}));saved[11].x=900;
 const key='noq-tabletop-v1-challenge-'+code;
 await post(1,'start',{code});
 for(const [label,delay,rev] of [['fast',0,false],['slow',600,false],['reordered',600,true],['history',600,true]]){
  const p=await browser.newPage({viewport:{width:375,height:660},isMobile:true,hasTouch:true});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(({key,dice,guest})=>{
   localStorage.setItem('noq-device',guest);
   localStorage.setItem(key,JSON.stringify({dice}));
   window.framesSeen=[];
   function frame(t){
    const all=[...document.querySelectorAll('[data-die]')];
    const modal=document.querySelector('dialog[open]');
    const points=all.map(b=>{const r=b.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});
    window.framesSeen.push({t,modal:!!modal,points});
    if(window.framesSeen.length<180)requestAnimationFrame(frame);
   }requestAnimationFrame(frame);
  },{key,dice:rev?saved.slice().reverse():saved,guest});
  await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
  await p.route('**/api/challenge',async r=>{
   if(r.request().postDataJSON().op==='start'&&delay)await new Promise(r=>setTimeout(r,delay));
   await r.continue();
  });
  if(label==='history'){
   await p.goto(base);
   await p.click('#history-open');
   await p.click('#history-challenges');
   await p.locator('.recent-row[data-code="'+code+'"]').filter({hasText:'Resume'}).click({timeout:5000});
   await p.waitForURL(base+'?challenge='+code);
  }else await p.goto(base+'?challenge='+code);
  if(delay)await p.waitForTimeout(370);
  if(delay){
   assert.equal((await p.innerText('#challenge-dialog')).trim(),'Opening challenge…');
   assert.equal(await p.locator('#challenge-title').evaluate(el=>getComputedStyle(el).textAlign),'start');
   await p.screenshot({path:'.qa/'+label+'-waiting.png'});
  }
  await p.waitForSelector('[data-die]',{timeout:3000});await p.waitForTimeout(350);
  const [tiles,frames]=await p.evaluate(key=>[JSON.parse(localStorage.getItem(key)).dice,window.framesSeen],key);
  const shown=frames.filter(f=>f.points.length);
  assert(shown.length>1);
  assert(shown.every(f=>f.points.length===12));
  let delta=0;
  for(const f of shown)f.points.forEach((a,i)=>a.forEach((x,j)=>delta=Math.max(delta,Math.abs(x-shown[0].points[i][j]))));
  const intact=tiles.every((d,i)=>d.id===i&&saved[i].x===d.x&&saved[i].y===d.y&&saved[i].letter===d.letter);

  await p.screenshot({path:'.qa/'+label+'-resume.png'});
  {
   assert(intact);assert.equal(delta,0);assert.equal(errors.length,0);
   assert.equal(await p.locator('[data-die] .die-front').first().evaluate(s=>getComputedStyle(s).userSelect),'none');
   const target=p.locator('[data-die="0"]');
   const rect=await target.boundingBox();const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
   const client=await p.context().newCDPSession(p);
   for(const [type,dy] of [['touchStart',0],['touchMove',45],['touchEnd',0]]){
    await client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y:y+dy}]});
    if(!dy&&type==='touchStart')await p.waitForTimeout(650);
   }
   await p.waitForTimeout(250);
   assert.equal(await p.evaluate(()=>getSelection().toString()),'');
   assert.notEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)).dice[0].y,key),saved[0].y);
  }
  await p.close();
 }
});

test('reopening Word Check before its close event keeps the new lookup',{timeout:15000},async()=>{
 const p=await browser.newPage({reducedMotion:'reduce'});
 const dice=board.map((die,i)=>i?die:{...die,x:die.x+120});
 const dictionary=Promise.withResolvers();
 await p.addInitScript(dice=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice})),dice);
 await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 await p.route('**/wordlist.txt*',async r=>{await dictionary.promise;await r.continue()});
 try{
  await p.goto(base);
  await p.click('#check');
  await p.waitForSelector('#review[open][data-review-state="checking"]');
  await p.evaluate(()=>new Promise(resolve=>{
   document.querySelector('#review').addEventListener('close',()=>resolve(),{once:true});
   document.querySelector('#close-review').click();
   document.querySelector('#check').click();
  }));
  dictionary.resolve();
  await p.waitForSelector('#review[open][data-review-state="results"] .word-head',{timeout:5000});
 }finally{dictionary.resolve();await p.close()}
});

test('panel exits reverse once, restore input and respect reduced motion',async()=>{
 const p=await browser.newPage();
 p.setDefaultTimeout(3000);
 await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 await p.goto(base);
 for(const reduced of [false,true]){
  await p.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
  for(const [open,dialog,close] of [
   ['#mode-together','#rooms','#close-room'],
   ['#history-open','#history-dialog','#history-done']
  ]){
   await p.click(open);
   const state=await p.evaluate(([dialog,close])=>{
    const panel=document.querySelector(dialog);
    const button=document.querySelector(close);
    button.click();button.click();
    return [panel.open,panel.classList.contains('leaving')];
   },[dialog,close]);
   assert.deepEqual(state,[!reduced,!reduced]);
   await p.waitForSelector(dialog+':not([open]):not(.leaving)',{state:'attached'});
   await p.click(open);
   await p.waitForSelector(dialog+'[open]');
   await p.keyboard.press('Escape');
   await p.waitForSelector(dialog+':not([open]):not(.leaving)',{state:'attached'});
  }
 }
 await p.close();
});

test('solved timer stays aligned with the heading with or without an achievement',{timeout:30000},async()=>{
 // The same roll also admits a three-word solution, which sets quiet initial records.
 const three=['..B','SKATES','N.L','O.L','W'].flatMap((row,y)=>[...row].flatMap((letter,x)=>letter==='.'?[]:[{letter,x:x*60,y:y*60}]));
 const quiet=board.map(d=>({...d,...three.splice(three.findIndex(t=>t.letter===d.letter),1)[0]}));
 for(const [width,height] of [[320,560],[390,844],[1280,800]]){
  for(const [label,dice,badge] of [['achievement',board,true],['quiet',quiet,false]]){
   const p=await browser.newPage({viewport:{width,height},isMobile:width<400,hasTouch:width<400,reducedMotion:'reduce'});
   await p.addInitScript(dice=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice})),dice);
   const meanings={ball:'A round object used in a game.',skate:'A boot fitted with a blade or wheels.',skates:'Boots fitted with blades or wheels.',snow:'Frozen water crystals that fall from clouds.',snowball:'A ball made by packing snow together.'};
   await p.route('**/api.dictionaryapi.dev/**',r=>{
    const word=r.request().url().split('/').at(-1);
    return r.fulfill({json:[{word,license:{name:'CC BY-SA 3.0'},sourceUrls:['https://en.wiktionary.org/wiki/'+word],meanings:[{partOfSpeech:'noun',definitions:[{definition:meanings[word]??'A sample definition.'}]}]}]});
   });
   const records=p.waitForResponse(r=>r.url()===base+'api/history'&&r.request().postDataJSON()?.op==='records'&&r.ok());
   await p.goto(base);
   await p.waitForSelector('#result-time:not([hidden])');
   await records;
   if(badge)await p.waitForSelector('#result-best:not([hidden])');
   else await p.waitForSelector('#result-best[hidden]',{state:'attached'});
   const geometry=await p.evaluate(()=>{
    const title=document.querySelector('#review-title').getBoundingClientRect(),time=document.querySelector('#result-time').getBoundingClientRect(),achievement=document.querySelector('#result-best');
    return {delta:Math.abs(title.y+title.height/2-time.y-time.height/2),gap:time.left-title.right,titleFocused:document.activeElement===document.querySelector('#review-title'),hasBadge:!achievement.hidden};
   });
   assert.equal(geometry.hasBadge,badge);
   assert(geometry.delta<.75,label+' '+width+'px: '+geometry.delta+'px vertical mismatch');
   assert(geometry.gap>=3);
   assert(geometry.titleFocused);
   await p.waitForSelector('#review-list p');
   await p.screenshot({path:'.qa/solved-'+label+'-'+width+'.png'});
   await p.close();
  }
 }
});

test('a delayed achievement moves the solved heading and timer together',{timeout:15000},async()=>{
 const p=await browser.newPage({viewport:{width:390,height:844},reducedMotion:'no-preference'});
 let release;
 const pending=new Promise(resolve=>{release=resolve});
 try{
  await p.addInitScript(board=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice:board})),board);
  await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
  await p.route('**/api/history',async r=>{
   if(r.request().postDataJSON()?.op==='records')await pending;
   await r.continue();
  });
  await p.goto(base);
  await p.waitForSelector('#review[open][data-review-state=solved]');
  await p.waitForFunction(()=>!document.querySelector('#result-actions').inert&&
   !document.querySelector('#review').getAnimations({subtree:true}).some(animation=>animation.playState==='running'));
  assert(await p.locator('#result-best').isHidden());
  await p.evaluate(()=>{
   window.headerFrames=[];
   const center=el=>{const r=el.getBoundingClientRect();return r.y+r.height/2};
   const title=document.querySelector('#review-title'),time=document.querySelector('#result-time'),badge=document.querySelector('#result-best');
   let t0;
   function frame(t){
    t0??=t;headerFrames.push({delta:Math.abs(center(title)-center(time)),badge:!badge.hidden});
    if(t-t0<900)requestAnimationFrame(frame);
   }
   requestAnimationFrame(frame);
  });
  release();
  await p.waitForSelector('#result-best:not([hidden])');
  await p.waitForTimeout(950);
  const frames=await p.evaluate(()=>headerFrames);
  assert(frames.some(frame=>frame.badge)&&frames.length>8);
  assert(Math.max(...frames.map(frame=>frame.delta))<.75);
 }finally{release();await p.close()}
});

test('PNG retry, history persistence and a two-client room',{timeout:30000},async()=>{
 const ctx=await browser.newContext({viewport:{width:390,height:790},reducedMotion:'reduce',hasTouch:true,isMobile:true});
 await ctx.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 const p=await ctx.newPage();
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 p.setDefaultTimeout(5000);
 await p.addInitScript(board=>{
  localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice:board}));
  window.shares=[];
  navigator.canShare=()=>true;
  navigator.share=async data=>{
   const file=data.files[0];
   window.shares.push([Object.keys(data),file.name,file.type,file.size]);
   if(window.shares.length===1)throw new DOMException('cancel','AbortError');
  };
 },board);
 await p.goto(base);await p.waitForSelector('#result-share');
 assert.equal(await p.locator('#table [data-die]:visible').count(),0);
 assert.equal(await p.locator('#parade').isVisible(),false);
 await p.click('#result-share');
 // Chromium can take over six seconds to encode the two real PNGs on a busy runner.
 await p.waitForSelector('#share-send',{timeout:10000});
 assert.match(await p.getAttribute('#share-preview','alt'),/^Solved No Q board/);
 assert.equal(await p.getAttribute('#share-save','download'),'no-q.png');
 await p.click('#share-send');await p.click('#share-time');await p.click('#share-send');
 const shares=await p.evaluate(()=>window.shares);
 assert.equal(shares.length,2);
 for(const [keys,name,type,size] of shares){
  assert.deepEqual(keys,['files']);assert.equal(name,'no-q.png');assert.equal(type,'image/png');assert(size>2000);
 }
 await p.close();
 const fresh=await ctx.newPage();fresh.setDefaultTimeout(5000);await fresh.goto(base);
 await fresh.click('#history-open');await fresh.click('#history-records');await fresh.waitForSelector('.record-row');
 assert.equal(await fresh.locator('.record-totals strong').first().innerText(),'1');
 await fresh.click('#history-done');
 await fresh.click('#roll');
 await fresh.click('#mode-together');await fresh.fill('#player-name','Ari');await fresh.click('#create-room');
 await fresh.waitForSelector('#invite');await fresh.click('#close-room');
 assert(!fresh.url().includes('Ari'));
 assert.match(await (await fetch(fresh.url())).text(),/property="og:title" content="Join Ari’s game"/);
 const second=await browser.newPage({viewport:{width:1024,height:760},reducedMotion:'reduce'});
 second.setDefaultTimeout(5000);
 await second.route('**/api.dictionaryapi.dev/**',r=>r.abort());await second.goto(fresh.url());
 await second.fill('#player-name','Bea');await second.click('#join-room');await second.waitForSelector('#invite');await second.click('#close-room');
 assert.match(await (await fetch(second.url())).text(),/property="og:title" content="Join Bea’s game"/);
 await fresh.waitForFunction(()=>document.querySelector('#room-count-number').textContent==='2');
 // A random die may have a neighbor on the right and land back in its own cell.
 const rightmost=await fresh.locator('[data-die]').evaluateAll(dice=>
  dice.sort((a,b)=>b.getBoundingClientRect().x-a.getBoundingClientRect().x)[0].dataset.die);
 const selector='[data-die="'+rightmost+'"]';
 const moved=await fresh.locator(selector).getAttribute('aria-label');
 await fresh.locator(selector).press('ArrowRight');
 await second.waitForFunction(({selector,moved})=>document.querySelector(selector).getAttribute('aria-label')!==moved,{selector,moved});
 const finalLabel=await second.locator(selector).getAttribute('aria-label');
 assert.equal(await fresh.locator(selector).getAttribute('aria-label'),finalLabel);
 await second.reload();await second.waitForSelector('#room-count');
 assert.equal(await second.locator(selector).getAttribute('aria-label'),finalLabel);

 assert.deepEqual(errors,[]);
 await ctx.close();await second.close();
});

test('mixed Word Check puts errors before definitions and fits small viewports',async()=>{
 // BOLL is a valid word in ESDB. Use BLLO for the invalid four-die run.
 const cells=[[2,4],[1,0],[0,1],[1,1],[1,4],[0,0],[3,0],[0,4],[6,6],[3,4],[2,0],[4,0]];
 const dice=board.map((die,i)=>({...die,x:cells[i][0]*60,y:cells[i][1]*60}));
 const p=await browser.newPage({reducedMotion:'reduce',hasTouch:true});
 await p.addInitScript(dice=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice})),dice);
 await p.route('**/api.dictionaryapi.dev/**',r=>r.fulfill({json:[{
  word:'skate',license:{name:'CC BY-SA 3.0'},sourceUrls:['https://en.wiktionary.org/wiki/skate'],
  meanings:[{partOfSpeech:'verb',definitions:[{definition:'To glide over ice on skates.'}]}]
 }]}));
 await p.goto(base);
 await p.click('#check');
 await p.waitForSelector('#review-list p',{timeout:4000});
 assert.equal(await p.locator('#review-list').getByText('Too short').count(),1);
 assert.doesNotMatch(await p.innerText('#review-list'),/3 letters/);
 assert.deepEqual(await p.locator('#review-list strong').allTextContents(),['Sn','Kw','Nw','Bllo','Skate']);
 for(const width of [320,390,1050]){
  await p.setViewportSize({width,height:width===320?560:770});
  assert(await p.locator('#review').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await p.screenshot({path:'.qa/word-'+width+'.png'});
 }
 await p.close();
});

test('a fresh profile ignores prior game data and keeps its own identity on reload',async()=>{
 const p=await browser.newPage();
 p.setDefaultTimeout(6000);
 const oldId='5678'.repeat(8);
 let saves=0;
 await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 await p.route('**/api/history',r=>{
  if(r.request().postDataJSON().gameId===oldId)saves++;
  return r.continue();
 });
 await p.addInitScript(({id,board})=>{
  if(localStorage.getItem('qless-device'))return;
  localStorage.setItem('qless-device',id);
  localStorage.setItem('qless-tabletop-v5',JSON.stringify({dice:board}));
  localStorage.setItem('qless-outbox:'+id,JSON.stringify({op:'save',gameId:id,board,solvedAt:Date.now(),elapsedMs:20}));
 },{id:oldId,board});
 await p.goto(base);
 await p.waitForSelector('[data-die]');
 const id=await p.evaluate(()=>localStorage.getItem('noq-device'));
 assert.match(id,/^[0-9a-f]{32}$/);
 assert.notEqual(id,oldId);
 await p.reload();
 await p.click('#history-open');
 await p.getByText(/No games yet/).waitFor();
 assert.equal(await p.evaluate(()=>localStorage.getItem('noq-device')),id);
 assert.equal(await p.evaluate(()=>localStorage.getItem('qless-device')),oldId);
 assert.equal(saves,0);
 assert.equal(await p.locator('#move-game').count(),0);
 await p.close();
});

test('CHROMES shows an attributed base definition in results and Word Check',async()=>{
 const {assignDice}=await import('../dist/dice.mjs');
 const dice=assignDice(['.....R.','.....I.','...F.L.','CHROMES','...B...'].flatMap((row,y)=>
  [...row].flatMap((letter,x)=>letter==='.'?[]:[{letter,x,y}]))).map(d=>({...d,z:d.id}));
 const p=await browser.newPage({viewport:{width:390,height:780},reducedMotion:'reduce'});
 await p.addInitScript(dice=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice})),dice);
 await p.route('**/api.dictionaryapi.dev/**',r=>{
  const word=r.request().url().split('/').at(-1);
  if(word==='chromes')return r.fulfill({status:404});
  return r.fulfill({json:[{word,license:{name:'CC BY-SA 3.0'},sourceUrls:['https://en.wiktionary.org/wiki/'+word],
   meanings:[{partOfSpeech:'noun',definitions:[{definition:word==='chrome'?'Chromium.':'A sample definition.'}]}]}]});
 });
 await p.goto(base);
 const row=p.locator('#review-list li').filter({hasText:'Chromes'});
 await row.getByText('Form of chrome: Chromium.').waitFor({timeout:5000});
 assert.equal(await row.locator('a').getAttribute('href'),'https://en.wiktionary.org/wiki/chrome');
 await p.click('#keep-playing');
 await p.click('#check');
 await row.getByText('Form of chrome: Chromium.').waitFor({timeout:5000});
 assert.equal(await row.getByRole('link').innerText(),'base form');
 assert.equal(await row.getByRole('link').getAttribute('href'),'https://en.wiktionary.org/wiki/chrome');
 await p.close();
});

test('D and H use the existing dialogs without adding toolbar controls or visible hints',async()=>{
 const cells=[[2,4],[1,0],[0,1],[1,1],[1,4],[0,0],[3,0],[0,4],[6,6],[3,4],[2,0],[4,0]];
 const dice=board.map((die,i)=>({...die,x:cells[i][0]*60,y:cells[i][1]*60}));
 const p=await browser.newPage({viewport:{width:1024,height:780},reducedMotion:'reduce'});
 await p.addInitScript(dice=>localStorage.setItem('noq-tabletop-v1',JSON.stringify({dice})),dice);
 await p.route('**/api.dictionaryapi.dev/**',r=>r.abort());
 await p.goto(base);
 await p.waitForSelector('[data-die]');
 assert.equal(await p.locator('#shortcuts-toggle').count(),0);
 for(const [id,title,key] of [['check','Word Check','D'],['history-open','Game History','H']]){
  const button=p.locator('#'+id);
  assert.equal(await button.getAttribute('title'),title);
  assert.equal(await button.getAttribute('aria-keyshortcuts'),key);
  const hints=await button.evaluate(el=>['::before','::after'].map(side=>getComputedStyle(el,side).content));
  assert(!hints.includes('"'+key+'"'));
 }
 await p.keyboard.press('d');
 await p.waitForSelector('#review[open]');
 await p.keyboard.press('d');
 await p.waitForSelector('#review[open]',{state:'detached'});
 await p.keyboard.press('d');
 await p.waitForSelector('#review[open]');
 await p.keyboard.press('h');
 assert.equal(await p.locator('#history-dialog[open]').count(),0);
 await p.keyboard.press('Escape');
 await p.waitForSelector('#review[open]',{state:'detached'});
 await p.keyboard.press('h');
 await p.waitForSelector('#history-dialog[open]');
 await p.keyboard.press('d');
 assert.equal(await p.locator('#review[open]').count(),0);
 await p.keyboard.press('h');
 await p.waitForSelector('#history-dialog[open]',{state:'detached'});

 await p.click('#history-open');
 await p.click('#history-add');
 await p.keyboard.press('h');
 await p.click('#enter-board');
 await p.locator('#edit-grid button').first().click();
 await p.keyboard.press('d');
 await p.keyboard.press('h');
 assert.equal(await p.locator('#edit-grid').textContent(),'DH');
 assert.equal(await p.locator('#history-dialog[open]').count(),1);
 await p.keyboard.press('Escape');
 await p.waitForSelector('#history-dialog[open]',{state:'detached'});

 await p.click('#mode-together');
 await p.waitForSelector('#rooms[open]');
 await p.locator('#player-name').fill('');
 await p.locator('#player-name').pressSequentially('dh');
 assert.equal(await p.locator('#player-name').inputValue(),'dh');
 assert.equal(await p.locator('#review[open],#history-dialog[open]').count(),0);
 await p.click('#close-room');
 await p.waitForSelector('#rooms[open]',{state:'detached'});

 const die=p.locator('[data-die="0"]'),box=await die.boundingBox();
 await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await p.mouse.down();
 await p.keyboard.press('h');
 assert.equal(await p.locator('#history-dialog[open]').count(),0);
 await p.mouse.up();

 await p.setViewportSize({width:390,height:780});
 await p.reload();
 await p.waitForSelector('[data-die]');
 assert.equal(await p.locator('#shortcuts-toggle').count(),0);

 const rightmost=await p.locator('[data-die]').evaluateAll(dice=>
  dice.sort((a,b)=>b.getBoundingClientRect().x-a.getBoundingClientRect().x)[0].dataset.die);
 const moving=p.locator('[data-die="'+rightmost+'"]'),before=await moving.getAttribute('aria-label');
 await moving.press('ArrowRight');
 assert.notEqual(await moving.getAttribute('aria-label'),before);
 await p.keyboard.press('d');
 await p.waitForSelector('#review[open]');
 await p.close();
});

test('challenge board reactions are private, reversible, keyboard accessible and survive reload',{timeout:40000},async()=>{
 const {code}=await post(0,'create',{board,name:'Ari',elapsedMs:98000});
 const different=board.map(d=>({...d,x:d.y,y:d.x}));
 await post(1,'start',{code,name:'Bea'});
 await post(1,'submit',{code,board:different});
 await post(2,'start',{code,name:'Cam',showTime:false});
 await post(2,'submit',{code,board});
 const pages=[];
 async function context(i,width,height){
  const page=await browser.newPage({viewport:{width,height},isMobile:width<=400,hasTouch:width<=400,reducedMotion:'reduce'});
  pages.push(page);
  page.setDefaultTimeout(6000);
  await page.addInitScript(key=>localStorage.setItem('noq-device',key),keys[i]);
  await page.route('**/api.dictionaryapi.dev/**',r=>r.abort());
  await page.goto(base+'?challenge='+code);
  await page.waitForSelector('.player-board:nth-child(3)');
  return page;
 }
 const errors=[];
 const card=(page,label)=>page.locator('.player-board').filter({has:page.locator('.player-caption strong',{hasText:new RegExp('^'+label+'$')})});
 try{
  const ari=await context(0,1100,900),bea=await context(1,390,844),cam=await context(2,390,844);
  for(const p of pages)p.on('pageerror',e=>errors.push(e.message));
  const beaButton=ari.getByRole('button',{name:'Like Bea’s board'});
  assert.equal(await beaButton.getAttribute('aria-pressed'),'false');
  const reactionStyle=button=>button.evaluate(el=>{
   const style=getComputedStyle(el),icon=getComputedStyle(el.querySelector('.icon'));
   const count=getComputedStyle(el.querySelector('.like-count'));
   const {width,height}=el.getBoundingClientRect();
   return {frame:[style.backgroundColor,style.borderColor,count.color,width,height],heart:icon.fill};
  });
  const unlikedStyle=await reactionStyle(beaButton);
  assert.equal(unlikedStyle.heart,'none');
  assert.equal(await card(ari,'You').locator('button.board-like').count(),0);
  await ari.screenshot({path:'.qa/board-likes-desktop-unliked.png'});
  await bea.screenshot({path:'.qa/board-likes-mobile-unliked.png'});
  await beaButton.focus();
  await ari.keyboard.press('Space');
  await ari.waitForFunction(()=>document.querySelector('button[aria-label="Like Bea’s board"]').getAttribute('aria-pressed')==='true');
  assert.equal(await beaButton.getAttribute('aria-pressed'),'true');
  const likedStyle=await reactionStyle(beaButton);
  assert.deepEqual(likedStyle.frame,unlikedStyle.frame);
  assert.notEqual(likedStyle.heart,'none');
  assert(await beaButton.evaluate(el=>el.matches(':focus-visible')&&getComputedStyle(el).outlineStyle==='solid'));
  assert.equal(await card(ari,'Bea').locator('.like-count').textContent(),'1');
  assert.equal(await card(ari,'Bea').locator('.like-summary').textContent(),'1 like');
  // A separate completed browser likes the same board; the existing
  // comparison poll refreshes the first browser without reloading.
  const camButton=cam.getByRole('button',{name:'Like Bea’s board'});
  await camButton.click();
  await cam.waitForFunction(()=>document.querySelector('button[aria-label="Like Bea’s board"]').getAttribute('aria-pressed')==='true');
  await ari.waitForFunction(()=>document.querySelector('button[aria-label="Like Bea’s board"] .like-count')?.textContent==='2',{},{timeout:18000});
  assert.equal(await card(ari,'Bea').locator('.like-summary').textContent(),'2 likes');
  // Show the ordinary selected state in the PR, independently of keyboard focus.
  await beaButton.evaluate(el=>el.blur());
  await ari.screenshot({path:'.qa/board-likes-desktop-liked.png'});
  await bea.reload();await bea.waitForSelector('.player-board:nth-child(3)');
  assert.equal(await card(bea,'You').locator('.like-count').textContent(),'2');
  const incoming=await card(bea,'You').locator('.like-summary').textContent();
  assert.equal(incoming,'2 likes');
  assert.doesNotMatch(await card(bea,'You').locator('.board-likes').textContent(),/Ari|Cam|Liked by/);
  const ariButton=bea.getByRole('button',{name:'Like Ari’s board'});
  // A failed write leaves the original state and gives a clear retry message.
  const blockLike=route=>route.request().postDataJSON()?.op==='like'?route.abort():route.continue();
  await bea.route('**/api/challenge',blockLike);
  await ariButton.click();await bea.waitForSelector('.like-error:not(:empty)');
  assert.equal(await ariButton.getAttribute('aria-pressed'),'false');
  assert.match(await card(bea,'Ari').locator('.like-error').textContent(),/Try again/);
  await bea.unroute('**/api/challenge',blockLike);
  // The server can commit before the network response goes missing. A
  // replay is the same desired state, not a second toggle or second like.
  const loseLikeResponse=async route=>{
   if(route.request().postDataJSON()?.op!=='like')return route.continue();
   assert((await route.fetch()).ok());await route.abort();
  };
  await bea.route('**/api/challenge',loseLikeResponse);
  await ariButton.click();await bea.waitForSelector('.like-error:not(:empty)');
  assert.equal(await ariButton.getAttribute('aria-pressed'),'false');
  await bea.unroute('**/api/challenge',loseLikeResponse);
  await ariButton.click();
  await bea.waitForFunction(()=>document.querySelector('button[aria-label="Like Ari’s board"]').getAttribute('aria-pressed')==='true');
  assert.equal(await card(bea,'Ari').locator('.like-error').textContent(),'');
  assert.equal(await ariButton.getAttribute('aria-pressed'),'true');
  assert.equal(await card(bea,'Ari').locator('.like-count').textContent(),'1');
  await bea.screenshot({path:'.qa/board-likes-mobile-liked.png'});
  async function checkCorners(page,name){
   const row=card(page,name);
   const like=await row.locator('.board-like').boundingBox();
   const full=await row.locator('.compare-board .icon').boundingBox();
   const frame=await row.locator('.compare-frame').boundingBox();
   const image=await row.locator('.game-board').boundingBox();
   assert(like&&full&&frame&&image);
   assert(like.height>=44&&like.width>=44);
   assert(Math.abs(like.x-frame.x)<2&&Math.abs(like.y+like.height-frame.y-frame.height)<2);
   assert(frame.x+frame.width-full.x-full.width<=15&&full.x>like.x+like.width);
   assert(Math.abs(like.y+like.height/2-full.y-full.height/2)<=1);
   assert(image.y+image.height<=like.y+1);
  }
  await checkCorners(ari,'Bea');
  for(const width of [320,390]){
   await bea.setViewportSize({width,height:844});
   await checkCorners(bea,'Ari');
   await checkCorners(bea,'You');
   assert(await bea.locator('#challenge-dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await bea.reload();await bea.waitForSelector('.player-board:nth-child(3)');
  assert.equal(await ariButton.getAttribute('aria-pressed'),'true');
  await ariButton.click();
  await bea.waitForFunction(()=>document.querySelector('button[aria-label="Like Ari’s board"]').getAttribute('aria-pressed')==='false');
  assert.equal(await card(bea,'Ari').locator('.like-count').textContent(),'0');
  await bea.reload();await bea.waitForSelector('.player-board:nth-child(3)');
  assert.equal(await ariButton.getAttribute('aria-pressed'),'false');
  // Heart activation must never open the existing word-inspection dialog.
  assert.equal(await bea.locator('#challenge-dialog').getAttribute('data-view'),'boards');
  await card(bea,'Ari').locator('.compare-board').click();
  await bea.waitForSelector('.board-details');
  await bea.click('#challenge-back');await bea.waitForSelector('.player-board:nth-child(3)');
  assert.equal(await card(bea,'You').locator('.like-count').textContent(),'2');
  assert.deepEqual(errors,[]);
 }finally{await Promise.all(pages.map(p=>p.close()))}
});
