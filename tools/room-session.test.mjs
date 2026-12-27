import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RoomSession} from '../worker/room.mjs';
import {handle,socketSeat} from '../worker/handler.mjs';
import {board,key} from './edge-runtime.cjs';
import {localDB} from './local-db.mjs';

async function setup(t){
 const db=localDB();t.after(()=>db.close());
 let data=null,writes=0,alarm;
 const store={read:()=>structuredClone(data),write:s=>{data=structuredClone(s);writes++},
  wait:()=>{},schedule:ms=>alarm=ms,clear:()=>data=null};
 let room=new RoomSession(store,db);
 const sockets=[];
 async function client(i){
  const seat=await room.seat({op:i===1?'create':'join',code:key(0),board,name:'Player '+i},key(i));
  const ws={readyState:1,send:m=>ws.last=JSON.parse(m),close:()=>ws.readyState=3,
   serializeAttachment:v=>ws.data=structuredClone(v),deserializeAttachment:()=>structuredClone(ws.data)};
  sockets.push(ws);room.connect(ws,seat.id);
  let seq=0;
  return {ws,id:seat.id,send:(op,changes={})=>{
   room.message(ws,JSON.stringify({op,round:seat.round,seq:++seq,lease:key(i),i:11,...changes}));
   return ws.last;
  }};
 }
 const a=await client(1),b=await client(2);
 return {a,b,db,get room(){return room},get writes(){return writes},get alarm(){return alarm},
  wake:()=>room=new RoomSession(store,db,sockets),expired:()=>data.expires=1};
}
test('a quiet room rehydrates locks from socket attachments without persisting any motion',async t=>{
 const f=await setup(t),{a,b}=f;
 const start=f.writes;
 a.send('grab');
 f.wake();
 assert.equal(b.send('grab').locks[11],a.id);
 for(let i=0;i<20;i++)a.send('motion',{cursorSeq:i,cursor:{x:i,y:1,pose:{i:11,x:i,y:0,lift:1,tilt:0,pitch:0}}});
 assert.equal(b.ws.last.cursor.x,19);
 assert.equal(f.writes,start);
 a.send('drop',{x:7,y:6});
 assert.equal(f.writes,start+1);
 a.send('motion',{cursorSeq:21,cursor:{x:4,y:1,pose:{i:11,x:4,y:0,lift:1,tilt:0,pitch:0}}});
 assert.equal(b.ws.last.motion,undefined);
 assert.equal(f.wake().snapshot().board[11].y,360);
 b.send('grab');b.ws.close();f.room.disconnect(b.ws);
 assert.deepEqual(f.room.locks(),{});
 f.expired();await f.wake().alarm();
 assert.equal(f.wake().state,null);
});
test('last release commits a win and ambiguous D1 acknowledgement survives eviction and expiry',async t=>{
 const f=await setup(t),{a,b,db}=f;
 const prepare=db.prepare;let attempts=0;
 db.prepare=sql=>({bind:(...args)=>({run:async()=>{
  if(sql.includes('qsolutions'))attempts++;
  await prepare(sql).bind(...args).run();throw Error('simulated lost response');
 }})});
 b.send('grab',{i:0});a.send('grab');
 assert.equal(a.send('drop',{x:5,y:4}).wins.length,0);
 assert.equal(b.send('release',{i:0}).pendingSave,true);
 await f.room.busy;
 assert.equal(f.room.state.failures,1);
 const retry=f.alarm;
 f.expired();await f.wake().alarm();
 assert.equal(f.alarm,retry);assert.equal(attempts,1);
 db.prepare=prepare;
 t.mock.timers.enable({apis:['Date'],now:retry+1});
 await f.wake().alarm();
 assert.equal(f.room.state.deliveries.length,0);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM qsolutions').bind().first()).n,2);
 await f.room.alarm();
 assert.equal(f.room.state,null);
});
test('room creation is limited before allocating an object and cross-origin sockets are refused',async()=>{
 const req=new Request('https://example.org/api/room',{method:'POST',headers:{'Content-Type':'application/json','X-Qless-Device':key(1)},body:JSON.stringify({op:'create',board})});
 const res=await handle(req,{CREATE_LIMIT:{limit:async()=>({success:false})}});
 assert.equal(res.status,429);
 const ws=new Request('https://example.org/api/socket?room='+key(1),{headers:{Origin:'https://other.org',Upgrade:'websocket','Sec-WebSocket-Protocol':'noq.v1,seat.'+key(2)}});
 assert.equal(socketSeat(ws),null);
});
