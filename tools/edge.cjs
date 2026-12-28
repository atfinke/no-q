const {test}=require('node:test');
const assert=require('node:assert/strict');
const {runtime,key,board,win}=require('./edge-runtime.cjs');
const delay=t=>new Promise(r=>setTimeout(r,t));
test('Cloudflare assets, SQLite room and D1 solve',{timeout:40000},async t=>{
 const {mf,call,db,url,connect}=await runtime();
 t.after(()=>mf.dispose());
 const h=await call(1,{op:'create',board,name:'Alex'});
 const a=await connect(h);t.after(a.close);
 const guest=await call(2,{op:'join',code:h.code,name:'Bea'});
 const b=await connect(guest);t.after(b.close);
 const lease=key(3);
 assert.equal((await a.act({op:'grab',i:11,lease})).locks[11],h.id);
 const drop=await a.act({op:'drop',i:11,lease,x:5,y:4});
 assert.equal(drop.wins.length,1);
 await b.until(m=>m.solvedAt&&!m.pendingSave,0);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM qsolutions').first()).n,2);
});

test('competing gestures, late motion, reconnect, hidden credentials, origin and asset isolation',async t=>{
 const {mf,url,call,connect}=await runtime();
 t.after(()=>mf.dispose());
 const home=await (await fetch(url)).text();
 assert.match(home,/rel="canonical" href="https:\/\/noq.andrewfinke.com\//);
 for(const path of ['server/config.mjs','transfer.html','transfer-ui.mjs','transfer.mjs']){
  assert.equal((await fetch(url+path)).status,404);
 }
 for(const name of ['wordlist.txt','images/home.png','images/together.png','images/challenge.png','manifest.webmanifest']){
  assert.equal((await fetch(url+name)).status,200,name);
 }
 const notice=await fetch(url+'wordlist-notice.txt');
 assert.equal(notice.status,200);
 assert.equal(await notice.text(),require('node:fs').readFileSync('docs/ESDB-NOTICE.txt','utf8'));
 const h=await call(1,{op:'create',board,name:'Alex'});
 const g=await call(2,{op:'join',code:h.code});
 const a=await connect(h),b=await connect(g);
 assert.match(await (await fetch(url+'?room='+h.code+'&from='+h.id)).text(),/Join Alex’s game/);
 const [first,second]=await Promise.all([a,b].map((c,i)=>c.act({op:'grab',lease:key(i),i:1})));
 assert.equal(first.locks[1],second.locks[1]);
 assert.equal([first,second].filter(r=>!!r.notice).length,1);
 const i=first.locks[1]===h.id?0:1;
 const [owner,other]=i?[b,a]:[a,b];
 const seat=i?g:h;
 const drag={op:'motion',cursorSeq:1,lease:key(i),cursor:{x:2,y:3,pose:{x:2,y:3,i:1,lift:1,tilt:0,pitch:0}}};
 const motion=other.until(m=>m.motion===seat.id);
 owner.send(drag);await motion;
 const free=other.until(m=>m.locks&&!m.locks[1]);
 owner.socket.terminate();await free;
 const resumed=await connect(seat);
 const lock={lease:key(4),i:1};
 await resumed.act({op:'grab',...lock});
 await resumed.act({op:'drop',...lock,x:8,y:6});
 const start=other.messages.length;
 resumed.send({...drag,lease:key(4),cursorSeq:2});
 await resumed.act({op:'grab',...lock});
 await resumed.act({op:'release',...lock});
 assert.ok(!other.messages.slice(start).some(m=>m.motion));
 assert.ok(!JSON.stringify(other.messages).includes(seat.token));
 resumed.close();other.close();
});
test('a new room keeps accepted moves through a Worker upgrade and rollback',{timeout:40000},async()=>{
 const {mkdtempSync}=require('node:fs');
 const path=mkdtempSync(require('node:os').tmpdir()+'/noq-redeploy-');
 let code,token,id;
 for(let version=0;version<3;version++){
  const {mf,call,connect,url}=await runtime(path,version===0,null,version===1);
  try{
   const home=await (await fetch(url)).text();
   assert.equal(home.includes('Play No Q today'),version===1);
   if(!version){
    await call(1,{op:'join',code:key(42)},'room',404);
    await call(1,{op:'resume',code:key(42),token:key(43)},'room',404);
    ({code,token,id}=await call(1,{op:'create',board,name:'Alex'}));
   }
   const action={op:'resume',code,token};
   await call(2,action,'room',401);
   const seat=await call(1,action);
   assert.equal(seat.id,id);assert.deepEqual(seat.locks,{});
   const client=await connect({...seat,token});
   if(!version){
    await client.act({op:'grab',lease:key(4),i:11});
    const moved=await client.act({op:'drop',lease:key(4),i:11,x:8,y:6});
    assert.equal(moved.v,1);
   }else{
    assert.equal(seat.v,version);assert.equal(seat.board[11].x,480);
    if(version===1){
     await client.act({op:'grab',lease:key(5),i:1});
     const moved=await client.act({op:'drop',lease:key(5),i:1,x:8,y:5});
     assert.equal(moved.v,2);
    }else assert.equal(seat.board[1].y,300);
   }
   client.close();await delay(30);
  }finally{await mf.dispose()}
 }
});
test('private Solo records and a shared challenge survive duplicate saves',async t=>{
 const {mf,db,call,url}=await runtime();t.after(()=>mf.dispose());
 const save={op:'save',gameId:key(6),board:win,elapsedMs:12,solvedAt:Date.now()};
 for(let i=0;i<2;i++)await call(1,save,'history');
 assert.equal((await call(1,{op:'records'},'history')).entries.length,1);
 assert.equal((await call(2,{op:'records'},'history')).entries.length,0);
 const {code}=await call(1,{op:'create',board:win,name:'Alex'},'challenge');
 const preview=await fetch(url+'?challenge='+code);
 assert.match(preview.headers.get('cache-control'),/no-store/);
 assert.match(await preview.text(),/Alex challenged you to No Q/);
 await call(2,{op:'compare',code},'challenge',403);
 await call(2,{op:'start',code,showTime:false},'challenge');
 await Promise.all([0,1].map(()=>call(2,{op:'submit',code,board:win},'challenge')));
 const {solutions}=await call(1,{op:'compare',code},'challenge');
 assert.equal(solutions.length,2);assert.equal(solutions[1].elapsedMs,null);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM qcompletions').first()).n,1);
 const guestId=solutions[1].boardId;
 await call(3,{op:'like',code,boardId:'host',liked:true},'challenge',403);
 await Promise.all([0,1].map(()=>call(2,{op:'like',code,boardId:'host',liked:true},'challenge')));
 await call(1,{op:'like',code,boardId:guestId,liked:true},'challenge');
 const liked=(await call(1,{op:'compare',code,includeLikes:true},'challenge')).solutions;
 assert.deepEqual(liked.map(s=>s.likes),[{count:1,liked:false},{count:1,liked:true}]);
 assert(!JSON.stringify(liked).includes('likedBy'));
 await call(2,{op:'like',code,boardId:'host',liked:false},'challenge');
 const open=await call(1,{op:'open',code,likeBoards:['host',guestId]},'challenge');
 assert.deepEqual(open.likes,{host:{count:0,liked:false},[guestId]:{count:1,liked:true}});
});
test('the bound rate limiter refuses creation 13 from one address before allocating a room',async t=>{
 const {mf,call}=await runtime();t.after(()=>mf.dispose());
 for(let i=0;i<12;i++)await call(1,{op:'create',board});
 await call(1,{op:'create',board},'room',429);
});
