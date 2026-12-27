import {test} from 'node:test';
import assert from 'node:assert/strict';
import {backup,restore} from '../dist/transfer.mjs';
import {createArchive,deviceId} from '../dist/history.mjs';
import {win,key} from './edge-runtime.cjs';
function store(entries={},failOn){
 return Object.assign(Object.create({
  getItem(k){return this[k]??null},setItem(k,v){if(k===failOn)throw Error('quota');this[k]=v},removeItem(k){delete this[k]}
 }),entries);
}
test('encrypted portable credentials, pending solves, active board and tab-scoped seats',async()=>{
 const storage=store({'another-app':'ignored','qless-unknown':'ignored','qless-name':'Player',
  'qless-tabletop-v5':JSON.stringify({dice:win}),['qless-submission:'+key(8)]:JSON.stringify({board:win,finishedAt:15})});
 const device=deviceId(storage);
 const session=store({['qless-seat:'+key(9)]:JSON.stringify({token:key(1),name:'A'})});
 const archive=createArchive(storage,async()=>{throw Error('unavailable')});
 await archive.record(key(3),win,14,12);
 const {file,code}=await backup(storage,session);
 assert.ok(!(await file.text()).includes(device));
 const dest=store(),tab=store();
 const links=await restore(file,code,dest,tab);
 assert.deepEqual(links,['?challenge='+key(8),'?room='+key(9)]);
 assert.equal(deviceId(dest),device);assert.equal(dest['qless-unknown'],undefined);
 assert.equal(dest['another-app'],undefined);assert.equal(tab['qless-seat:'+key(9)],session['qless-seat:'+key(9)]);
 assert.equal(dest['qless-seat:'+key(9)],undefined);
 const saved=[];
 const moved=createArchive(dest,async item=>saved.push(item));
 assert.equal(moved.unsaved,1);await moved.flush();await moved.flush();
 assert.equal(moved.unsaved,0);assert.equal(saved.length,1);
 assert.equal(archive.unsaved,1);
 await assert.rejects(restore(file,code,dest,tab),/occupied/);
 const truncated=new Blob([file.slice(0,-1)]);
 await assert.rejects(restore(truncated,code,store(),store()));
 await assert.rejects(restore(file,(await backup(storage,session)).code,store(),store()));
 const target=store({},'qless-device'),other=store();
 await assert.rejects(restore(file,code,target,other),/quota/);
 assert.deepEqual(Object.keys(target),[]);assert.deepEqual(Object.keys(other),[]);
});
test('an outage leaves queued games visible and stops the first failed batch',async()=>{
 const storage=store();
 for(let i=0;i<25;i++)storage['qless-outbox:'+key(i)+':a']=JSON.stringify({op:'save',gameId:key(i),board:win,solvedAt:i,elapsedMs:0});
 let calls=0;
 const archive=createArchive(storage,async()=>{calls++;throw Error('quota')});
 await archive.flush();assert.equal(calls,2);
 const result=await archive.list(0);
 assert.equal(result.games.length,25);assert.ok(result.localOnly);assert.equal(archive.unsaved,25);
});
test('a rejected older layout remains portable and does not block valid solves',async()=>{
 const storage=store();
 for(let i=0;i<4;i++)storage['qless-outbox:'+key(i)+':0,0,A']=JSON.stringify({op:'save',gameId:key(i),board:win,solvedAt:i,elapsedMs:0});
 let attempts=0;
 const archive=createArchive(storage,async item=>{
  attempts++;
  if(item.gameId===key(0))throw Object.assign(Error('different dictionary'),{status:400});
 });
 await archive.flush();await archive.flush();
 assert.equal(attempts,4);assert.equal(archive.blocked,1);assert.equal(archive.unsaved,1);
});
test('restoration cannot replace a first-launch board after a move',async()=>{
 const storage=store({'qless-device':key(2),'qless-tabletop-v5':'{"dice":[]}'});
 const session=store({'noq-first-board':JSON.stringify(Object.entries(storage))});
 const {file,code}=await backup(store({'qless-device':key(3)}),store());
 storage['qless-tabletop-v5']=JSON.stringify({dice:win});
 await assert.rejects(restore(file,code,storage,session),/occupied/);
 assert.equal(storage['qless-device'],key(2));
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
