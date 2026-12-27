// Offline only. Never connect to either host, invoke the CLI or print row data.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs';
import {validBoard} from '../worker/api.mjs';
import {isSolved} from '../dist/server/lexicon.mjs';

const tables={
 qrooms:'code expires v round board locks solved_at win_history game_id solution',
 qplayers:'token room id name seen cursor',
 qplayer_devices:'token device',
 qsolutions:'device game_id layout letters solved_at detail participants',
 qchallenges:'code owner name detail',
 qattempts:'code device name started_at detail show_time board_id',
 qchallenge_views:'device code seen_count',
 qchallenge_reads:'device code board_id',
 qcompletions:'seq code board_id'
};
const fail=message=>{throw Error(message)};
function literal(value){
 if(value===null)return 'NULL';
 if(Number.isSafeInteger(value))return String(value);
 if(typeof value!=='string'||value.includes('\0'))fail('Unsupported column value');
 return "CAST(X'"+Buffer.from(value).toString('hex')+"' AS TEXT)";
}
export function schema(db,through=9){
 for(const name of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
  if(parseInt(name)<=through)db.exec(readFileSync('drizzle/'+name,'utf8'));
 }
}
export function inspect(db,emit=()=>{}){
 if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||db.prepare('PRAGMA foreign_key_check').get())
  fail('Database integrity failure');
 const manifest={},incompatible={};
 for(const [name,fields] of Object.entries(tables)){
  const cols=db.prepare('PRAGMA table_info('+name+')').all().map(c=>c.name);
  if(cols.join(' ')!==fields)fail('Missing table or unexpected schema for '+name);
  // rowid orders records and breaks ties across equal timestamps.
  const names=(name==='qcompletions'?'':'rowid,')+cols.join(',');
  const hash=createHash('sha256');
  let count=0;
  for(const row of db.prepare('SELECT '+names+' FROM '+name+' ORDER BY rowid').iterate()){
   count++;
   for(const column of ['board','detail','locks','solution','win_history','participants','cursor']){
    if(row[column]==null)continue;
    let json;
    try{json=JSON.parse(row[column])}catch{fail('Invalid JSON in '+name)}
    if(['detail','solution','board'].includes(column)){
     const board=validBoard(column==='board'?json:json?.board);
     if(!board)fail('Invalid board in '+name);
     if(column==='detail'&&!isSolved(board))incompatible[name]=(incompatible[name]||0)+1;
    }
   }
   const values=Object.values(row);
   hash.update(JSON.stringify(values)+'\n');
   const statement='INSERT INTO '+name+'('+names+') VALUES('+values.map(literal).join(',')+');\n';
   if(Buffer.byteLength(statement)>99000)fail('D1 statement size exceeded in '+name);
   emit(statement);
  }
  manifest[name]={count,sha256:hash.digest('hex')};
 }
 return {manifest,incompatible};
}
export function rehearse(db,counts){
 const dest=new DatabaseSync(':memory:');
 try{
  dest.exec('PRAGMA foreign_keys=ON');schema(dest);
  let sql='';
  const source=inspect(db,statement=>{
   if(sql.length+statement.length>32*1024*1024)fail('Snapshot exceeds the local rehearsal size limit');
   sql+=statement;
  });
  for(const [name,{count}] of Object.entries(source.manifest)){
   if(count!==counts[name])fail('Independent row total mismatch for '+name);
  }
  dest.exec(sql);
  if(JSON.stringify(inspect(dest))!==JSON.stringify(source))fail('Restored rows differ');
  return {...source,sql};
 }finally{dest.close()}
}
if(import.meta.main){
 const [op,path,expected,dir]=process.argv.slice(2);
 if(!path||!expected||!['stage','verify'].includes(op))fail('Use stage snapshot.sqlite counts.json NEW_DIRECTORY or verify restored.sqlite manifest.json');
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('PRAGMA trusted_schema=OFF; BEGIN');
  const reference=JSON.parse(readFileSync(expected,'utf8'));
  if(op==='stage'){
   const {sql,manifest,incompatible}=rehearse(db,reference);
   mkdirSync(dir,{mode:0o700});
   const options={flag:'wx',mode:0o600};
   writeFileSync(dir+'/import.local.sql',sql,options);
   writeFileSync(dir+'/manifest.local.json',JSON.stringify(manifest),options);
   console.log('Round-trip verified. Boards outside the current word list by table',incompatible);
  }else{
   const {manifest}=inspect(db);
   for(const [table,{sha256,count}] of Object.entries(manifest)){
    if(reference[table]?.sha256!==sha256||reference[table].count!==count)fail('Verification failed for '+table);
   }
   console.log('All nine tables verified');
  }
 }catch(error){
  // SQLite diagnostics can include private values. Only emit known diagnostics.
  console.error(error.code||error instanceof SyntaxError?'Snapshot or SQL failure':error.message);
  process.exitCode=1;
 }finally{db.close()}
}
