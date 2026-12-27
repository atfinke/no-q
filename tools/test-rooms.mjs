// Use the real HTTP admissions, room state machine and WebSocket frames in
// unit tests. Only the storage, alarm clock and socket transport are in memory.
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import {RoomSession} from '../worker/room.mjs';

export function testRooms(DB){
 const sessions=new Map();
 const rooms={getByName(code){
  if(!sessions.has(code)){
   const store={read:()=>null,write(){},schedule(){},wait(){},clear:()=>sessions.delete(code)};
   sessions.set(code,new RoomSession(store,DB));
  }
  return sessions.get(code);
 }};
 const env={DB,rooms};
 async function admit(body,device='a'.repeat(32),status=200){
  const response=await worker.fetch(new Request('https://example.test/api/room',{
   method:'POST',headers:{'content-type':'application/json','X-Qless-Device':device},
   body:JSON.stringify(body)
  }),env);
  const seat=await response.json();
  assert.equal(response.status,status,seat.error);
  if(status!==200||seat.left)return seat;
  const room=rooms.getByName(seat.code);
  const token=seat.token??body.token;
  assert.equal(room.authorize(token),seat.id);
  const ws={readyState:1,send:msg=>ws.last=JSON.parse(msg),close:()=>ws.readyState=3,
   serializeAttachment:v=>ws.data=structuredClone(v),deserializeAttachment:()=>structuredClone(ws.data)};
  room.connect(ws,seat.id);
  await room.busy;
  let seq=0;
  async function send(op,changes={}){
   room.message(ws,JSON.stringify({op,seq:++seq,lease:'1'.repeat(32),round:seat.round,...changes}));
   const result=ws.last;
   await room.busy;
   return result;
  }
  return {...seat,token,send,ws,room};
 }
 return {admit,env};
}
