const {Miniflare,convertV4MiniflareOptions}=require('miniflare');
const {readFileSync,readdirSync}=require('node:fs');
const {resolve}=require('node:path');
const {WebSocket}=require('ws');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const out=resolve('.cloudflare/output/v1/workers/default');
const board=[[6,2],[5,1],[1,2],[3,2],[7,2],[0,2],[5,3],[4,2],[5,0],[2,2],[5,2],[6,4]]
 .map(([x,y],id)=>({id,letter:'LKNWLSTBSOAE'[id],x:x*60,y:y*60}));
const win=board.map(d=>d.id===11?{...d,x:300}:d);
const key=i=>i.toString(16).padStart(32,'0');
// Only the local load harness instruments a copy in memory. Production
// bundles, interactive tests and the restart test run without this shim.
function instrument(db){
 return {prepare:sql=>({bind:(...args)=>{
  const stmt=db.prepare(sql).bind(...args);
  async function execute(method){
   const result=await stmt[method]();
   console.log('NOQM '+result.meta.rows_read+' '+result.meta.rows_written+' 0');
   return result;
  }
  return {run:()=>execute('run'),all:()=>execute('all'),first:async()=>(await execute('all')).results[0]??null};
 }})};
}
function script(metrics,variant){
 const scriptPath=out+'/bundle/index.js';
 if(variant)return {script:readFileSync(scriptPath,'utf8').replace('Play No Q','Play No Q today')};
 if(!metrics)return {scriptPath};
 const source=readFileSync(scriptPath,'utf8').replaceAll('env.DB','instrument(env.DB)')
  .replace('storage.kv.put("room", data)',`(console.log("NOQM 0 0 1"),storage.kv.put("room", data))`);
 return {script:instrument.toString()+'\n'+source,handleStructuredLogs:log=>{
  const m=log.message?.match(/NOQM (\d+) (\d+) (\d+)/);
  if(m){metrics.read+=Number(m[1]);metrics.written+=Number(m[2]);metrics.roomPuts+=Number(m[3]);}
 }};
}
async function runtime(path,setup=true,metrics,variant=false){
 const config=JSON.parse(readFileSync(out+'/worker.config.json'));
 assert.equal(config.exports.Room.storage,'sqlite');
 const mf=new Miniflare(convertV4MiniflareOptions({
  modules:true,...script(metrics,variant),compatibilityDate:config.compatibilityDate,
  d1Databases:{DB:'test'},durableObjects:{ROOMS:{className:'Room',useSQLite:true}},
  // The multi-client workload represents distinct source IPs. The rate
  // limiter has its own same-IP burst case in the edge suite.
  ...(!metrics?{ratelimits:{CREATE_LIMIT:{namespace_id:config.env.CREATE_LIMIT.namespace,simple:config.env.CREATE_LIMIT.simple}}}:{}),
  ...(path?{resourcePersistencePath:path}:{}),
  assets:{directory:out+'/assets',binding:'ASSETS',assetConfig:{html_handling:'none'},routerConfig:{has_user_worker:true}},
  host:'127.0.0.1',port:0
 }));
 try{
 const url=await mf.ready;
 const db=await mf.getD1Database('DB');
 if(setup)for(const name of readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort()){
  const sql=readFileSync('drizzle/'+name,'utf8');
  for(const stmt of sql.split('--> statement-breakpoint'))if(stmt.trim())await db.prepare(stmt).run();
 }
 async function call(n,data,api='room',status=200){
  const response=await fetch(url.origin+'/api/'+api,{method:'POST',headers:{origin:url.origin,'content-type':'application/json','X-Qless-Device':key(n)},body:JSON.stringify(data)});
  const msg=await response.json();
  assert.equal(response.status,status,api+' '+data.op+' '+response.status+' '+(msg.error??''));
  return msg;
 }
 async function connect(seat){
  const messages=[],waiting=new Set();
  const socket=new WebSocket(url.origin.replace('http','ws')+'/api/socket?room='+seat.code,['noq.v1','seat.'+seat.token],{origin:url.origin});
  socket.on('message',raw=>{
   const msg=JSON.parse(raw);
   messages.push(msg);
   for(const f of waiting)f(msg);
  });
  const until=(pred,start=messages.length)=>new Promise((ok,fail)=>{
   const timer=setTimeout(()=>{waiting.delete(check);fail(Error('Timed out waiting for '+pred))},5000);
   const check=m=>{if(pred(m)){clearTimeout(timer);waiting.delete(check);ok(m)}};
   waiting.add(check);messages.slice(start).forEach(check);
  });
  await once(socket,'open');
  await until(r=>r.board,0);
  let seq=0;
  function send(body){socket.send(JSON.stringify({round:seat.round,...body}))}
  async function act(body){
   const id=++seq;
   const result=until(r=>r.ack===id);
   send({...body,seq:id});
   return result;
  }
  return {socket,messages,until,send,act,close:()=>socket.close()};
 }
 return {mf,db,url,call,connect};
 }catch(e){await mf.dispose();throw e}
}
module.exports={runtime,key,board,win};
