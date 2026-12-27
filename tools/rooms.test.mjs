import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localDB} from './local-db.mjs';
import worker from '../dist/server/index.js';
import {testRooms} from './test-rooms.mjs';
import {win,key,board} from './edge-runtime.cjs';

async function setup(t,initial=board){
 const db=localDB();
 t.after(()=>db.close());
 const {admit,env}=testRooms(db);
 const host=await admit({op:'create',board:initial,name:'Alex'},key(1));
 const guest=await admit({op:'join',code:host.code,name:'Ren'},key(2));
 return {host,guest,admit,env,code:host.code};
}

test('Together previews name only the sender and leave the roster unchanged',async t=>{
 const {host,guest,code,admit,env}=await setup(t);
 const other=await admit({op:'create',board,name:'Elsewhere'});
 async function read(from,expected){
  const page=await worker.fetch(new Request('https://example.test/?room='+code+'&from='+from),env);
  const html=await page.text();
  assert.equal(html.match(/property="og:title" content="([^"]+)"/)[1],expected);
  assert(![host.token,guest.token,code,host.id,guest.id,'Elsewhere'].some(k=>html.includes(k)));
  assert.equal(page.headers.get('cache-control'),'private, no-store');
 }
 const before=host.room.snapshot();
 await read(host.id,'Join Alex’s game');
 await read(guest.id,'Join Ren’s game');
 await read(other.id,'Join the game');
 await read('NoName','Join the game');
 assert.deepEqual(host.room.snapshot(),before);
 await admit({op:'leave',code,token:guest.token},key(2));
 await read(guest.id,'Join the game');
 host.room.state.expires=0;
 await read(host.id,'Join the game');
});

test('competing grabs, occupied drops and rerolls resolve on the same board',async t=>{
 const {host,guest}=await setup(t);
 await host.send('grab',{i:0});
 assert.match((await guest.send('grab',{i:0})).notice,/holding/);
 assert.match((await guest.send('roll',{board})).notice,/Wait/);
 const drop=await host.send('drop',{i:0,x:5,y:1});
 assert.equal(new Set(drop.board.map(d=>d.x+','+d.y)).size,12);
 assert.deepEqual(guest.ws.last.board,drop.board);
 const next=await guest.send('roll',{board});
 assert.notEqual(next.gameId,host.gameId);
 assert.equal(next.startedAt,next.round);
 assert.match((await host.send('grab',{i:1})).notice,/rerolled/);
});

test('compact layouts retain their position and distant drops are clamped',async t=>{
 const initial=[...'MVHDRXWCCOAA'].map((letter,id)=>({letter,id,x:(id%4+7)*60,y:(Math.floor(id/4)+5)*60,z:id}));
 const {host}=await setup(t,initial);
 assert.deepEqual(host.board,initial);
 await host.send('grab',{i:0});
 const drop=await host.send('drop',{i:0,x:-25,y:30});
 assert.deepEqual([drop.board[0].x,drop.board[0].y],[-120,1020]);
});

test('a stale motion cannot restore a hidden cursor',async t=>{
 const {host,guest}=await setup(t);
 const cursor={x:1,y:2};
 await host.send('motion',{cursorSeq:3,cursor});
 await host.send('motion',{cursorSeq:4,cursor:null});
 await host.send('motion',{cursorSeq:3,cursor});
 assert.deepEqual(guest.ws.last,{motion:host.id,cursor:null});
});

test('a socket can change only its own name',async t=>{
 const {host,guest}=await setup(t);
 await host.send('name',{name:'  Lavender  ',id:guest.id});
 assert.deepEqual(guest.ws.last.peers.map(p=>p.name),['Lavender','Ren']);
});

test('a solve waits for the final release and reroll clears the shared timer',async t=>{
 const {host,guest}=await setup(t);
 await host.send('grab',{i:11});await guest.send('grab',{i:0});
 assert.equal((await host.send('drop',{i:11,x:5,y:4})).solvedAt,null);
 const r=await guest.send('release',{i:0});
 assert.ok(Number.isFinite(r.solvedAt));
 for(const p of [host,guest]){
  assert.equal(p.ws.last.solvedAt,r.solvedAt);
  assert.deepEqual(p.ws.last.board,r.board);
 }
 assert.equal((await host.send('roll',{board})).solvedAt,null);
});

test('resume replaces just one connection and releases its abandoned locks',async t=>{
 const {host,guest,code,admit}=await setup(t);
 await host.send('grab',{i:1});await guest.send('grab',{i:0});
 const resume={op:'resume',code,token:guest.token};
 await admit(resume,key(3),401);
 const refreshed=await admit(resume,key(2));
 assert.equal(refreshed.id,guest.id);
 assert.equal(guest.ws.readyState,3);
 assert.deepEqual(host.ws.last.locks,{1:host.id});
 await admit({...resume,op:'leave'},key(2));
 await admit({op:'leave',code,token:host.token},key(1));
 const next=await admit({op:'join',code},key(3));
 assert.equal(next.id[0],'0');
 assert.deepEqual(next.ws.last.locks,{});
});

test('a duplicate placement cannot move a newer grab',async t=>{
 const {host}=await setup(t);
 const old={i:0,lease:key(7)},fresh={i:0,lease:key(8)};
 await host.send('grab',old);
 const placed=await host.send('drop',{...old,x:3,y:1});
 await host.send('grab',fresh);
 const duplicate=await host.send('drop',{...old,x:0,y:0});
 assert.match(duplicate.notice,/no longer held/);
 assert.deepEqual(duplicate.board,placed.board);
 assert.equal(duplicate.locks[0],host.id);
});

test('returning to an accepted layout preserves the first win and timer',async t=>{
 const {host,guest}=await setup(t,win);
 assert.equal(host.wins.length,1);
 await host.send('grab',{i:11});
 await host.send('drop',{i:11,x:6,y:4});
 await guest.send('grab',{i:11});
 const back=await guest.send('drop',{i:11,x:5,y:4});
 assert.deepEqual(back.wins,host.wins);
 assert.equal(back.solvedAt,host.solvedAt);
});
