import assert from 'node:assert/strict';
import {test} from 'node:test';
import {playMetrics} from '../dist/metrics.mjs';
import {collect,writeMetric} from '../worker/metrics.mjs';
import {report} from './stats.mjs';
import {board,key} from './edge-runtime.cjs';
import {localDB} from './local-db.mjs';
import {testRooms} from './test-rooms.mjs';

const day=86400000;
function setup(t){
 const db=localDB();t.after(()=>db.close());
 return {db,read:()=>report(async(sql,params)=>(await db.prepare(sql).bind(...params).all()).results)};
}
test('Solo checkpoints replace stale revisions, strip bearer fields and withhold hidden times',async t=>{
 const {db,read}=setup(t),posted=[];
 let clean;
 const stats=playMetrics(null,new URL('https://example.test/?via=portfolio&src=github'),u=>clean=u.href,
  async rows=>{posted.push(rows.at(-1));return {ok:true}});
 assert.equal(clean,'https://example.test/');
 assert.equal(posted.length,0);
 for(let i=0;i<25;i++)stats.move('private',board);
 stats.check('private');
 stats.reject('private');
 stats.reject('private');
 assert.equal(posted.length,1);
 assert.equal(posted[0].rejected,false);
 stats.solve('private',['SNOWBALL','SKATE'],null);
 stats.reroll('private');
 assert.equal(posted.length,3);
 assert.doesNotMatch(JSON.stringify(posted),/private|SNOWBALL|SKATE/);
 const post=(rows)=>collect(new Request('https://example.test/api/play',{method:'POST',
  headers:{origin:'https://example.test','content-type':'application/json'},
  body:JSON.stringify({v:1,rows})}),{DB:db});
 for(const row of posted.reverse())assert.equal((await post([{...row,token:'private'}])).status,204);
 const parsed=JSON.parse((await db.prepare('SELECT detail FROM qmetrics').bind().first()).detail);
 assert.equal(parsed.token,undefined);
 assert.equal(parsed.crossings,1);
 assert.equal(parsed.rejected,true);
 assert.equal(parsed.validationErrors,0);
 const result=await read();
 assert.equal(result.solo.started,1);assert.equal(result.solo.profiles,1);
 assert.equal(result.solo.solved,1);assert.equal(result.solo.rerolled,1);
 assert.equal(result.solo.moves,25);assert.equal(result.solo.checks,1);
 assert.equal(result.solo.timed,0);assert.equal(result.solo.medianMs,null);
 assert.equal(result.shapes[0].words,2);assert.equal(result.sources[0].source,'github');
 assert.doesNotMatch(JSON.stringify(result),new RegExp(stats.profile));
 await writeMetric(db,'room',{id:'old',rev:1,started:Date.now()-91*day});
 assert.equal((await read()).together.rooms,0);
 assert.equal((await db.prepare('SELECT count(*) n FROM qmetrics').bind().first()).n,2);
});
test('dictionary outages and rejected alternate layouts never mark a first solve as a recovery',()=>{
 const posted=[];
 const stats=playMetrics(null,new URL('https://example.test/'),null,async rows=>{posted.push(rows.at(-1));return {ok:true}});
 stats.move('roll',board);
 stats.validationError('roll');
 stats.solve('roll',['SNOWBALL','SKATE'],5000);
 stats.reject('roll');
 stats.reroll('roll');
 assert.equal(posted.length,3);
 assert.equal(posted.at(-1).validationErrors,1);
 assert.equal(posted.at(-1).rejected,false);
});
test('one accepted roll survives two player saves and an unsolved shared reroll',async t=>{
 const {db,read}=setup(t),{admit}=testRooms(db);
 const a=await admit({op:'create',board,profile:key(8)},key(1));
 const b=await admit({op:'join',code:a.code,profile:key(9)},key(2));
 await a.send('grab',{i:11});await a.send('drop',{i:11,x:5,y:4});
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM qsolutions').bind().first()).n,2);
 const next=await b.send('roll',{board});
 await a.send('grab',{round:next.round,i:11});
 await a.send('drop',{round:next.round,i:11,x:8,y:5});
 assert.equal((await read()).together.collaborative,0);
 await b.send('grab',{round:next.round,i:11});
 await b.send('drop',{round:next.round,i:11,x:8,y:6});
 assert.equal((await read()).together.collaborative,1);
 await a.send('roll',{round:next.round,board});
 const {together,words}=await read();
 assert.equal(words.find(row=>row.word==='SNOWBALL').count,1);
 assert.equal(together.rooms,1);assert.equal(together.filled,1);assert.equal(together.profiles,2);
 assert.equal(together.started,2);assert.equal(together.solved,1);assert.equal(together.abandoned,1);
 assert.equal(together.groups[0].rounds,2);
});
test('a second recipient adds one attempt, a late solve affects only the mature week',async t=>{
 const {db,read}=setup(t),created=Date.now()-10*day;
 const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
 await run("INSERT INTO qchallenges VALUES('private','host','Jane',?)",JSON.stringify({solvedAt:created}));
 await run("INSERT INTO qchallenge_views VALUES('alice','private',?)",created+200);
 await run("INSERT INTO qattempts VALUES('private','alice','Alice',?,?,0,'id1',?)",
   created+1000,JSON.stringify({solvedAt:created+3*day}),created+4*day);
 await run("INSERT INTO qattempts VALUES('private','bob','Bob',?,NULL,1,'id2',NULL)",created+2*day);
 const result=await read(),{day:d,week:w}=result.challenges;
 assert.equal(d.opened,1);assert.equal(d.joined,1);assert.equal(d.starts,1);assert.equal(d.wins,0);
 assert.equal(w.created,1);assert.equal(w.profiles,2);assert.equal(w.starts,2);
 assert.equal(w.solved,1);assert.equal(w.wins,1);assert.equal(w.compared,1);
 assert.doesNotMatch(JSON.stringify(result),/private|Alice|Bob|Jane/i);
});

test('the same storage keeps its profile beyond a year and a reset starts a new one',t=>{
 let saved;
 const storage={getItem:()=>saved,setItem:(_,value)=>saved=value};
 const open=()=>playMetrics(storage,new URL('https://example.test/')).profile;
 const first=open();
 const later=Date.now()+366*day;
 t.mock.method(Date,'now',()=>later);
 assert.equal(open(),first);
 saved=null;
 assert.notEqual(open(),first);
});
