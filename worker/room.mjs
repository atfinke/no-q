import {random,hex,validBoard,fitBoard,cursorOf,validCoord,solution,DAY} from './api.mjs';
import {closest} from '../dist/board.mjs';
import {validatedWins,arrangementKey} from '../dist/rules.mjs';
import {isSolved} from '../dist/server/lexicon.mjs';

const failure=(status,error)=>({status,error});
const expired=()=>failure(404,'This room closed. Start a new one.');
const nameOf=name=>String(name??'').trim().slice(0,24)||'Player';
const alive=p=>p.ws.readyState===1;
const send=(ws,value)=>{try{ws.send(JSON.stringify(value))}catch{/* close event cleans up */}};

// The only D1 room reads are for frozen imports. Never write back to these
// tables. After first admission the object is the sole owner of this room.
async function importedRoom(db,code,now){
 const row=await db.prepare('SELECT * FROM qrooms WHERE code=? AND expires>?').bind(code,now).first();
 if(!row)return null;
 const {results}=await db.prepare(`SELECT p.id,p.name,p.token,p.seen,d.device FROM qplayers p
  LEFT JOIN qplayer_devices d ON d.token=p.token WHERE p.room=? ORDER BY p.seen DESC LIMIT 8`).bind(code).all();
 const board=fitBoard(validBoard(JSON.parse(row.board)));
 return {code,expires:row.expires,v:row.v,round:row.round,board,solvedAt:row.solved_at,
  startedAt:row.round>1e12?row.round:row.expires-DAY,gameId:row.game_id||random(),
  wins:JSON.parse(row.win_history),seats:results,deliveries:[]};
}

// SQLite is synchronous. A complete resting board and any solve owed to D1
// are one atomic row replacement. Never persist pointers or gesture locks.
export class RoomSession{
 constructor(store,db,sockets=[]){
  this.store=store;
  this.db=db;
  this.state=store.read();
  this.peers=new Map();
  for(const ws of sockets){
   const data=ws.deserializeAttachment();
   if(data&&ws.readyState===1)this.peers.set(data.id,{ws,...data});
  }
 }
 save(next){
  this.store.write(next);
  this.state=next;
 }
 async sender(id){
  if(this.state)return this.state.expires>Date.now()?{name:this.state.seats.find(p=>p.id===id)?.name}:null;
  return null;
 }
 async seat(a,device){
  const now=Date.now();
  let s=this.state;
  if(a.op==='create'){
   if(s)return failure(409,'Try again.');
   const raw=validBoard(a.board);
   if(!raw)return failure(400,'Reroll the solo board before sharing.');
   const board=fitBoard(raw);
   const start=Number.isSafeInteger(a.startedAt)&&a.startedAt>1e12&&a.startedAt<=now?a.startedAt:now;
   const wins=Array.isArray(a.wins)?validatedWins(board,a.wins.slice(-32),isSolved):[];
   s={code:a.code,expires:now+DAY,v:0,board,round:start,startedAt:start,gameId:hex(a.gameId,32)?a.gameId:random(),
    solvedAt:wins.length?(Number.isSafeInteger(a.solvedAt)&&a.solvedAt>=start&&a.solvedAt<=now?a.solvedAt:now):null,
    wins,seats:[],deliveries:[]};
  }else if(!s){
   // Concurrent first arrivals may have completed their import during I/O.
   const seed=await importedRoom(this.db,a.code,now);
   s=this.state||seed;
  }
  if(!s||s.code!==a.code||s.expires<=now)return expired();
  const next={...s,seats:s.seats.slice()};
  let player;
  if(a.op==='create'||a.op==='join'){
   if(next.seats.length>=8){
    const free=next.seats.filter(p=>!this.peers.has(p.id)&&p.seen<now-120000).sort((a,b)=>a.seen-b.seen)[0];
    if(!free)return failure(409,'This room is full.');
    next.seats=next.seats.filter(p=>p!==free);
   }
   const slot=[...'01234567'].find(i=>!next.seats.some(p=>p.id.startsWith(i)));
   player={id:slot+random().slice(0,11),token:random(),name:nameOf(a.name),device,seen:now};
   next.seats.push(player);
  }else{
   player=s.seats.find(p=>p.token===a.token);
   if(!player||(player.device&&player.device!==device))return failure(401,'Open the invite again.');
   if(a.op==='leave'){
    next.seats=next.seats.filter(p=>p!==player);
    this.save(next);
    const peer=this.peers.get(player.id);
    this.peers.delete(player.id);peer?.ws.close(4001,'Left room');this.settle();
    return {left:true};
   }
   if(a.op!=='resume')return failure(400,'Invalid action.');
   next.seats=next.seats.map(p=>p===player?{...p,device,seen:now}:p);
  }
  if(a.op==='create')this.capture(next,[player]);
  const first=!this.state;
  this.save(next);
  if(first)this.store.schedule(next.deliveries.length?now+30000:next.expires);
  this.flush();
  return {...this.snapshot(),id:player.id,...(a.op==='resume'?{}:{token:player.token})};
 }
 authorize(token){
  if(!this.state||this.state.expires<=Date.now())return null;
  return this.state.seats.find(p=>p.token===token)?.id;
 }
 connect(ws,id){
  const old=this.peers.get(id);
  const peer={ws,id,holds:{}};
  this.peers.set(id,peer);
  this.attach(peer);
  old?.ws.close(4001,'Seat reconnected');
  this.settle();
  this.flush();
 }
 attach(p){p.ws.serializeAttachment({id:p.id,holds:p.holds})}
 disconnect(ws){
  for(const [id,p] of this.peers)if(p.ws===ws){
   this.peers.delete(id);
   this.settle();
   return;
  }
 }
 locks(){
  const locks={};
  for(const p of this.peers.values())if(alive(p))for(const i of Object.keys(p.holds))locks[i]=p.id;
  return locks;
 }
 snapshot(){
  const {code,v,round,gameId,board,wins,startedAt,solvedAt,seats,deliveries}=this.state;
  const peers=[];
  for(const {id,name} of seats){
   const p=this.peers.get(id);
   if(p&&alive(p))peers.push({id,name,cursor:p.cursor??null});
  }
  return {code,v,round,gameId,board,wins,startedAt,solvedAt,peers,locks:this.locks(),
   elapsedMs:solvedAt!=null&&wins[0]===arrangementKey(board)?Math.max(0,solvedAt-startedAt):null,
   pendingSave:deliveries.length>0};
 }
 broadcast(sender,ack){
  const state=this.snapshot();
  for(const p of this.peers.values())send(p.ws,p===sender?{...state,ack}:state);
 }
 capture(s,players){
  if(!isSolved(s.board))return;
  const layout=arrangementKey(s.board);
  if(s.wins.includes(layout))return;
  const now=Date.now();
  const detail=solution(s.board,now,s.solvedAt==null?Math.max(0,now-s.startedAt):null);
  s.wins=[...s.wins,layout];
  s.solvedAt??=now;
  s.deliveries=[...s.deliveries,{id:random(),game:s.gameId,detail,players:players.map(({device,name})=>({device,name}))}];
 }
 // The outbox survives isolate restarts and ambiguous D1 responses. Never
 // overwrite intervening moves with the snapshot from before the await.
 flush(){
  if(this.busy)return this.busy;
  if(!this.state?.deliveries.length||this.state.retryAt>Date.now())return;
  this.busy=this.deliver().finally(()=>{this.busy=null});
  this.store.wait(this.busy);
  return this.busy;
 }
 async deliver(){
  try{
   while(this.state.deliveries.length){
    const {id,game,detail,players}=this.state.deliveries[0];
    const recipients=[...new Set(players.map(p=>p.device).filter(Boolean))];
    // One statement commits all player copies. The existing primary key
    // deduplicates retries, including an alarm after a failed local ack.
    await this.db.prepare(`INSERT OR IGNORE INTO qsolutions
     (device,game_id,layout,letters,solved_at,detail,participants)
     SELECT value,?1,?2,?3,?4,?5,?6 FROM json_each(?7) AS targets
     WHERE NOT EXISTS(SELECT 1 FROM qsolutions WHERE device=targets.value AND game_id=?1 AND letters<>?3)`)
     .bind(game,detail.layout,detail.letters,detail.solvedAt,JSON.stringify(detail),
      JSON.stringify(players.map(p=>p.name)),JSON.stringify(recipients)).run();
    this.save({...this.state,failures:0,retryAt:0,deliveries:this.state.deliveries.filter(item=>item.id!==id)});
   }
   this.store.schedule(this.state.expires);
   this.broadcast();
  }catch{
   const failures=(this.state.failures||0)+1;
   // Quota failures can last until the day resets. Keep the durable
   // receipt, back off across evictions, then try once per UTC reset.
   const now=Date.now();
   const retryAt=failures<=7?now+5000*2**(failures-1):
    now-now%DAY+DAY+Math.floor(Math.random()*300000);
   this.save({...this.state,failures,retryAt});
   this.store.schedule(retryAt);
   console.warn(JSON.stringify({event:'room_save_pending',attempt:failures}));
  }
 }
 alarm(){
  if(!this.state)return;
  if(this.state.deliveries.length){
   if(this.state.retryAt>Date.now())return this.store.schedule(this.state.retryAt);
   return this.flush();
  }
  if(this.state.expires>Date.now())return this.store.schedule(this.state.expires);
  for(const p of this.peers.values())p.ws.close(4004,'Expired');
  this.peers.clear();this.state=null;
  return this.store.clear();
 }
 message(ws,raw){
  const p=this.peers.get(ws.deserializeAttachment()?.id);
  if(!p||p.ws!==ws)return ws.close(4001,'Rejoin');
  if(!this.state||this.state.expires<=Date.now())return ws.close(4004,'Expired');
  if(typeof raw!=='string'||raw.length>4096)return ws.close(1009,'Invalid frame');
  let a;
  try{a=JSON.parse(raw)}catch{return ws.close(1007,'Invalid frame')}
  if(!a||typeof a!=='object')return ws.close(1008,'Invalid message');
  const now=Date.now();
  if(!p.window||now-p.window>=1000){p.window=now;p.count=0}
  if(++p.count>60)return ws.close(1008,'Rate limited');
  const {op,i,lease,seq}=a,s=this.state;
  const reject=notice=>send(ws,{...this.snapshot(),ack:seq,notice});
  if(op==='motion'){
   if(a.round!==s.round||!Number.isSafeInteger(a.cursorSeq)||a.cursorSeq<=(p.last??-1))return;
   const cursor=JSON.parse(cursorOf(a.cursor));
   if(cursor?.pose&&(!hex(lease,32)||p.holds[cursor.pose.i]!==lease))return;
   p.cursor=cursor;p.last=a.cursorSeq;
   for(const other of this.peers.values())if(other!==p)send(other.ws,{motion:p.id,cursor});
   return;
  }
  if(!Number.isSafeInteger(seq)||seq<=0)return ws.close(1008,'Missing action number');
  if(op==='name'){
   this.save({...s,seats:s.seats.map(seat=>seat.id===p.id?{...seat,name:nameOf(a.name)}:seat)});
   return this.broadcast(p,seq);
  }
  if(a.round!==s.round)return reject('The dice were rerolled.');
  if(op==='roll'){
   if(Object.keys(this.locks()).length)return reject('Wait for everyone to put their dice down.');
   const board=validBoard(a.board);
   if(!board)return reject('Invalid roll.');
   const round=Math.max(now,s.round+1);
   this.commit({...s,board:fitBoard(board),gameId:random(),round,startedAt:round,wins:[],solvedAt:null},p,seq);
   return;
  }
  if(!Number.isInteger(i)||i<0||i>=12||!hex(lease,32))return reject('Invalid gesture.');
  if(op==='grab'){
   if(this.locks()[i])return reject('Someone is holding that die.');
   p.holds[i]=lease;
   this.attach(p);
   return this.broadcast(p,seq);
  }
  if(!['drop','release'].includes(op)||p.holds[i]!==lease)return reject('That die is no longer held.');
  delete p.holds[i];p.cursor=null;this.attach(p);
  if(op==='release')return this.settle(p,seq);
  if(!validCoord(a.x)||!validCoord(a.y)){this.settle();return reject('Invalid cell.')}
  const [x,y]=closest(s.board,i,a.x,a.y);
  const board=s.board.map((d,j)=>i===j?{...d,x,y}:d);
  this.commit({...s,board},p,seq);
 }
 settle(p,seq){
  if(this.state?.needsCheck&&!Object.keys(this.locks()).length){
   return this.commit({...this.state},p,seq);
  }
  if(this.state)this.broadcast(p,seq);
 }
 commit(next,p,seq){
  if(next.deliveries.length>=32||next.wins.length>=512&&next.round===this.state.round){
   this.broadcast();if(p)send(p.ws,{...this.snapshot(),ack:seq,notice:'Room limit reached. Try again later.'});return;
  }
  const players=next.seats.filter(s=>this.peers.has(s.id));
  next.needsCheck=!!Object.keys(this.locks()).length;
  if(!next.needsCheck)this.capture(next,players);
  next.v++;
  const firstPending=!this.state.deliveries.length&&next.deliveries.length;
  this.save(next);
  if(firstPending)this.store.schedule(Date.now()+30000);
  this.broadcast(p,seq);
  this.flush();
 }
}
