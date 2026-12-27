import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roomLink} from '../dist/room-link.mjs';

test('even a flapping server that sends a greeting exhausts the retry budget',t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
 const sockets=[],states=[];
 const globals=Object.getOwnPropertyDescriptors(globalThis);
 t.after(()=>{
  for(const key of ['WebSocket','document','location']){
   if(globals[key])Object.defineProperty(globalThis,key,globals[key]);
   else delete globalThis[key];
  }
 });
 globalThis.location=new URL('https://example.org/');
 globalThis.document={hidden:false};
 globalThis.WebSocket=class{
  constructor(url,protocol){
   assert.equal(url.protocol,'wss:');assert.ok(!url.search.includes('private'));
   assert.equal(protocol[1],'seat.private');sockets.push(this);this.readyState=1;
  }
  close(){this.onclose({code:1006})}
 };
 const link=roomLink({code:'a'.repeat(32),token:'private'},{snapshot:()=>{},health:s=>states.push(s)});
 for(let i=0;i<6;i++){
  const current=sockets[i];
  current.onmessage({data:'{"v":0}'});current.close();t.mock.timers.tick(9000);
 }
 link.resume();t.mock.timers.tick(60000);
 assert.equal(sockets.length,6);
 assert.equal(states.at(-1),'closed');
});
