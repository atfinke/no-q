// Input is a set of daily, aggregate account forecasts. Include both games
// and the personal site. Never send data from players to this tool.
import {readFileSync} from 'node:fs';
const limits={workers:100000,doRequests:100000,durationGBs:13000,d1Reads:5000000,d1Writes:100000,
 objectReads:5000000,objectWrites:100000};
export function budget(apps){
 const totals={};
 if(!apps||!Object.keys(apps).length)throw Error('No usage inputs');
 for(const app of Object.values(apps)){
  for(const name of ['workers','objectCalls','frames','activeSeconds','d1Reads','d1Writes','objectReads','objectWrites']){
   if(!Number.isSafeInteger(app[name])||app[name]<0)throw Error('Missing or invalid metric '+name);
   totals[name]=(totals[name]||0)+app[name];
  }
 }
 totals.doRequests=totals.objectCalls+Math.ceil(totals.frames/20);
 totals.durationGBs=totals.activeSeconds*128/1000;
 return Object.fromEntries(Object.entries(limits).map(([k,limit])=>{
  const used=totals[k],fraction=used/limit;
  return [k,{used,limit,percent:Math.round(fraction*1000)/10,
   status:fraction>=1?'exhausted':fraction>=.85?'critical':fraction>=.7?'warning':'ok'}];
 }));
}
if(import.meta.main){
 const report=budget(JSON.parse(readFileSync(process.argv[2],'utf8')));
 console.table(report);
 if(Object.values(report).some(r=>r.status!=='ok'))process.exitCode=1;
}
