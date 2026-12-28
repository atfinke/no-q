import {arrangementKey,wordsOnBoard} from '../dist/rules.mjs';
import {cell,MAX_SPAN,LIMIT,cap,bounds,closest} from '../dist/board.mjs';
import {faces} from '../dist/dice.mjs';
const DAY=86400000;
const random=()=>crypto.randomUUID().replaceAll('-','');
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
const error=(error,status)=>json({error},status);
const hex=(s,len)=>typeof s==='string'&&s.length===len&&/^[a-f0-9]+$/.test(s);
const validCoord=n=>Number.isInteger(n)&&Math.abs(n)<=LIMIT;
function validBoard(b){
 if(!Array.isArray(b)||b.length!==12)return null;
 let cells=new Set();
 for(const [i,d] of b.entries()){
  if(!d||d.id!==i||typeof d.letter!=='string'||d.letter.length!==1||!faces[i].includes(d.letter)||!Number.isInteger(d.x)||!Number.isInteger(d.y)||!validCoord(d.x/cell)||!validCoord(d.y/cell))return null;
  cells.add(d.x+','+d.y);
 }
 return cells.size===12?b.map(({id,letter,x,y})=>({id,letter,x,y,z:id})):null;
}
function fitBoard(board){
 const xs=board.map(d=>d.x/cell).sort((a,b)=>a-b),ys=board.map(d=>d.y/cell).sort((a,b)=>a-b);
 if(xs.at(-1)-xs[0]<=MAX_SPAN&&ys.at(-1)-ys[0]<=MAX_SPAN)return board;
 // Oversized solo layouts only: preserve the central cluster and tuck in outliers.
 const half=MAX_SPAN/2,left=cap(xs[5]-half,-LIMIT,LIMIT-MAX_SPAN),top=cap(ys[5]-half,-LIMIT,LIMIT-MAX_SPAN);
 const window=[left,left+MAX_SPAN,top,top+MAX_SPAN];
 const inside=d=>d.x/cell>=window[0]&&d.x/cell<=window[1]&&d.y/cell>=window[2]&&d.y/cell<=window[3];
 const placed=board.filter(inside);
 for(const d of board)if(!inside(d)){
  const [x,y]=closest(placed,d.id,d.x/cell,d.y/cell,window);
  placed.push({...d,x,y});
 }
 return placed.sort((a,b)=>a.id-b.id);
}
function cursorOf(c){
 if(!c||!Number.isFinite(c.x)||!Number.isFinite(c.y)||Math.abs(c.x)>64||Math.abs(c.y)>64)return null;
 const round=n=>Math.round(n*100)/100;
 const p=c.pose;
 const pose=p&&Number.isInteger(p.i)&&p.i>=0&&p.i<12&&[p.x,p.y,p.tilt,p.pitch,p.lift].every(Number.isFinite)&&Math.abs(p.x)<=50&&Math.abs(p.y)<=50
  ?{i:p.i,x:round(p.x),y:round(p.y),tilt:round(cap(p.tilt,-42,42)),pitch:round(cap(p.pitch,-35,35)),lift:round(cap(p.lift,0,1))}:null;
 return JSON.stringify({x:round(c.x),y:round(c.y),grab:c.grab===true,...(Number.isSafeInteger(c.seq)&&c.seq>=0?{seq:c.seq}:{}),...(Number.isFinite(c.time)&&c.time>=0?{time:Math.round(c.time)}:{}),...(pose?{pose}:{})});
}
async function readAction(req){
 if(req.method!=='POST')return error('Method not allowed.',405);
 const origin=req.headers.get('origin');
 if(origin&&origin!==new URL(req.url).origin)return error('That origin can’t join this room.',403);
 if(!req.headers.get('content-type')?.startsWith('application/json'))return error('Expected JSON.',415);
 let a;
 try{
  const reader=req.body?.getReader();let chunks=[],size=0;
  if(!reader)return error('Missing request.',400);
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();return error('Request too large.',413)}chunks.push(value)}
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.byteLength}
  a=JSON.parse(new TextDecoder().decode(bytes));
 }catch{return error('Invalid request.',400)}
 return a&&typeof a==='object'?a:error('Invalid request.',400);
}
// A private bearer credential is sent only in headers. Never expose it to peers.
async function deviceId(req){
 const key=req.headers.get('X-Qless-Device');
 if(!hex(key,32))return null;
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function physicalSource(mode){
 return mode==='physical'?{mode:'physical'}:{};
}
function sharedTime(detail,hidden=detail.timeHidden){
 if(detail.mode==='physical')return {mode:'physical',elapsedMs:null};
 return hidden?{elapsedMs:null,timeHidden:true}:{elapsedMs:detail.elapsedMs??null};
}
function solution(board,solvedAt,elapsedMs,mode){
 const left=Math.min(...board.map(d=>d.x)),top=Math.min(...board.map(d=>d.y));
 return {
  ...physicalSource(mode),
  layout:arrangementKey(board),letters:board.map(d=>d.letter).join(''),solvedAt,elapsedMs,
  board:board.map(({id,letter,x,y})=>({id,letter,x:x-left,y:y-top})),
  words:wordsOnBoard(board).words.map(w=>w.word)
 };
}
function readSolution(row){
 const {letters,board,words,solvedAt,elapsedMs,mode:source}=JSON.parse(row.detail);
 const mode=row.participants?'together':source==='physical'?'physical':'solo';
 const participants=row.participants?JSON.parse(row.participants):[];
 return {gameId:row.game_id,letters,solution:{board,words,solvedAt,elapsedMs,mode,participants}};
}
// History sorts by most recent solve. A later layout moves a whole game
// between pages, so sync records in insertion order over append-only saves.
async function recordEntries(db,device,offset){
 const size=100;
 const {results}=await db.prepare(`
  SELECT game_id,detail,participants FROM qsolutions WHERE device=? ORDER BY rowid LIMIT ? OFFSET ?
 `).bind(device,size+1,offset).all();
 return json({entries:results.slice(0,size).map(readSolution),more:results.length>size});
}
// Attempts complete in a different order from their starts. Read a fresh
// snapshot separately from the append-only game index. Never return an invite
// code, a creator's duplicate board, or any other participant's attempt.
async function attemptRecords(db,device,after){
 const size=100;
 const {results}=await db.prepare(`
  SELECT board_id,detail,show_time FROM qattempts
  WHERE device=? AND detail IS NOT NULL AND board_id>? ORDER BY board_id LIMIT ?
 `).bind(device,after,size+1).all();
 const games=results.slice(0,size).map(row=>{
  const {board,words,solvedAt,elapsedMs}=JSON.parse(row.detail);
  const solution={board,words,solvedAt,mode:'challenge',participants:[],
   elapsedMs:row.show_time?elapsedMs:null,...(!row.show_time&&{timeHidden:true})};
  return {gameId:'challenge:'+row.board_id,solutions:[solution]};
 });
 return json({games,next:results.length>size?results[size-1].board_id:null});
}
async function listGames(db,device,offset){
 const pageSize=25;
 const {results}=await db.prepare(`
  WITH page AS (
   SELECT game_id,MAX(solved_at) AS latest FROM qsolutions WHERE device=?
   GROUP BY game_id ORDER BY latest DESC, game_id LIMIT ? OFFSET ?
  )
  SELECT s.game_id,s.detail,s.participants FROM page JOIN qsolutions s ON s.game_id=page.game_id
  WHERE s.device=? ORDER BY page.latest DESC,s.game_id,s.solved_at,s.rowid
 `).bind(device,pageSize+1,offset,device).all();
 const games=new Map();
 for(const row of results){
  const {gameId,letters,solution}=readSolution(row);
  const {mode,participants,solvedAt,elapsedMs}=solution;
  if(!games.has(gameId)){
   if(games.size===pageSize)return json({games:[...games.values()],more:true});
   games.set(gameId,{gameId,mode,letters,participants,solvedAt,elapsedMs,solutions:[]});
  }
  const game=games.get(gameId);
  if(mode==='together'){
   game.mode=mode;
   game.participants=participants;
  }
  game.solutions.push(solution);
 }
 return json({games:[...games.values()],more:false});
}
export async function historyApi(req,db,isSolved=()=>false){
 const a=await readAction(req);
 if(a instanceof Response)return a;
 const device=await deviceId(req);
 if(!device)return error('This device has no history key.',401);
 if(a.op==='attempts'){
  if(a.after!=null&&!hex(a.after,32))return error('Invalid page.',400);
  return attemptRecords(db,device,a.after??'');
 }
 if(a.op==='list'||a.op==='records'){
  const offset=a.offset??0;
  if(!Number.isSafeInteger(offset)||offset<0)return error('Invalid offset.',400);
  return a.op==='list'?listGames(db,device,offset):recordEntries(db,device,offset);
 }
 if(a.op!=='save')return error('Unknown history action.',400);
 const {gameId,solvedAt,elapsedMs}=a,board=validBoard(a.board);
 if(a.mode==='physical'&&elapsedMs!==null)return error('Physical games are untimed.',400);
 if(!hex(gameId,32)||!Number.isSafeInteger(solvedAt)||solvedAt<0||solvedAt>8640000000000000||
    !(elapsedMs===null||Number.isSafeInteger(elapsedMs)&&elapsedMs>=0&&elapsedMs<=solvedAt)){
  return error('Invalid game or solve time.',400);
 }
 if(!board)return error('A valid solution is required.',400);
 const entry=solution(board,solvedAt,elapsedMs,a.mode);
 if(!isSolved(board)){
  // A solve may already have committed under an older dictionary before
  // the response went missing. Never create a new row in this case.
  const prior=await db.prepare('SELECT detail FROM qsolutions WHERE device=? AND game_id=? AND layout=? AND letters=?')
   .bind(device,gameId,entry.layout,entry.letters).first();
  return prior&&JSON.parse(prior.detail).mode===entry.mode?json({saved:true}):error('A valid solution is required.',400);
 }
 // The game cannot silently change its dice, even on simultaneous submissions.
 const saved=await db.prepare(`
  INSERT OR IGNORE INTO qsolutions (device,game_id,layout,letters,solved_at,detail)
  SELECT ?,?,?,?,?,? WHERE NOT EXISTS (
   SELECT 1 FROM qsolutions WHERE device=? AND game_id=? AND letters<>?
  )
 `).bind(device,gameId,entry.layout,entry.letters,solvedAt,JSON.stringify(entry),device,gameId,entry.letters).run();
 if(!saved.meta.changes){
  const match=await db.prepare('SELECT detail FROM qsolutions WHERE device=? AND game_id=? AND layout=? AND letters=?')
   .bind(device,gameId,entry.layout,entry.letters).first();
  if(!match||JSON.parse(match.detail).mode!==entry.mode)return error('This game conflicts with a saved board.',409);
 }
 return json({saved:true});
}
async function completionAlert(db,device){
 // Only include boards submitted after the viewer qualified.
 const {count,code}=await db.prepare(`
  WITH eligible AS (
   SELECT code,0 AS since FROM qchallenges WHERE owner=?
   UNION ALL
   SELECT a.code,m.seq FROM qattempts a
   JOIN qcompletions m ON m.code=a.code AND m.board_id=a.board_id
   WHERE a.device=? AND a.detail IS NOT NULL
  )
  SELECT c.code,COUNT(*) OVER () AS count FROM eligible e
  JOIN qcompletions c ON c.code=e.code AND c.seq>e.since
  LEFT JOIN qchallenge_reads r ON r.code=c.code AND r.device=? AND r.board_id=c.board_id
  WHERE r.board_id IS NULL ORDER BY c.seq DESC LIMIT 1
 `).bind(device,device,device).first()??{};
 return count?{count,code}:null;
}
async function listChallenges(db,device,offset,alerts,first){
 const extra=alerts?{alert:await completionAlert(db,device)}:{};
 if(alerts==='only')return json(extra);
 const pageSize=25;
 // Retrieve only public host metadata and the caller's progress.
 const {results}=await db.prepare(`
  WITH visible AS (
   SELECT code FROM qchallenges WHERE owner=?
   UNION SELECT code FROM qattempts WHERE device=?
   UNION SELECT code FROM qchallenge_views WHERE device=?
  ), ranked AS (
   SELECT c.code,c.name,c.rowid AS seq,c.owner=? AS owner,c.code IS ? AS pinned,
    json_extract(c.detail,'$.solvedAt') AS createdAt,
    json_extract(c.detail,'$.elapsedMs') AS elapsedMs,
    json_extract(c.detail,'$.mode') AS mode,
    json_extract(c.detail,'$.timeHidden') AS timeHidden,
    a.started_at,a.detail IS NOT NULL AS solved,a.show_time,json_extract(a.detail,'$.elapsedMs') AS my_time,
    (SELECT COUNT(*) FROM qchallenge_reads r WHERE r.device=? AND r.code=c.code) AS receipts
   FROM visible JOIN qchallenges c ON c.code=visible.code
   LEFT JOIN qattempts a ON a.code=c.code AND a.device=?
  ), page AS (
   SELECT * FROM ranked ORDER BY pinned DESC,createdAt DESC,seq DESC LIMIT ? OFFSET ?
  )
  SELECT page.*,EXISTS(
   SELECT 1 FROM (SELECT * FROM ranked ORDER BY pinned DESC,createdAt DESC,seq DESC LIMIT -1 OFFSET ?) older
   WHERE (older.owner OR older.solved) AND older.receipts <
    (SELECT COUNT(*) FROM qattempts WHERE code=older.code AND detail IS NOT NULL)
  ) AS later_unread,CASE WHEN owner OR solved THEN
   1+(SELECT COUNT(*) FROM qattempts WHERE code=page.code AND detail IS NOT NULL)
   END AS total
  FROM page ORDER BY pinned DESC,createdAt DESC,seq DESC
 `).bind(device,device,device,device,first,device,device,pageSize+1,offset,offset+pageSize).all();
 const challenges=results.slice(0,pageSize).map(row=>{
  const {code,name,createdAt,total:count}=row;
  const status=count!==null?'compare':row.started_at===null?'play':'resume';
  // The viewer's own board is never stored as a read receipt.
  const unseen=count===null?0:count-1-row.receipts;
  const mine=row.solved?{myResult:sharedTime({elapsedMs:row.my_time},!row.show_time)}:{};
  return {code,name,createdAt,...sharedTime(row),owner:!!row.owner,status,count,unseen,...mine};
 });
 const more=results.length>pageSize;
 // Only expose whether another page has a new board, never a non-solver's results.
 if(more)return json({challenges,more,laterUnread:!!results[0].later_unread,...extra});
 return json({challenges,more,...extra});
}
const validBoardId=id=>id==='host'||hex(id,32);
// Keep attribution in the private table, but expose only the total and
// this viewer's own state. Limit each comparison/poll to visible boards.
async function challengeLikes(db,code,ids,viewer){
 const grouped=Object.fromEntries(ids.map(id=>[id,{count:0,liked:false}]));
 const {results}=await db.prepare(`
  SELECT board_id,COUNT(*) AS count,MAX(liker_id=?) AS liked
  FROM qchallenge_likes
  WHERE code=? AND board_id IN (SELECT value FROM json_each(?))
  GROUP BY board_id
 `).bind(viewer,code,JSON.stringify(ids)).all();
 for(const {board_id,count,liked} of results)grouped[board_id]={count,liked:!!liked};
 return grouped;
}
export async function challengeApi(req,db,isSolved=()=>false,wait=()=>{}){
 const a=await readAction(req);
 if(a instanceof Response)return a;
 const device=await deviceId(req);
 if(!device)return error('This device has no history key.',401);
 const query=(sql,...args)=>db.prepare(sql).bind(...args),now=Date.now();
 const name=typeof a.name==='string'&&a.name.trim().slice(0,24)||'Player';
 const offset=a.offset??0;
 if(!Number.isSafeInteger(offset)||offset<0)return error('Invalid offset.',400);
 if(a.op==='list')return listChallenges(db,device,offset,a.alerts,hex(a.first,32)?a.first:null);
 if(a.op==='create'){
  const board=validBoard(a.board),elapsedMs=a.elapsedMs??null,code=random();
  if(a.mode==='physical'&&elapsedMs!==null)return error('Physical games are untimed.',400);
  if(!board||!isSolved(board))return error('A valid solution is required.',400);
  if(elapsedMs!==null&&(!Number.isSafeInteger(elapsedMs)||elapsedMs<0||elapsedMs>now))return error('Invalid solve time.',400);
  const detail=solution(board,now,elapsedMs,a.mode);
  if(a.timeHidden===true&&elapsedMs==null&&!detail.mode)detail.timeHidden=true;
  await query('INSERT INTO qchallenges (code,owner,name,detail) VALUES (?,?,?,?)',
   code,device,name,JSON.stringify(detail)).run();
  return json({code});
 }
 const {code,op}=a;
 if(!['preview','open','start','submit','compare','seen','like'].includes(op))return error('Unknown challenge action.',400);
 const host=hex(code,32)&&await query(`
  SELECT owner,name,detail,EXISTS(
   SELECT 1 FROM qchallenge_reads r WHERE r.device=? AND r.code=c.code AND r.board_id='host'
  ) AS seen FROM qchallenges c WHERE code=?
 `,device,code).first();
 if(!host)return error('This challenge is unavailable.',404);
 const original=JSON.parse(host.detail),owner=host.owner===device;
 if(op==='start'){
  if(owner)return error('You created this challenge.',409);
  if(a.showTime!==undefined&&typeof a.showTime!=='boolean')return error('Invalid timer setting.',400);
  const entry=await query('INSERT OR IGNORE INTO qattempts (code,device,name,started_at,show_time,board_id) VALUES (?,?,?,?,?,?)',
   code,device,name,now,a.showTime===false?0:1,random()).run();
  // A first accepted start is play. A preview, resume or retry is not.
  // Store one day per analytics profile without retaining a link to the
  // invitation, history credential, player name, board or precise start time.
  if(entry.meta.changes && hex(a.profile,32) && a.profile!==code && a.profile!==req.headers.get('X-Qless-Device')){
   const day=now-now%DAY;
   wait(query("INSERT OR IGNORE INTO qmetrics (mode,id,started,rev,detail) VALUES ('challenge',?,?,1,?)",
    a.profile+'-'+day,day,JSON.stringify({v:1,profile:a.profile})).run()
    .catch(()=>console.warn('challenge_metric_failed')));
  }
 }
 const attempt=await query('SELECT board_id,started_at,show_time,detail IS NOT NULL AS solved FROM qattempts WHERE code=? AND device=?',code,device).first();
 const startedAt=attempt?.started_at??null,solved=owner||!!attempt?.solved;
 if(op==='preview'||op==='open'){
  const preview={name:host.name,...sharedTime(original),startedAt,solved};
  if(op==='preview')return json(preview);
  const extra={};
  if(a.likeBoards!==undefined){
   if(!solved)return error('Solve the challenge to compare boards.',403);
   if(!Array.isArray(a.likeBoards)||!a.likeBoards.length||a.likeBoards.length>50||
     a.likeBoards.some(id=>!validBoardId(id)))return error('Invalid board identifiers.',400);
   extra.likes=await challengeLikes(db,code,[...new Set(a.likeBoards)],owner?'host':attempt.board_id);
  }
  if(!owner&&!attempt)await query('INSERT OR IGNORE INTO qchallenge_views (device,code,opened_at) VALUES (?,?,?)',device,code,now).run();
  const count=solved?(await query('SELECT 1+COUNT(*) AS n FROM qattempts WHERE code=? AND detail IS NOT NULL',code).first()).n:null;
  return json({...preview,createdAt:original.solvedAt,count,...extra});
 }
 if(op==='start')return json({letters:original.letters,startedAt,serverNow:now});
 if(op==='submit'){
  if(!attempt)return error('Start this challenge first.',403);
  const board=validBoard(a.board);
  if(!board||board.some(d=>d.letter!==original.letters[d.id]))return error('Use the original challenge letters.',400);
  if(!isSolved(board))return error('A valid solution is required.',400);
  // Use the winning move, even for an offline retry. The server owns the
  // attempt window and delivery order.
  if(a.finishedAt!==undefined&&(!Number.isSafeInteger(a.finishedAt)||a.finishedAt<startedAt))
   return error('Invalid finish time.',400);
  const finish=Math.min(a.finishedAt??now,now);
  // A lost response or a second tab must never replace the first solution.
  await query('UPDATE qattempts SET detail=? WHERE code=? AND device=? AND detail IS NULL',
   JSON.stringify(solution(board,now,attempt.show_time?Math.max(0,finish-startedAt):null)),code,device).run();
  // Current clients request boards separately, only when Compare opens.
  if(a.ackOnly===true)return json({saved:true});
 }else if(!solved)return error('Solve the challenge to compare boards.',403);
 if(op==='like'){
  const {boardId,liked}=a,liker=owner?'host':attempt.board_id;
  if(!validBoardId(boardId)||typeof liked!=='boolean')return error('Invalid like.',400);
  if(boardId===liker)return error('Like another player’s board.',400);
  if(boardId!=='host'&&!await query(
   'SELECT 1 FROM qattempts WHERE code=? AND board_id=? AND detail IS NOT NULL',code,boardId
  ).first())return error('Unknown board.',400);
  // Explicit desired state makes duplicate delivery/retry safe; the primary
  // key also prevents concurrent requests from creating duplicate likes.
  if(liked)await query('INSERT OR IGNORE INTO qchallenge_likes(code,board_id,liker_id) VALUES (?,?,?)',code,boardId,liker).run();
  else await query('DELETE FROM qchallenge_likes WHERE code=? AND board_id=? AND liker_id=?',code,boardId,liker).run();
  const likes=await challengeLikes(db,code,[boardId],liker);
  return json({boardId,likes:likes[boardId]});
 }
 if(op==='seen'){
  if(!Array.isArray(a.boardIds)||!a.boardIds.length||
   a.boardIds.some(id=>id!=='host'&&!hex(id,32)))return error('Invalid board identifiers.',400);
  const ids=new Set(a.boardIds);
  ids.delete(owner?'host':attempt.board_id);
  const guests=[...ids].filter(id=>id!=='host');
  // Validate the complete batch before writing. Reading boards out of order
  // or retrying a stale batch cannot dismiss any other player's solution.
  if(guests.length){
   const {n}=await query(`
    SELECT COUNT(*) AS n FROM qattempts WHERE code=? AND detail IS NOT NULL
    AND board_id IN (SELECT value FROM json_each(?))
   `,code,JSON.stringify(guests)).first();
   if(n!==guests.length)return error('Unknown board.',400);
  }
  if(ids.size)await query(`
   INSERT OR IGNORE INTO qchallenge_reads(device,code,board_id)
   SELECT ?,?,value FROM json_each(?)
  `,device,code,JSON.stringify([...ids])).run();
  return json({seen:true});
 }
 if(op==='compare'&&!owner&&!offset){
  wait(query('UPDATE qattempts SET compared_at=? WHERE code=? AND device=? AND compared_at IS NULL',now,code,device)
   .run().catch(()=>console.warn('comparison_metric_failed')));
 }
 // Keep the creator and this device visible even on widely shared links.
 const skip=op==='compare'?offset:0;
 const take=skip?50:49;
 const {results}=await query(`
  SELECT a.board_id,a.device,a.name,a.detail,a.show_time,r.board_id IS NOT NULL AS seen
  FROM qattempts a LEFT JOIN qchallenge_reads r
   ON r.device=? AND r.code=a.code AND r.board_id=a.board_id
  WHERE a.code=? AND a.detail IS NOT NULL
  ORDER BY (a.device=?) DESC,json_extract(a.detail,'$.solvedAt'),a.rowid LIMIT ? OFFSET ?
 `,device,code,device,take+1,Math.max(0,skip-1)).all();
 const show=(row,mine)=>{
  const detail=JSON.parse(row.detail),{board,words}=detail;
  const timing=sharedTime(detail,row.show_time===0||detail.timeHidden);
  return {name:row.name,board,words,...timing,mine,boardId:row.board_id,seen:mine||!!row.seen};
 };
 const solutions=results.slice(0,take).map(row=>show(row,row.device===device));
 if(!skip)solutions.unshift(show({...host,board_id:'host'},owner));
 if(op==='compare'&&a.includeLikes===true&&solutions.length){
  const likes=await challengeLikes(db,code,solutions.map(s=>s.boardId),owner?'host':attempt.board_id);
  for(const item of solutions)item.likes=likes[item.boardId];
 }
 return json(results.length>take?{solutions,more:true}:{solutions});
}
export {random,json,error,hex,validCoord,validBoard,fitBoard,cursorOf,readAction,deviceId,solution,DAY};
