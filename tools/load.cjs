// Isolated simulator only. Never accepts a remote URL or real credentials.
const {runtime,key,board,win}=require('./edge-runtime.cjs');
const assert=require('node:assert/strict');
const {once}=require('node:events');
async function main(){
 const metrics={read:0,written:0,roomPuts:0},samples={},clients=[];
 const {mf,db,call,connect}=await runtime(null,true,metrics);
 const numbers=n=>Array.from({length:n},(_,i)=>i);
 let errors=0;
 async function measure(name,task){
  const t=performance.now();
  try{return await task()}catch(e){errors++;throw e}
  finally{(samples[name]??=[]).push(performance.now()-t)}
 }
 const open=async seat=>{const client=await connect(seat);clients.push(client);return client};
 async function size(){
  const {meta}=await db.prepare('SELECT COUNT(*) n FROM qsolutions').all();
  return meta.size_after;
 }
 try{
  const before=await size();
  const {code}=await call(1000,{op:'create',name:'Host',board:win},'challenge');
  const hosts=await Promise.all(numbers(16).map(i=>call(i,{op:'create',board})));
  const players=await Promise.all(hosts.map(open));
  const guests=await Promise.all(hosts.map((host,i)=>measure('join',async()=>open(await call(i+100,{op:'join',code:host.code})))));
  async function play(client,i){
   const lease=key(90+i);
   await client.act({op:'grab',i:11,lease});
   for(let j=0;j<12;j++){
    const moved=guests[i].until(m=>m.motion&&m.cursor.x===j);
    await measure('motion',async()=>{
     client.send({op:'motion',cursorSeq:j,lease,cursor:{x:j,y:2,pose:{i:11,x:j,y:2,tilt:1,lift:1,pitch:1}}});
     await moved;
    });
    await new Promise(r=>setTimeout(r,50));
   }
   await measure('drop',()=>client.act({op:'drop',lease,i:11,x:5,y:4}));
   await client.until(m=>m.solvedAt&&!m.pendingSave,0);
  }
  async function challenge(i){
   const submit=(op,data={})=>call(1001+i,{op,code,...data},'challenge');
   await submit('open');await submit('start');
   await measure('save',()=>submit('submit',{board:win,ackOnly:true}));
  }
  async function flood(){
   for(let j=0;j<8;j++)await Promise.all(numbers(8).map(i=>challenge(j*8+i)));
  }
  await Promise.all([flood(),...players.map(play)]);
  const page=await call(1000,{op:'compare',code},'challenge');
  const next=await call(1000,{op:'compare',code,offset:page.solutions.length},'challenge');
  assert.equal(page.solutions.length+next.solutions.length,65);
  const hot=await call(500,{op:'create',board});
  const seats=await Promise.all(numbers(7).map(i=>measure('burstJoin',()=>call(i+501,{op:'join',code:hot.code}))));
  seats.unshift(hot);
  await call(509,{op:'join',code:hot.code},'room',409);
  for(let j=0;j<3;j++){
   const peers=await Promise.all(seats.map(seat=>measure('burstConnect',()=>open(seat))));
   await Promise.all(peers.map(p=>{const done=once(p.socket,'close');p.close();return done}));
  }
  const result=await db.prepare('SELECT (SELECT COUNT(*) FROM qsolutions) games,(SELECT COUNT(*) FROM qcompletions) solves').first();
  assert.equal(result.games,32);assert.equal(result.solves,64);
  const growth=(await size())-before;
  const p95=Object.fromEntries(Object.entries(samples).map(([k,s])=>[k,Math.round(s.sort((a,b)=>a-b)[Math.ceil(s.length*.95)-1])]));
  console.log(JSON.stringify({rooms:hosts.length,challenge:result.solves,errors,p95Ms:p95,metrics,dbGrowthBytes:growth}));
  assert.ok(metrics.roomPuts>=16&&metrics.read>0&&metrics.written>0);
 }finally{
  for(const c of clients)c.close();
  await mf.dispose();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
