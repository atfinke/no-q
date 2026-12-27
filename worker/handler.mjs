import {challengeApi,historyApi,readAction,deviceId,error,json,hex,random} from './api.mjs';
import {html,home} from '../dist/server/config.mjs';
import {isSolved} from '../dist/server/lexicon.mjs';
import {collect} from './metrics.mjs';
import {metadata} from './discovery.mjs';

export function socketSeat(req){
 const url=new URL(req.url),code=url.searchParams.get('room');
 const protocols=req.headers.get('sec-websocket-protocol')?.split(',').map(s=>s.trim());
 if(url.pathname!=='/api/socket'||req.method!=='GET'||req.headers.get('upgrade')?.toLowerCase()!=='websocket'
   ||req.headers.get('origin')!==url.origin||!hex(code,32)||protocols?.length!==2||protocols[0]!=='noq.v1'
   ||!/^seat\.[0-9a-f]{32}$/.test(protocols[1]))return null;
 return {code,token:protocols[1].slice(5)};
}
export async function handle(req,env,rooms,asset,wait){
 const url=new URL(req.url),path=url.pathname;
 try{
  if(path==='/api/play')return await collect(req,env);
  if(path==='/api/history')return await historyApi(req,env.DB,isSolved);
  if(path==='/api/challenge')return await challengeApi(req,env.DB,isSolved,wait);
  if(path==='/api/socket'){
   const seat=socketSeat(req);
   if(!seat)return error('Invalid connection.',403);
   return await rooms.getByName(seat.code).fetch(req);
  }
  if(path==='/api/room'){
   const a=await readAction(req);
   if(a instanceof Response)return a;
   if(!['create','join','resume','leave'].includes(a.op))return error('Invalid action.',400);
   const device=await deviceId(req);
   if(!device)return error('A player key is required.',401);
   if(a.op==='create'){
    if(env.CREATE_LIMIT&&!(await env.CREATE_LIMIT.limit({key:req.headers.get('CF-Connecting-IP')||device})).success)
     return error('Wait a minute before creating another room.',429);
    a.code=random();
   }
   if(!hex(a.code,32))return error('Invalid invite.',404);
   const result=await rooms.getByName(a.code).seat(a,device);
   return json(result,result.status||200);
  }
  if(!['GET','HEAD'].includes(req.method))return error('Method not allowed.',405);
  if(path!=='/'&&path!=='/index.html')return asset(req);
  const privatePage=path!=='/'||!!url.search;
  const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':privatePage?'private, no-store':'no-cache',
   'X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer'};
  if(privatePage)headers['X-Robots-Tag']='noindex, nofollow';
  if(req.method==='HEAD')return new Response(null,{headers});
  const tags=await metadata(url,privatePage,env.DB,home,rooms);
  return new Response(html.replace('<!-- page metadata -->',()=>tags),{headers});
 }catch{
  console.error(JSON.stringify({event:'request_failed',route:['/api/play','/api/history','/api/challenge','/api/socket','/api/room'].includes(path)?path:'page'}));
  return error('Temporarily unavailable. Try again.',503);
 }
}
