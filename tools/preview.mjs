import {localRooms} from './local-rooms.mjs';
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {localDB} from './local-db.mjs';
import worker from '../dist/server/index.js';
const DB=localDB(process.env.QLESS_DB || 'qless.local.sqlite');
const arg=process.argv.slice(2);
// Let the OS assign each browser test its own port when PORT is "0".
const port=Number((arg.includes('--port')&&arg[arg.indexOf('--port')+1])||process.env.PORT||4173);
const server=createServer(async(req,res)=>{
 try{
  const href='http://'+req.headers.host+req.url;
  if(req.url==='/__qa'){
   res.setHeader('Content-Type','text/html');
   res.end('<!doctype html><title>No Q layout test</title><style>body{margin:0;background:#14231d;color:white;display:flex;gap:8px;flex-wrap:wrap}iframe{border:0;display:block}</style><div>320 × 560<iframe title="Phone portrait" src="/" width="320" height="560"></iframe></div><div>653 × 280<iframe title="Phone landscape" src="/" width="653" height="280"></iframe></div><div>820 × 740<iframe title="Tablet" src="/" width="820" height="740"></iframe></div>');
   return;
  }
  const reply=await worker.fetch(new Request(href,{method:req.method,headers:req.headers,...(req.method==='GET'||req.method==='HEAD'?{}:{body:Readable.toWeb(req),duplex:'half'})}),{DB,rooms});
  res.writeHead(reply.status,Object.fromEntries(reply.headers));
  if(reply.body)Readable.fromWeb(reply.body).pipe(res);else res.end();
 }catch(e){console.error(e);res.writeHead(500).end()}
});
const rooms=localRooms(server,DB,process.env.QLESS_DB||'qless.local.sqlite');
server.listen(port,process.env.QLESS_HOST||'0.0.0.0',function(){process.send?.(this.address().port)});
