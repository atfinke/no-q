// A roll is one observation, even across reloads and later layouts.
export function difficulty(board){
 const letters=board.map(d=>d.letter).sort().join('');
 return {letters,vowels:letters.match(/[AEIOU]/g)?.length||0,repeats:12-new Set(letters).size,rare:letters.match(/[JKXZ]/g)?.length||0};
}
export function shape(words){
 const lengths=words.map(w=>w.length);
 return {words:words.length,longest:Math.max(...lengths),crossings:lengths.reduce((a,b)=>a+b,0)-12};
}
export const sources=['github','google','linkedin','hackernews','other','unknown'];
const DAY=86400000,random=()=>crypto.randomUUID().replaceAll('-','');
const key='noq-play-v1';
export function playMetrics(storage,url,replace,post){
 let state={},source=null,current;
 if(url.searchParams.get('via')==='portfolio'){
  const src=url.searchParams.get('src');
  if(!url.searchParams.has('room')&&!url.searchParams.has('challenge'))source=sources.includes(src)?src:'unknown';
  url.searchParams.delete('via');url.searchParams.delete('src');
  try{replace(url)}catch{}
 }
 try{state=JSON.parse(storage?.getItem(key))||{}}catch{}
 const now=Date.now();
 // Respect any expiration already issued by an older build.
 if((state.expires!=null&&state.expires<=now)||!/^[0-9a-f]{32}$/.test(state.profile))state={profile:random()};
 const queue=Array.isArray(state.queue)?state.queue.filter(r=>r?.started>now-7*DAY).slice(-8):[];
 current=state.current?.started>now-7*DAY?state.current:null;
 function save(){
  try{storage?.setItem(key,JSON.stringify({...state,queue,current}))}catch{}
 }
 save();
 // Limit retained offline work. The game and its own history never wait for metrics.
 async function flush(){
  if(!queue.length)return;
  const batch=queue.slice();
  try{
   if(!(await post(batch)).ok)return;
   for(const row of batch){
    const i=queue.indexOf(row);if(i>=0)queue.splice(i,1);
   }
   save();
  }catch{}
 }
 function checkpoint(){
  if(!current||current.sent===current.rev)return;
  current.sent=current.rev;
  const {game,sent,...row}=current;
  const prior=queue.findIndex(r=>r.id===row.id);
  if(prior>=0)queue.splice(prior,1);
  if(queue.length>=8)queue.shift();
  queue.push(row);
  save();void flush();
 }
 function update(game,change,send=false){
  if(current?.game!==game)return;
  change(current);
  current.rev++;
  if(send)checkpoint();
 }
 void flush();
 return {
  profile:state.profile,flush,checkpoint,
  move(game,board){
   if(current?.game!==game){
    checkpoint();
    current={id:random(),game,profile:state.profile,started:Date.now(),source,rev:0,moves:0,checks:0,validationErrors:0,rejected:false,
     layouts:0,elapsedMs:null,rerolled:false,...difficulty(board)};
    source=null;
   }
   update(game,r=>r.moves++,current.moves===0);
  },
  check:game=>update(game,r=>r.checks++),
  // One fully connected board with a non-word before the first solve.
  // A dictionary outage says nothing about the player's solution.
  reject(game){
   if(current?.rejected===false&&!current.layouts)update(game,r=>r.rejected=true);
  },
  validationError:game=>update(game,r=>r.validationErrors++),
  solve:(game,words,elapsedMs)=>update(game,r=>{
   if(!r.layouts)Object.assign(r,shape(words),{elapsedMs,firstMoves:r.moves});
   r.layouts++;
  },true),
  reroll:game=>update(game,r=>r.rerolled=true,true)
 };
}
