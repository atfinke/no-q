import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {localDB} from './local-db.mjs';
import worker from './node-handler.mjs';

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

test('accepted challenge starts count one play day per profile without linking invites, retries or device keys',async t=>{
 const {call,DB}=setup(t);
 const profile='7'.repeat(32),day=86400000,midnight=Date.parse('2026-12-28T00:00:00Z');
 t.mock.timers.enable({apis:['Date'],now:midnight-2500});
 const {code}=await call(host,create);
 const start={op:'start',code,profile,name:'Chris'};
 const days=async()=> (await DB.prepare("SELECT * FROM qmetrics WHERE mode='challenge' ORDER BY started").bind().all()).results;
 await call(guest,{op:'open',code,profile});
 await call(host,start,409);
 assert.equal((await days()).length,0);
 const joined=await call(guest,start);
 assert.ok(!JSON.stringify(joined).includes(profile));
 await call(guest,{...start,...await call(host,create)});
 t.mock.timers.tick(5000);
 await call(guest,start); // Resuming yesterday's attempt is not a new start.
 assert.equal((await days()).length,1);
 await call(guest,{...start,...await call(host,create)});
 const rows=await days();
 assert.deepEqual(rows.map(r=>r.started),[midnight-day,midnight]);
 for(const row of rows)assert.deepEqual(JSON.parse(row.detail),{v:1,profile});
 const serialized=JSON.stringify(rows);
 for(const secret of [code,guest,'Chris'])assert.ok(!serialized.includes(secret));
});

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
  ['Alex','Alex challenged you to No Q'],
  ['','Can you solve this roll?'],
  ['Player','Can you solve this roll?'],
  ['Zoë "A" & <B> $\'','Zoë &quot;A&quot; &amp; &lt;B&gt; $\' challenged you to No Q']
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
  assert.match(html,/property="og:image:alt" content="No Q Challenge"/);
  const response=await read(url.pathname+url.search);
  assert.equal(response.headers.get('content-type'),'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),
   readFileSync(new URL('../dist/images/challenge.png',import.meta.url)));
 }
 for(const table of ['qattempts','qchallenge_views','qchallenge_reads','qchallenge_likes','qcompletions'])
  assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM '+table).bind().first()).n,0);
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

test('only completed participants can like another board once, unlike and read likes privately',async t=>{
 const {call,DB}=setup(t);
 const {code}=await call(host,create);
 const other=(await call(host,create)).code;
 const like=(boardId,liked=true)=>({op:'like',code,boardId,liked});
 const compare={op:'compare',code,includeLikes:true};
 const third='d'.repeat(32);
 await call('',like('host'),401);
 await call(guest,like('host'),403);
 await call(host,like('host'),400);
 await call(guest,{op:'start',code,name:'Sam'});
 await call(guest,like('host'),403);
 await call(later,{op:'start',code,name:'Sam'});
 const unfinished=await DB.prepare('SELECT board_id FROM qattempts WHERE code=? AND detail IS NULL AND name=?').bind(code,'Sam').first();
 await call(host,like(unfinished.board_id),400);
 const guestId=(await call(guest,{op:'submit',code,board})).solutions.find(s=>s.mine).boardId;
 const laterId=(await call(later,{op:'submit',code,board})).solutions.find(s=>s.mine).boardId;
 await call(third,{op:'start',code:other,name:'Foreign'});
 const foreign=(await call(third,{op:'submit',code:other,board})).solutions.find(s=>s.mine).boardId;
 await call(host,like(foreign),400);
 await call(guest,like(guestId),400);
 await call(guest,{...like('host'),liked:'true'},400);
 await call(guest,like('not-a-board'),400);
 await call(third,like('host'),403);
 await call(third,{op:'open',code,likeBoards:['host']},403);
 const initial=await call(host,compare);
 assert(initial.solutions.every(s=>s.likes.count===0&&!s.likes.liked));
 // Duplicate delivery is idempotent and requests cannot impersonate a voter.
 await Promise.all([
  call(guest,{...like('host'),likerId:'host',device:host,name:'Imposter'}),
  call(guest,like('host')),call(later,like('host')),call(host,like(guestId))
 ]);
 const result=await call(guest,compare);
 const reactions=Object.fromEntries(result.solutions.map(s=>[s.boardId,s.likes]));
 assert.deepEqual(reactions,{
  host:{count:2,liked:true},[guestId]:{count:1,liked:false},[laterId]:{count:0,liked:false}
 });
 const laterView=await call(later,compare);
 assert.deepEqual(laterView.solutions.find(s=>s.boardId==='host').likes,{count:2,liked:true});
 assert(!JSON.stringify(result).includes('likedBy'));
 // Attribution is still available to the operator through the private table.
 const {results:attribution}=await DB.prepare(`
  SELECT l.board_id,l.liker_id,CASE WHEN l.liker_id='host' THEN c.name ELSE a.name END AS name
  FROM qchallenge_likes l JOIN qchallenges c ON c.code=l.code
  LEFT JOIN qattempts a ON a.code=l.code AND a.board_id=l.liker_id
  WHERE l.code=?
 `).bind(code).all();
 assert.deepEqual(attribution.filter(r=>r.board_id==='host').map(r=>[r.liker_id,r.name]).sort(),
  [[guestId,'Sam'],[laterId,'Sam']].sort());
 assert.equal(attribution.find(r=>r.board_id===guestId).liker_id,'host');
 assert.doesNotMatch(JSON.stringify(result),new RegExp([host,guest,later,third].join('|')));
 assert(!JSON.stringify(result).includes('Imposter'));
 assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM qchallenge_likes').bind().first()).n,3);
 assert.deepEqual((await call(host,{op:'open',code,likeBoards:['host',guestId]})).likes,{
  host:{count:2,liked:false},[guestId]:{count:1,liked:true}
 });
 assert.deepEqual((await call(guest,{op:'open',code,likeBoards:['host',guestId]})).likes,{
  host:{count:2,liked:true},[guestId]:{count:1,liked:false}
 });
 assert.deepEqual(await call(guest,like('host')),{boardId:'host',likes:{count:2,liked:true}});
 await call(host,{op:'open',code,likeBoards:Array(51).fill('host')},400);
 await call(host,{op:'open',code,likeBoards:['invalid']},400);
 // Previews and ordinary opens remain unchanged, and another challenge sees no reactions.
 for(const op of ['preview','open']){
  const info=await call(third,{op,code});
  assert(!('likes' in info));
 }
 assert((await call(host,{op:'compare',code:other,includeLikes:true})).solutions.every(s=>s.likes.count===0&&!s.likes.liked));
 assert.deepEqual(await call(guest,like('host',false)),{boardId:'host',likes:{count:1,liked:false}});
 assert.deepEqual(await call(guest,like('host',false)),{boardId:'host',likes:{count:1,liked:false}});
 assert.deepEqual((await call(host,compare)).solutions.find(s=>s.boardId==='host').likes,{count:1,liked:false});
 // No reactions are stored in history, read receipts, records or alert counts.
 const games=await call(guest,{op:'list'});
 const recent=await call(host,{op:'list'});
 assert(!JSON.stringify([games,recent]).includes('likedBy'));
 assert(!JSON.stringify([games,recent]).includes('"likes"'));
 assert.equal(recent.challenges.find(s=>s.code===code).count,3);
});
