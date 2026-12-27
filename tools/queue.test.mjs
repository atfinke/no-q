import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createArchive} from '../dist/history.mjs';
import {win,key} from './edge-runtime.cjs';
function store(){
 return Object.create({
  getItem(k){return this[k]??null},setItem(k,v){this[k]=v},removeItem(k){delete this[k]}
 });
}
test('an outage leaves queued games visible and stops the first failed batch',async()=>{
 const storage=store();
 for(let i=0;i<25;i++)storage['noq-outbox:'+key(i)+':a']=JSON.stringify({op:'save',gameId:key(i),board:win,solvedAt:i,elapsedMs:0});
 let calls=0;
 const archive=createArchive(storage,async()=>{calls++;throw Error('quota')});
 await archive.flush();assert.equal(calls,2);
 const result=await archive.list(0);
 assert.equal(result.games.length,25);assert.ok(result.localOnly);assert.equal(archive.unsaved,25);
});
test('a rejected layout stays on the device and does not block valid solves',async()=>{
 const storage=store();
 for(let i=0;i<4;i++)storage['noq-outbox:'+key(i)+':0,0,A']=JSON.stringify({op:'save',gameId:key(i),board:win,solvedAt:i,elapsedMs:0});
 let attempts=0;
 const archive=createArchive(storage,async item=>{
  attempts++;
  if(item.gameId===key(0))throw Object.assign(Error('different dictionary'),{status:400});
 });
 await archive.flush();await archive.flush();
 assert.equal(attempts,4);assert.equal(archive.blocked,1);assert.equal(archive.unsaved,1);
});
test('a lost response under a prior dictionary only acknowledges the matching committed game',async t=>{
 const {historyApi}=await import('../worker/api.mjs');
 const {localDB}=await import('./local-db.mjs');
 const db=localDB();t.after(()=>db.close());
 const send=(gameId,allowed)=>historyApi(new Request('https://example.org/api/history',{
  method:'POST',headers:{'content-type':'application/json','X-Qless-Device':key(4)},
  body:JSON.stringify({op:'save',board:win,gameId,solvedAt:200,elapsedMs:1})
 }),db,()=>allowed);
 assert.equal((await send(key(5),true)).status,200);
 assert.equal((await send(key(5),false)).status,200);
 assert.equal((await send(key(6),false)).status,400);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM qsolutions').bind().first()).n,1);
});
