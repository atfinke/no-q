import {difficulty,sources,shape} from '../dist/metrics.mjs';
import {readAction,hex,error,DAY} from './api.mjs';
import {version as dictionary} from '../dist/server/lexicon.mjs';

export async function writeMetric(db,mode,{id,started,rev,...fields}){
 return db.prepare(`INSERT INTO qmetrics(mode,id,started,rev,detail) VALUES(?,?,?,?,?)
  ON CONFLICT(mode,id) DO UPDATE SET rev=excluded.rev,detail=excluded.detail
  WHERE excluded.rev>qmetrics.rev AND excluded.started=qmetrics.started`)
  .bind(mode,id,started,rev,JSON.stringify({v:1,dictionary,...fields})).run();
}
function validate(row,now){
 const integer=(n,max=1000000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
 if(!row||!hex(row.id,32)||!hex(row.profile,32)||!integer(row.started,now+300000)||row.started<now-8*DAY||
  !integer(row.rev)||!integer(row.moves)||!row.moves||!integer(row.checks)||!integer(row.validationErrors)||
  !integer(row.layouts,10000)||typeof row.letters!=='string'||!/^[A-Z]{12}$/.test(row.letters))return null;
 const {id,profile,started,rev,moves,checks,validationErrors,layouts,source,letters}=row;
 const metric={id,profile,started,rev,moves,checks,validationErrors,layouts,source:sources.includes(source)?source:null,
  rerolled:row.rerolled===true,...difficulty([...letters].map(letter=>({letter})))};
 // Older summaries did not distinguish rejected boards from untested rolls.
 if(typeof row.rejected==='boolean')metric.rejected=row.rejected;
 if(layouts){
  const {words,longest,crossings,firstMoves,elapsedMs}=row;
  if(!integer(words,8)||!words||!integer(longest,12)||longest<3||!integer(crossings,12)||!integer(firstMoves,moves))return null;
  Object.assign(metric,{words,longest,crossings,firstMoves,elapsedMs:integer(elapsedMs,90*DAY)?elapsedMs:null});
 }
 return metric;
}
export async function collect(req,env){
 if(req.headers.get('origin')!==new URL(req.url).origin)return error('Same origin required.',403);
 if(env.PLAY_LIMIT&&!(await env.PLAY_LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||'local'})).success)
  return error('Busy.',429);
 const body=await readAction(req);
 if(body instanceof Response)return body;
 if(body.v!==1||!Array.isArray(body.rows)||!body.rows.length||body.rows.length>8)return error('Invalid batch.',400);
 const valid=body.rows.map(row=>validate(row,Date.now())).filter(Boolean);
 if(!valid.length)return error('Invalid rolls.',400);
 await Promise.all(valid.map(row=>writeMetric(env.DB,'solo',row)));
 return new Response(null,{status:204,headers:{'Cache-Control':'no-store'}});
}

// Work only on accepted board changes. Keep intermediate totals in the
// room's existing state write. Never store a handoff's already won layout.
export function sharedRound(before,next,players,actor){
 const old=before.roundStats;
 if(next.round!==before.round){
  next.roundStats=null;
  if(old)return {...old,rev:old.rev+1,rerolled:true};
  return;
 }
 const moved=next.board.some((d,i)=>d.x!==before.board[i].x||d.y!==before.board[i].y);
 const won=next.wins.length>before.wins.length;
 if(!old&&(!moved||players.length<2||before.wins.length))return;
 if(!moved&&!won)return;
 const now=Date.now();
 const metric=old?{...old}:{id:crypto.randomUUID(),started:now,rev:0,moves:0,layouts:0,
  profiles:[],contributors:[],peak:0,rerolled:false,...difficulty(next.board)};
 const ids=players.map(p=>p.profile).filter(Boolean);
 metric.profiles=[...new Set([...metric.profiles,...ids])].slice(0,32);
 metric.peak=Math.max(players.length,metric.peak);
 if(moved){
  metric.moves++;
  const profile=players.find(p=>p.id===actor)?.profile;
  if(profile&&!metric.contributors.includes(profile)&&metric.contributors.length<32)
   metric.contributors=[...metric.contributors,profile];
 }
 if(won){
  metric.layouts++;
  if(metric.layouts===1){
   metric.elapsedMs=now-metric.started;
   metric.firstMoves=metric.moves;
   Object.assign(metric,shape(next.deliveries.at(-1).detail.words));
  }
 }
 metric.rev++;
 next.roundStats=metric;
 // A second mover turns a spectator round into a collaboration. Publish that
 // transition once, even if the room stays open and unsolved until expiry.
 if(!old||won||metric.peak>old.peak||old.profiles.length<metric.profiles.length||
  (old.contributors.length<2&&metric.contributors.length===2))return metric;
}
