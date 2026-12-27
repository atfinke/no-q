import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {localDB} from './local-db.mjs';
import worker from '../dist/server/index.js';

const host='a'.repeat(32),guest='b'.repeat(32),later='c'.repeat(32);
const letters='LKNWLSTBSOAE';
// SNOWBALL across, SKATE down.
const board=[[6,2],[5,1],[1,2],[3,2],[7,2],[0,2],[5,3],[4,2],[5,0],[2,2],[5,2],[5,4]]
 .map(([x,y],id)=>({id,letter:letters[id],x:x*60,y:y*60}));
const create={op:'create',board,name:'Alex',elapsedMs:null};
function setup(t){
 const DB=localDB();
 t.after(()=>DB.close());
 async function call(device,body,status=200){
  const req=new Request('https://example.test/api/challenge',{method:'POST',
   headers:{'Content-Type':'application/json','X-Qless-Device':device},body:JSON.stringify(body)});
  const res=await worker.fetch(req,{DB});
  assert.equal(res.headers.get('Cache-Control'),'no-store');
  const result=await res.json();
  assert.equal(res.status,status,result.error);
  return result;
 }
 return {call,DB};
}

test('preview reveals no dice and creates no attempt, even after another player starts',async t=>{
 const {call,DB}=setup(t);
 await call('',create,401);
 await call(host,{...create,elapsedMs:-1},400);
 await call(host,{...create,board:board.slice(1)},400);
 await call(guest,{op:'preview',code:'f'.repeat(32)},404);
 const {code}=await call(host,{...create,elapsedMs:800});
 assert.match(code,/^[a-f0-9]{32}$/);
 const preview={op:'preview',code};
 const unopened={name:'Alex',elapsedMs:800,startedAt:null,solved:false};
 assert.deepEqual(await call(guest,preview),unopened);
 assert.deepEqual(await call(host,preview),{...unopened,solved:true});
 await call(host,{op:'start',code},409);
 await call(guest,{op:'submit',code,board},403);
 await call(guest,{op:'compare',code,solved:true},403);
 assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM qattempts').bind().first()).n,0);
 const before=Date.now();
 const start=await call(guest,{op:'start',code,name:'Chris',startedAt:1});
 assert(start.startedAt>=before&&start.startedAt<=Date.now());
 assert.deepEqual(start,{letters,startedAt:start.startedAt,serverNow:start.startedAt});
 const resumed=await call(guest,{op:'start',code});
 assert(resumed.serverNow>=start.serverNow);
 assert.deepEqual({...resumed,serverNow:start.serverNow},start);
 assert.deepEqual(await call(guest,preview),{...unopened,startedAt:start.startedAt});
 assert.deepEqual(await call(later,preview),unopened);
 assert.equal((await call(host,{op:'compare',code})).solutions.length,1);
});

test('only a dictionary solution of the original roll unlocks comparisons, once per device',async t=>{
 const {call,DB}=setup(t);
 const invalid=board.map(d=>({...d,x:d.x===0?60:d.x===60?0:d.x}));
 await call(host,{...create,board:invalid},400);
 const {code}=await call(host,create);
 const submit={op:'submit',code,board},compare={op:'compare',code};
 const start=await call(guest,{op:'start',code,name:'Chris'});
 const rerolled=board.map(d=>d.id===0?{...d,letter:'M'}:d); // legal face, loses a repeated L
 assert.match((await call(guest,{...submit,board:rerolled},400)).error,/original/);
 await call(guest,{...submit,board:invalid,solved:true,words:['SKATE','SNOWBALL']},400);
 await call(guest,compare,403);
 await DB.prepare('UPDATE qattempts SET started_at=? WHERE code=?').bind(start.startedAt-10000,code).run();
 const other=board.map(d=>({...d,x:d.y,y:d.x}));
 const first=await call(guest,{...submit,board:other,elapsedMs:1,words:['BAD']});
 const elapsedMs=first.solutions[1].elapsedMs;
 assert(elapsedMs>=10000);
 const {boardId}=first.solutions[1];
 assert.match(boardId,/^[a-f0-9]{32}$/);
 assert.notEqual(boardId,guest);
 assert.deepEqual(first,{solutions:[
  {name:'Alex',mine:false,boardId:'host',seen:false,elapsedMs:null,board,words:['SKATE','SNOWBALL']},
  {name:'Chris',mine:true,boardId,seen:true,elapsedMs,board:other,words:['SNOWBALL','SKATE']}
 ]});
 assert.deepEqual(await call(guest,submit),first);
 assert.deepEqual(await call(guest,compare),first);
 assert.equal((await call(guest,{op:'preview',code})).solved,true);
 await call(later,{op:'start',code,name:'Jordan'});
 await call(later,compare,403);
 const third=await call(later,submit);
 assert.deepEqual(third.solutions.map(s=>s.name),['Alex','Jordan','Chris']);
 assert.deepEqual((await call(host,compare)).solutions.map(s=>s.mine),[true,false,false]);
 assert.deepEqual((await call(guest,compare)).solutions.map(s=>s.name),['Alex','Chris','Jordan']);
});

test('private invitation list distinguishes opening a link from previewing or starting it',async t=>{
 const {call,DB}=setup(t);
 const empty={challenges:[],more:false},list={op:'list'};
 await call('',list,401);
 await call(guest,{...list,offset:-1},400);
 await call(guest,{op:'open',code:'f'.repeat(32)},404);
 const before=Date.now();
 const {code}=await call(host,create);
 const open={op:'open',code};
 await call(guest,{op:'preview',code});
 assert.deepEqual(await call(guest,list),empty);
 const info=await call(guest,open);
 const {createdAt}=info;
 assert(createdAt>=before&&createdAt<=Date.now());
 assert.deepEqual(info,{name:'Alex',createdAt,elapsedMs:null,startedAt:null,solved:false,count:null});
 assert.deepEqual(await call(guest,open),info);
 const invited={code,name:'Alex',createdAt,elapsedMs:null,owner:false,status:'play',count:null,unseen:0};
 const hostRow={...invited,owner:true,status:'compare',count:1};
 assert.deepEqual(await call(guest,list),{challenges:[invited],more:false});
 assert.deepEqual(await call(host,list),{challenges:[hostRow],more:false});
 assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM qattempts').bind().first()).n,0);
 await call(guest,{op:'seen',code,boardIds:['host']},403);
 await call(guest,{op:'compare',code,offset:1},403);
 await call(guest,{op:'start',code,showTime:'false'},400);
 const {startedAt}=await call(guest,{op:'start',code,name:'Alex',showTime:false});
 assert.deepEqual(await call(guest,open),{...info,startedAt});
 assert.deepEqual(await call(guest,list),{challenges:[{...invited,status:'resume'}],more:false});
 await call(guest,{op:'start',code,name:'Guest',showTime:true});
 const {solutions}=await call(guest,{op:'submit',code,board});
 assert.deepEqual(solutions.map(s=>[s.name,s.mine,s.elapsedMs]),[['Alex',false,null],['Alex',true,null]]);
 assert.deepEqual(await call(guest,open),{...info,startedAt,solved:true,count:2});
 assert.deepEqual(await call(host,list),{challenges:[{...hostRow,count:2,unseen:1}],more:false});
 assert.deepEqual(await call(guest,list),{challenges:[{...invited,status:'compare',count:2,unseen:1,myResult:{elapsedMs:null,timeHidden:true}}],more:false});
 assert.deepEqual(await call(later,{...list,code,owner:true,device:host}),empty);
});

test('new solutions are private to solvers and stale views never lose later updates',async t=>{
 const {call}=setup(t);
 const {code}=await call(host,{...create,elapsedMs:3210});
 const row=async device=>(await call(device,{op:'list'})).challenges[0];
 const seen=(...boardIds)=>({op:'seen',code,boardIds});
 const start={op:'start',code},submit={op:'submit',code,board};
 assert.equal((await row(host)).elapsedMs,3210);
 await call(host,seen(),400);
 await call(host,seen('invalid'),400);
 await call(host,{op:'seen',code,count:1},400);
 await call(host,seen('host'));
 await call(guest,start);
 const guestId=(await call(guest,submit)).solutions[1].boardId;
 await call(guest,seen('host',guestId));
 await call(later,start);
 assert.equal((await row(later)).count,null);
 assert.equal((await row(later)).unseen,0);
 await call(later,seen('host'),403);
 assert.equal((await row(host)).unseen,1);
 assert.equal((await row(guest)).unseen,0);
 const laterId=(await call(later,submit)).solutions[1].boardId;
 assert.equal((await row(host)).unseen,2);
 assert.equal((await row(guest)).unseen,1);
 // Scroll straight to the last board, skipping the first friend's board.
 assert.deepEqual(await call(host,seen(laterId,laterId)),{seen:true});
 await call(host,seen('host'));
 const {solutions}=await call(host,{op:'compare',code});
 assert.deepEqual(solutions.map(s=>[s.boardId,s.seen]),[['host',true],[guestId,false],[laterId,true]]);
 assert.equal((await row(host)).unseen,1);
 assert.equal((await call(host,{op:'open',code})).count,3);
 await call(host,seen(guestId,laterId));
 await call(host,seen(laterId));
 assert.equal((await row(host)).unseen,0);
 assert.equal((await row(guest)).unseen,1);
 assert.equal((await row(later)).unseen,2);
});

test('older challenges are paginated by creation time, independent of repeat opens',async t=>{
 const {call}=setup(t);
 const codes=[];
 for(let i=0;i<26;i++)codes.unshift((await call(host,create)).code);
 for(const code of codes)await call(guest,{op:'open',code});
 await call(guest,{op:'open',code:codes.at(-1)});
 await call(later,create);
 for(const device of [host,guest]){
  const first=await call(device,{op:'list'});
  const last=await call(device,{op:'list',offset:first.challenges.length});
  assert.equal(first.challenges.length,25);
  assert(first.more&&!last.more);
  assert.deepEqual([...first.challenges,...last.challenges].map(r=>r.code),codes);
 }
});

test('a large comparison keeps the viewer first after the host and pages through everyone once',async t=>{
 const {call}=setup(t);
 const {code}=await call(host,create);
 const compare={op:'compare',code};
 const players=Array.from({length:50},(_,i)=>i.toString(16).padStart(32,'0'));
 for(const [i,key] of players.entries()){
  await call(key,{op:'start',code,name:'Guest '+i});
  await call(key,{op:'submit',code,board});
 }
 for(const viewer of [host,players.at(-1)]){
  const first=await call(viewer,compare);
  const next=await call(viewer,{...compare,offset:first.solutions.length});
  assert(first.more&&!next.more);
  assert.equal(first.solutions.length,50);
  assert.equal(first.solutions[0].name,'Alex');
  assert(first.solutions[viewer===host?0:1].mine);
  assert.equal(next.solutions.length,1);
  assert.equal(new Set([...first.solutions,...next.solutions].map(s=>s.name)).size,51);
 }
});

test('read receipts reject foreign or unfinished boards without marking any valid ids',async t=>{
 const {call,DB}=setup(t);
 const {code}=await call(host,create);
 const second=(await call(host,create)).code;
 const submit=async code=>{
  await call(guest,{op:'start',code});
  return (await call(guest,{op:'submit',code,board})).solutions[1].boardId;
 };
 const mine=await submit(code),foreign=await submit(second);
 assert.notEqual(mine,foreign,'the same player gets different board ids in different challenges');
 await call(later,{op:'start',code});
 const unfinished=await DB.prepare('SELECT board_id FROM qattempts WHERE code=? AND detail IS NULL').bind(code).first();
 for(const id of [foreign,unfinished.board_id]){
  await call(host,{op:'seen',code,boardIds:[mine,id]},400);
 }
 const rows=async()=> (await call(host,{op:'list'})).challenges;
 assert.deepEqual((await rows()).map(r=>r.unseen),[1,1]);
 await Promise.all([
  call(host,{op:'seen',code,boardIds:[mine]}),
  call(later,{op:'submit',code,board}),
  call(host,{op:'seen',code,boardIds:[mine]})
 ]);
 const result=(await rows()).find(r=>r.code===code);
 assert.equal(result.count,3);
 assert.equal(result.unseen,1);
 assert.deepEqual((await call(host,{op:'compare',code})).solutions.map(s=>s.seen),[true,true,false]);
});

test('migrating older seen counts keeps early boards read and later boards new',t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const apply=name=>db.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'));
 apply('0004_challenges');
 apply('0005_recent_challenges');
 db.exec(`
  INSERT INTO qchallenges VALUES ('game','alex','Alex','{}');
  INSERT INTO qattempts (code,device,name,started_at,detail) VALUES
   ('game','sam','Sam',1,'{"solvedAt":2}'),
   ('game','lee','Lee',1,'{"solvedAt":3}'),
   ('game','jo','Jo',1,NULL);
  INSERT INTO qchallenge_views VALUES ('alex','game',2),('sam','game',2),('jo','game',0);
 `);
 apply('0006_board_receipts');
 const players=db.prepare("SELECT device,board_id FROM qattempts WHERE code='game' ORDER BY device").all();
 assert.equal(new Set(players.map(p=>p.board_id)).size,3);
 for(const player of players)assert.match(player.board_id,/^[a-f0-9]{32}$/);
 const receipts=db.prepare("SELECT device,board_id FROM qchallenge_reads WHERE code='game' ORDER BY device").all();
 assert.deepEqual(receipts.map(r=>[r.device,r.board_id]),[
  ['alex',players.find(p=>p.device==='sam').board_id],
  ['sam','host']
 ]);
});

test('a delayed or retried challenge keeps the first move time inside the server window',async t=>{
 const {call,DB}=setup(t);
 const {code}=await call(host,create);
 const start={op:'start',code};
 await call(guest,start);
 const begun=Date.now()-320000;
 await DB.prepare('UPDATE qattempts SET started_at=? WHERE code=?').bind(begun,code).run();
 const resumed=await call(guest,start);
 assert.equal(resumed.startedAt,begun);
 assert(resumed.serverNow-begun>=320000);
 const submit={op:'submit',code,board};
 for(const finishedAt of [begun-1,'1',null,1.4])await call(guest,{...submit,finishedAt},400);
 const first=await call(guest,{...submit,finishedAt:begun+45000});
 assert.equal(first.solutions[1].elapsedMs,45000);
 assert.deepEqual((await call(guest,{op:'list'})).challenges[0].myResult,{elapsedMs:45000});
 assert.equal((await call(guest,{...submit,finishedAt:Date.now()})).solutions[1].elapsedMs,45000);
 assert.equal((await call(host,{op:'compare',code})).solutions[1].elapsedMs,45000);
 const {startedAt}=await call(later,start);
 const future=await call(later,{...submit,finishedAt:startedAt+600000});
 assert(future.solutions[1].elapsedMs<=Date.now()-startedAt);
});

test('tab indicator includes older unread boards only for eligible viewers',async t=>{
 const {call}=setup(t);
 const {code}=await call(host,create);
 await call(guest,{op:'start',code});
 await call(guest,{op:'submit',code,board});
 await call(later,{op:'open',code});
 for(let n=0;n<25;n++){
  const entry=await call(host,create);
  await call(later,{op:'open',code:entry.code});
 }
 const list={op:'list'};
 assert.equal((await call(host,list)).laterUnread,true);
 assert.equal((await call(later,list)).laterUnread,false);
 const {solutions}=await call(host,{op:'compare',code});
 await call(host,{op:'seen',code,boardIds:[solutions.find(s=>!s.mine).boardId]});
 assert.equal((await call(host,list)).laterUnread,false);
});

test('durable completion alerts include only later accepted solves and clear per board',async t=>{
 const {call}=setup(t);
 const {code}=await call(host,create);
 const alert=async device=>(await call(device,{op:'list',alerts:'only'})).alert;
 for(const device of [guest,later])await call(device,{op:'start',code});
 const submit={op:'submit',code,board};
 assert.equal(await alert(host),null);
 const first=(await call(guest,submit)).solutions[1].boardId;
 await call(guest,submit);
 assert.deepEqual(await alert(host),{code,count:1});
 assert.equal(await alert(guest),null);
 assert.equal(await alert(later),null);
 const second=(await call(later,submit)).solutions[1].boardId;
 assert.deepEqual((await call(host,{op:'list',alerts:true})).alert,{code,count:2});
 assert.deepEqual(await alert(guest),{code,count:1});
 assert.equal(await alert(later),null);
 assert.equal(await alert('e'.repeat(32)),null);
 await call(host,{op:'seen',code,boardIds:[first]});
 assert.deepEqual(await alert(host),{code,count:1});
 for(const device of [host,guest]){
  await call(device,{op:'seen',code,boardIds:[second]});
  assert.equal(await alert(device),null);
 }
});

test('challenge previews name the sender without revealing the roll or opening it',async t=>{
 const {call,DB}=setup(t);
 const read=path=>worker.fetch(new Request('https://example.test'+path),{DB});
 for(const [name,caption] of [
  ['Alex','Alex challenged you to Qless'],
  ['','Can you solve this roll?'],
  ['Player','Can you solve this roll?'],
  ['Zoë "A" & <B> $\'','Zoë &quot;A&quot; &amp; &lt;B&gt; $\' challenged you to Qless']
 ]){
  const {code}=await call(host,{...create,name,elapsedMs:687654});
  const page=await read('/?challenge='+code+'&name=NeverVisible');
  assert.equal(page.headers.get('cache-control'),'private, no-store');
  const html=await page.text();
  assert(!html.includes(code)&&!html.includes('NeverVisible')&&!html.includes(letters)&&!html.includes('687654'));
  assert.equal(html.match(/property="og:title" content="([^"]+)"/)[1],caption);
  assert.equal(html.split('</html>').length,2);
  assert(!html.includes('<B>'));
  const url=new URL(html.match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(url.pathname,'/images/challenge.png');
  assert.match(html,/property="og:image:alt" content="Qless Challenge"/);
  const response=await read(url.pathname+url.search);
  assert.equal(response.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),
   readFileSync(new URL('../dist/images/challenge.png',import.meta.url)));
 }
 for(const table of ['qattempts','qchallenge_views','qchallenge_reads','qcompletions'])
  assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM '+table).bind().first()).n,0);
});

test('upgrading a database from 0007 preserves room state and does not alert on existing solves',t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const apply=name=>db.exec(readFileSync(new URL('../drizzle/'+name+'.sql',import.meta.url),'utf8'));
 for(const name of ['0000_shared_boards','0001_shared_win','0002_round_wins','0003_game_history',
  '0004_challenges','0005_recent_challenges','0006_board_receipts','0007_physical_games'])apply(name);
 db.exec(`
  INSERT INTO qrooms(code,expires,v,round,board,locks) VALUES ('old',9999999999999,12,1,'["A"]','{}');
  INSERT INTO qchallenges VALUES ('private','creator','Host','{}');
  INSERT INTO qattempts VALUES ('private','guest','Guest',1,'{}',0,'done'),
   ('private','later','Later',2,NULL,1,'new');
 `);
 const before=db.prepare('SELECT * FROM qrooms').get();
 apply('0008_challenge_completions');
 assert.deepEqual(db.prepare('SELECT * FROM qrooms').get(),before);
 assert.equal(db.prepare('SELECT count(*) AS n FROM qcompletions').get().n,0);
 db.exec("UPDATE qattempts SET detail='{}' WHERE device='later'");
 assert.equal(db.prepare('SELECT board_id FROM qcompletions').get().board_id,'new');
});

test('an older completion can lead the feed without losing or duplicating a page',async t=>{
 const {call}=setup(t);
 const {code}=await call(host,create);
 for(let i=0;i<26;i++)await call(host,create);
 await call(guest,{op:'start',code});
 await call(guest,{op:'submit',code,board});
 const first=(await call(host,{op:'list',alerts:'only'})).alert.code;
 const read=async offset=>(await call(host,{op:'list',offset,first})).challenges;
 const top=await read(0);
 assert.equal(top[0].code,code);
 const pages=[...top,...await read(top.length)];
 assert.equal(pages.length,27);
 assert.equal(new Set(pages.map(c=>c.code)).size,27);
 assert.deepEqual((await call(later,{op:'list',first})).challenges,[]);
});
