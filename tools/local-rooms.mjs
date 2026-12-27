import {DatabaseSync} from 'node:sqlite';
import {WebSocketServer} from 'ws';
import {RoomSession} from '../worker/room.mjs';
import {socketSeat} from '../worker/handler.mjs';

// Node preview adapter for the same state machine and wire protocol.
export function localRooms(server,db,path){
 const rooms=new Map(),sql=new DatabaseSync(path);
 sql.exec('CREATE TABLE IF NOT EXISTS local_objects(code TEXT PRIMARY KEY, data TEXT NOT NULL)');
 function getByName(code){
  if(!rooms.has(code)){
   let timer;
   const store={
    read:()=>JSON.parse(sql.prepare('SELECT data FROM local_objects WHERE code=?').get(code)?.data??'null'),
    write:s=>sql.prepare('INSERT OR REPLACE INTO local_objects VALUES(?,?)').run(code,JSON.stringify(s)),
    wait:p=>p.catch(console.error),
    schedule:at=>{clearTimeout(timer);timer=setTimeout(()=>rooms.get(code)?.alarm(),Math.max(100,at-Date.now()));timer.unref()},
    clear:()=>{sql.prepare('DELETE FROM local_objects WHERE code=?').run(code);rooms.delete(code)}
   };
   const room=new RoomSession(store,db);
   rooms.set(code,room);
   if(room.state)store.schedule(room.state.deliveries.length?Date.now():room.state.expires);
  }
  return rooms.get(code);
 }
 const wss=new WebSocketServer({noServer:true,maxPayload:4096});
 server.on('upgrade',(req,socket,head)=>{
  const auth=socketSeat({headers:new Headers(req.headers),url:'http://'+req.headers.host+req.url,method:req.method});
  const room=auth&&getByName(auth.code),id=room?.authorize(auth.token);
  if(!id)return socket.destroy();
  wss.handleUpgrade(req,socket,head,ws=>{
   let attachment;
   ws.serializeAttachment=v=>{attachment=structuredClone(v)};
   ws.deserializeAttachment=()=>structuredClone(attachment);
   ws.on('message',data=>room.message(ws,data.toString()));
   ws.on('close',()=>room.disconnect(ws));
   ws.on('error',()=>room.disconnect(ws));
   room.connect(ws,id);
  });
 });
 return {getByName};
}
