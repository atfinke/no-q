import {DurableObject} from 'cloudflare:workers';
import {handle,socketSeat} from './handler.mjs';
import {RoomSession} from './room.mjs';

import {pruneMetrics} from './metrics.mjs';

export default {scheduled:(_,env)=>pruneMetrics(env.DB),fetch(req,env,ctx){
 return handle(req,env,ctx.exports.Room,r=>env.ASSETS.fetch(r),promise=>ctx.waitUntil(promise));
}};

export class Room extends DurableObject{
 constructor(ctx,env){
  super(ctx,env);
  const {storage}=ctx;
  // The synchronous KV API runs on this object's SQLite database.
  this.session=new RoomSession({
   read:()=>storage.kv.get('room'),
   write:data=>storage.kv.put('room',data),
   wait:promise=>ctx.waitUntil(promise),
   schedule:at=>ctx.waitUntil(storage.setAlarm(at)),
   clear:()=>storage.deleteAll()
  },env.DB,ctx.getWebSockets());
 }
 seat(action,device){return this.session.seat(action,device)}
 sender(id){return this.session.sender(id)}
 fetch(req){
  const credentials=socketSeat(req);
  const id=credentials&&this.session.authorize(credentials.token);
  if(!id)return new Response(null,{status:401});
  const [client,server]=Object.values(new WebSocketPair());
  this.ctx.acceptWebSocket(server);
  this.session.connect(server,id);
  return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'noq.v1'}});
 }
 webSocketMessage(ws,raw){this.session.message(ws,raw)}
 webSocketClose(ws,code){
  this.session.disconnect(ws);
  if(code!==1006&&ws.readyState<2)ws.close(1000);
 }
 webSocketError(ws){this.session.disconnect(ws)}
 alarm(){return this.session.alarm()}
}
