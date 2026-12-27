import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {schema,rehearse,inspect} from './snapshot.mjs';
import {solution} from '../worker/api.mjs';
import {win,board,key} from './edge-runtime.cjs';

test('v8 snapshot with all nine tables, same ordering, completion trigger and device bindings',t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 schema(db,8);
 const code=key(9),token=key(8),device='e'.repeat(64),host='f'.repeat(64);
 const detail=solution(win,1000,5);
 const json=JSON.stringify(detail);
 db.prepare("INSERT INTO qrooms(code,expires,v,round,board,locks) VALUES(?,2000,2,1,?,'{}')").run(code,JSON.stringify(board));
 db.prepare("INSERT INTO qplayers VALUES(?,?,?, ?,1,null)").run(token,code,'deadbeef0000',"O'Neil ☃");
 db.prepare('INSERT INTO qplayer_devices VALUES(?,?)').run(token,device);
 db.prepare('INSERT INTO qsolutions(rowid,device,game_id,layout,letters,solved_at,detail) VALUES(91,?,?,?,?,?,?)').run(device,key(3),detail.layout,detail.letters,1000,json);
 db.prepare('INSERT INTO qchallenges VALUES(?,?,?,?)').run(code,host,"';DROP TABLE qplayers;--",json);
 db.prepare("INSERT INTO qattempts VALUES(?,?,'Player',995,null,0,?)").run(code,device,key(6));
 db.prepare('UPDATE qattempts SET detail=?').run(json);
 db.prepare('INSERT INTO qchallenge_views VALUES(?,?,0)').run(device,code);
 db.prepare("INSERT INTO qchallenge_reads VALUES(?,?,'host')").run(device,code);
 const counts=Object.fromEntries(Object.keys(inspect(db).manifest).map(k=>[k,1]));
 const {sql,manifest,incompatible}=rehearse(db,counts);
 assert.deepEqual(incompatible,{});assert.equal(manifest.qcompletions.count,1);
 assert.ok(!sql.includes('DROP TABLE'));
 const restored=new DatabaseSync(':memory:');t.after(()=>restored.close());
 schema(restored);restored.exec(sql);
 assert.equal(restored.prepare('SELECT rowid FROM qsolutions').get().rowid,91);
 assert.throws(()=>restored.exec(sql),/UNIQUE/);
 assert.throws(()=>rehearse(db,{...counts,qrooms:2}),/mismatch/);
 db.exec("UPDATE qchallenges SET detail='trunca'");
 assert.throws(()=>rehearse(db,counts),/Invalid JSON/);
 db.exec("ALTER TABLE qplayers ADD COLUMN unexpected TEXT");
 assert.throws(()=>rehearse(db,counts),/schema/);
});
test('device and challenge queries use the intended indexes after an additive upgrade',()=>{
 const db=new DatabaseSync(':memory:');schema(db);
 for(const [query,index] of [
  ["SELECT * FROM qsolutions WHERE device='x' ORDER BY rowid",'qsolutions_device'],
  ["SELECT board_id FROM qattempts WHERE device='x' AND detail IS NOT NULL AND board_id>'' ORDER BY board_id",'qattempts_records'],
  ["SELECT COUNT(*) FROM qattempts WHERE code='x' AND detail IS NOT NULL",'qattempts_finished'],
  ["SELECT seq FROM qcompletions WHERE code='x' AND seq>0 ORDER BY seq",'qcompletions_order']
 ]){
  const plan=db.prepare('EXPLAIN QUERY PLAN '+query).all().map(p=>p.detail).join(' ');
  assert.ok(plan.includes(index),plan);
 }
 db.close();
});

test('acceptance totals count a shared layout once, deduplicate opens and omit private data',async()=>{
 const {accepted}=await import('./accepted.mjs');
 const db=new DatabaseSync(':memory:');schema(db);
 db.exec(`
  INSERT INTO qchallenges VALUES('private','owner','Secret','{}');
  INSERT INTO qchallenge_views VALUES('alice','private',0);
  INSERT INTO qattempts VALUES('private','alice','Alice',2,'{"elapsedMs":56789}',0,'board');
  INSERT INTO qsolutions VALUES('alice','game','layout','WORDS',999,'{"elapsedMs":500}','["Secret"]'),
   ('bob','game','layout','WORDS',999,'{"elapsedMs":500}','["Secret"]');
 `);
 const report=accepted(db);
 assert.equal(report.modes[0].layouts,1);assert.equal(report.challenge.opened,1);
 assert.equal(report.challenge.timed,0);
 assert.doesNotMatch(JSON.stringify(report),/alice|bob|private|Secret|board|WORDS|56789/i);
 db.close();
});
