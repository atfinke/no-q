// Frozen test fixture for pre-cutover SQL and trigger regression tests only.
// Neither the preview server nor the Cloudflare bundle imports this module.
import {random,json,error,hex,validCoord,validBoard,fitBoard,cursorOf,readAction,deviceId,solution,DAY} from '../worker/api.mjs';
import {arrangementKey,validatedWins,wordsOnBoard} from '../dist/rules.mjs';
import {closest} from '../dist/board.mjs';
import worker from '../dist/server/index.js';
import {isSolved} from '../dist/server/lexicon.mjs';
const MAX=8, TTL=6500, PRESENCE=11000;
export default {fetch(req,env){
 return new URL(req.url).pathname==='/api/room'?roomApi(req,env.DB,isSolved):worker.fetch(req,env);
}};
export async function roomApi(req,db,isSolved=()=>false){
 const a=await readAction(req);
 if(a instanceof Response)return a;
 if(!a||!['create','join','sync','grab','drop','release','roll','leave','resume','name'].includes(a.op))return error('Unknown room action.',400);
 const query=(sql,...args)=>db.prepare(sql).bind(...args),now=Date.now();
 let {code,token}=a;
 let recordOpening=false;
 if(a.op==='create'){
  const board=validBoard(a.board);if(!board)return error('Reroll the solo board before sharing.',400);
  code=random();
  // Bounded cleanup of abandoned rooms; active rooms are never evicted.
  await query('DELETE FROM qrooms WHERE code IN (SELECT code FROM qrooms WHERE expires < ? LIMIT 12)',now).run();
  const fitted=fitBoard(board);
  const start=Number.isSafeInteger(a.startedAt)&&a.startedAt>1000000000000&&a.startedAt<=now?a.startedAt:0;
  const wins=start&&Array.isArray(a.wins)?validatedWins(fitted,a.wins,isSolved):[];
  const previouslySolved=start&&Number.isSafeInteger(a.solvedAt)&&a.solvedAt>=start&&a.solvedAt<=now?a.solvedAt:null;
  const openingWin=isSolved(fitted);
  recordOpening=openingWin&&!wins.includes(arrangementKey(fitted));
  if(recordOpening)wins.push(arrangementKey(fitted));
  const solved=openingWin||wins.length?previouslySolved??now:null;
  const gameId=hex(a.gameId,32)?a.gameId:random();
  await query('INSERT INTO qrooms (code,expires,v,round,board,locks,solved_at,win_history,game_id) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?)',code,now+DAY,start,JSON.stringify(fitted),'{}',solved,JSON.stringify(wins),gameId).run();
 }
 if(!hex(code,32))return error('The invite link is invalid.',404);
 const getRoom=()=>query('SELECT v,round,board,locks,expires,solved_at,win_history,game_id FROM qrooms WHERE code=? AND expires>?',code,now).first();
 let row=await getRoom();
 if(!row)return error('This room closed. Start a new one.',404);
 let player,newPlayer=false;
 if(a.op==='create'||a.op==='join'){
  token=random();let id,joined=false;
  const name=String(a.name??'Player').trim().slice(0,24)||'Player';
  await query('DELETE FROM qplayers WHERE room=? AND seen<?',code,now-120000).run();
  for(let slot=0;slot<MAX;slot++){
   id=String(slot)+random().slice(0,11);
   const insert=await query('INSERT INTO qplayers (token,room,id,name,seen) SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM qplayers WHERE room=?)<? AND NOT EXISTS (SELECT 1 FROM qplayers WHERE room=? AND substr(id,1,1)=?)',token,code,id,name,now,code,MAX,code,String(slot)).run();
   if(insert.meta.changes){joined=true;break}
  }
  if(!joined)return error('This room is full.',409);
  player={id,seen:now,cursor:null};newPlayer=true;
 }else{
  if(!hex(token,32))return error('Join the room first.',401);
  player=await query('SELECT id,seen,cursor FROM qplayers WHERE room=? AND token=?',code,token).first();
  if(!player)return error('Your session ended. Open the invite again.',401);
 }
 if(newPlayer||a.op==='resume'){
  const device=await deviceId(req);
  if(device)await query('INSERT OR IGNORE INTO qplayer_devices (token,device) SELECT token,? FROM qplayers WHERE token=?',device,token).run();
 }
 if(a.op==='name'){
  if(typeof a.name!=='string')return error('Enter a name.',400);
  const name=a.name.trim().slice(0,24)||'Player';
  await query('UPDATE qplayers SET name=? WHERE room=? AND token=?',name,code,token).run();
 }
 if(Object.hasOwn(a,'cursor')){
  const seq=Number.isSafeInteger(a.cursorSeq)&&a.cursorSeq>=0?a.cursorSeq:null;
  const c=cursorOf(a.cursor)??(seq===null?null:JSON.stringify({hidden:true,seq}));
  if(c!==player.cursor||now-player.seen>2400)await query(
   "UPDATE qplayers SET seen=?,cursor=? WHERE token=? AND seen<=? AND (? IS NULL OR COALESCE(json_extract(cursor,'$.seq'),-1)<=?)",
   now,c,token,now,seq,seq).run();
 }else if(now-player.seen>2400)await query('UPDATE qplayers SET seen=? WHERE token=? AND seen<=?',now,token,now).run();
 let notice='', locks={}, board=[], wins=[];
 for(let tries=0;tries<5;tries++){
  if(!row)return error('This room closed.',404);
  notice='';
  const previousLocks=Object.entries(JSON.parse(row.locks));
  locks=Object.fromEntries(previousLocks.filter(([,l])=>l.until>now));
  board=JSON.parse(row.board);
  wins=JSON.parse(row.win_history);
  // Upgrade existing rooms once, in the same versioned write as the move.
  const legacy=!row.game_id;
  if(legacy){
   row.game_id=random();
   wins=validatedWins(board,wins,isSolved);
   if(row.solved_at&&!wins.length&&isSolved(board))wins.push(arrangementKey(board));
   if(!wins.length)row.solved_at=null;
  }
  const fitted=fitBoard(board);
  let dirty=legacy||recordOpening||fitted!==board||Object.keys(locks).length!==previousLocks.length;
  board=fitted;
  const i=a.i,l=locks[i];
  if(a.op==='leave'||a.op==='resume'){
   for(const [index,lock] of Object.entries(locks))if(lock.id===player.id){delete locks[index];dirty=true}
  }else if(a.op==='grab'&&Number.isInteger(i)&&i>=0&&i<12){
   if(a.round!==row.round)notice='The dice were rerolled.';
   else if(l&&l.id!==player.id)notice='Someone is holding that die.';
   else {locks[i]={id:player.id,until:now+TTL,...(hex(a.lease,32)?{lease:a.lease}:{})};dirty=true}
  }else if(['drop','release'].includes(a.op)&&Number.isInteger(i)&&i>=0&&i<12){
   if(l?.id!==player.id||(l.lease&&l.lease!==a.lease))notice='That die isn’t held anymore.';
   else{
    if(a.op==='drop'&&validCoord(a.x)&&validCoord(a.y)){
     const [x,y]=closest(board,i,a.x,a.y);Object.assign(board[i],{x,y});
    }
    delete locks[i];dirty=true;
   }
  }else if(a.op==='roll'){
   const next=validBoard(a.board);
   if(a.round!==row.round)notice='The dice were already rerolled.';
   else if(Object.keys(locks).length)notice='Wait until everyone puts their dice down.';
   else if(!next)notice='Couldn’t reroll that board.';
   else {board=fitBoard(next);row.game_id=random();row.round=Math.max(now,row.round+1);row.solved_at=null;wins=[];dirty=true}
  }else if(a.op==='sync'&&Array.isArray(a.held)){
   for(const i of a.held.slice(0,12))if(locks[i]?.id===player.id&&locks[i].until-now<TTL/2){locks[i].until=now+TTL;dirty=true}
  }
  if(!dirty)break;
  let capture=null;
  if(!Object.keys(locks).length&&isSolved(board)){
   const key=arrangementKey(board);
   const fresh=!wins.includes(key);
   if(fresh)wins.push(key);
   row.solved_at??=now;
   if(recordOpening||fresh){
    const start=row.round>1000000000000?row.round:row.expires-DAY;
    const elapsed=wins.length===1?Math.max(0,row.solved_at-start):null;
    capture=JSON.stringify({...solution(board,elapsed===null?now:row.solved_at,elapsed),activeSince:now-PRESENCE});
   }
  }
  const result=await query('UPDATE qrooms SET v=v+1,round=?,board=?,locks=?,solved_at=?,win_history=?,game_id=?,solution=? WHERE code=? AND v=?',row.round,JSON.stringify(board),JSON.stringify(locks),row.solved_at,JSON.stringify(wins),row.game_id,capture,code,row.v).run();
  if(result.meta.changes){row.v++;break}
  if(tries===4)return error('The board is busy. Try again.',409);
  recordOpening=false;
  row=await getRoom();
 }
 if(a.op==='leave'){
  await query('DELETE FROM qplayers WHERE room=? AND token=?',code,token).run();
  return json({left:true});
 }
 const {results}=await query('SELECT id,name,cursor FROM qplayers WHERE room=? AND seen>? ORDER BY id',code,now-PRESENCE).all();
 const startedAt=row.round>1000000000000?row.round:row.expires-DAY;
 const elapsedMs=row.solved_at!=null&&wins[0]===arrangementKey(board)?Math.max(0,row.solved_at-startedAt):null;
 return json({code,id:player.id,...(newPlayer?{token}:{}),v:row.v,round:row.round,gameId:row.game_id,startedAt,elapsedMs,solvedAt:row.solved_at,wins,board,locks:Object.fromEntries(Object.entries(locks).map(([k,l])=>[k,l.id])),notice,
  peers:results.map(p=>({...p,cursor:p.cursor?JSON.parse(p.cursor,(k,v)=>v?.hidden?null:v):null}))});
}
