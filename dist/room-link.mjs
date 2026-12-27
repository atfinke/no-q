// Ordered, reliable actions bypass the lossy 20 Hz motion lane. No timer
// runs on an idle open connection. A reconnect always starts with a snapshot.
export function roomLink(seat,{snapshot,motion,health}){
 const url=new URL('/api/socket',location.href);
 url.protocol=location.protocol==='https:'?'wss:':'ws:';
 url.searchParams.set('room',seat.code);
 let ws,retry,handshake,ready=false,stopped=false,failures=0,sequence=0,last=-1;
 const waiting=new Map();
 function failPending(){
  ready=false;
  clearTimeout(handshake);
  for(const done of waiting.values())done(null);
  waiting.clear();
 }
 function open(){
  if(stopped||ws||document.hidden)return;
  clearTimeout(retry);
  const started=Date.now();
  const socket=ws=new WebSocket(url,['noq.v1','seat.'+seat.token]);
  handshake=setTimeout(()=>socket.close(),8000);
  socket.onmessage=({data})=>{
   if(stopped||ws!==socket)return;
   let r;
   try{r=JSON.parse(data)}catch{return socket.close()}
   if(r.motion)return motion(r);
   if(!ready){
    clearTimeout(handshake);ready=true;last=-1;
    health('ok');
   }
   snapshot(r);
   waiting.get(r.ack)?.(r);waiting.delete(r.ack);
  };
  socket.onclose=e=>{
   if(ws!==socket||stopped)return;
   if(ready&&Date.now()-started>=15000)failures=0;
   ws=null;failPending();
   if(e.code===4004||e.code===4001||e.code===1008||++failures>5){
    stopped=true;health(e.code===4004?'expired':'closed');return;
   }
   health('retry');
   if(!document.hidden)retry=setTimeout(open,Math.min(8000,400*2**(failures-1))+Math.random()*250);
  };
 }
 function pause(){
  clearTimeout(retry);
  if(!ws)return;
  const socket=ws;ws=null;failPending();socket.close();
  if(!stopped)health('retry');
 }
 open();
 return {
  resume:open,pause,
  close(){stopped=true;pause()},
  action(body){
   if(!ready||ws?.readyState!==1)return Promise.resolve(null);
   const seq=++sequence;
   return new Promise(resolve=>{
    const timer=setTimeout(()=>{waiting.delete(seq);resolve(null);ws?.close()},6000);
    waiting.set(seq,r=>{clearTimeout(timer);resolve(r)});
    ws.send(JSON.stringify({round:seat.round,...body,seq}));
   });
  },
  move(cursor,cursorSeq,lease){
   if(!ready||ws?.readyState!==1||last===cursorSeq||ws.bufferedAmount>16384)return;
   ws.send(JSON.stringify({op:'motion',round:seat.round,cursor,cursorSeq,lease}));
   last=cursorSeq;
  }
 };
}
