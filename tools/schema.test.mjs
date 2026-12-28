import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
function schema(db){
 const dir=new URL('../drizzle/',import.meta.url);
 for(const name of readdirSync(dir).filter(n=>n.endsWith('.sql')).sort()){
  db.exec(readFileSync(new URL(name,dir),'utf8'));
 }
}

test('fresh D1 contains empty history, challenge, likes and metrics tables',()=>{
 const db=new DatabaseSync(':memory:');schema(db);
 const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(t=>t.name);
 assert.deepEqual(tables,['qattempts','qchallenge_likes','qchallenge_reads','qchallenge_views','qchallenges','qcompletions','qmetrics','qsolutions']);
 for(const table of tables)assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0);
 db.close();
});
test('device and challenge queries use the intended indexes on a new database',()=>{
 const db=new DatabaseSync(':memory:');schema(db);
 for(const [query,index] of [
  ["SELECT * FROM qsolutions WHERE device='x' ORDER BY rowid",'qsolutions_device'],
  ["SELECT board_id FROM qattempts WHERE device='x' AND detail IS NOT NULL AND board_id>'' ORDER BY board_id",'qattempts_records'],
  ["SELECT COUNT(*) FROM qattempts WHERE code='x' AND detail IS NOT NULL",'qattempts_finished'],
  ["SELECT detail FROM qattempts WHERE started_at BETWEEN 1 AND 2",'qattempts_started'],
  ["SELECT max(started_at) FROM qattempts WHERE started_at<=2",'qattempts_started'],
  ["SELECT detail FROM qattempts WHERE detail IS NOT NULL AND json_extract(detail,'$.solvedAt') BETWEEN 1 AND 2",'qattempts_solved'],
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
  INSERT INTO qchallenge_views VALUES('alice','private',NULL);
  INSERT INTO qattempts VALUES('private','alice','Alice',2,'{"elapsedMs":56789}',0,'board',NULL);
  INSERT INTO qsolutions VALUES('alice','game','layout','WORDS',999,'{"elapsedMs":500}','["Secret"]'),
   ('bob','game','layout','WORDS',999,'{"elapsedMs":500}','["Secret"]');
 `);
 const report=accepted(db);
 assert.equal(report.modes[0].layouts,1);assert.equal(report.challenge.opened,1);
 assert.equal(report.challenge.timed,0);
 assert.doesNotMatch(JSON.stringify(report),/alice|bob|private|Secret|board|WORDS|56789/i);
 db.close();
});

test('the additive likes migration preserves existing challenge data and enforces uniqueness',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 for(const name of ['0000_no_q.sql','0001_play_metrics.sql']){
  db.exec(readFileSync(new URL('../drizzle/'+name,import.meta.url),'utf8'));
 }
 db.exec("INSERT INTO qchallenges VALUES('challenge','owner','Existing','{}')");
 db.exec(readFileSync(new URL('../drizzle/0002_challenge_likes.sql',import.meta.url),'utf8'));
 assert.equal(db.prepare('SELECT name FROM qchallenges WHERE code=?').get('challenge').name,'Existing');
 db.exec("INSERT INTO qchallenge_likes VALUES('challenge','host','guest')");
 db.exec("INSERT OR IGNORE INTO qchallenge_likes VALUES('challenge','host','guest')");
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM qchallenge_likes').get().n,1);
 assert.throws(()=>db.exec("INSERT INTO qchallenge_likes VALUES('challenge','host','host')"),/CHECK constraint/);
 assert.throws(()=>db.exec("INSERT INTO qchallenge_likes VALUES('other','host','guest')"),/FOREIGN KEY constraint/);
 db.exec("DELETE FROM qchallenges WHERE code='challenge'");
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM qchallenge_likes').get().n,0);
 db.close();
});
