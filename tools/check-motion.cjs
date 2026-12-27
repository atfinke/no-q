// Run on a complete audit-motion.cjs capture. Keep the original PNGs for
// visual review. Coordinates below refer to the fixed 390 x 700 phone scene.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const sharp=require('sharp');
const root=process.argv[2]||process.env.FRAMES||'.qa/motion';
const names=[
 'touch','bounds','roll','resize','desktop','roll120','win','share','return','history','editor',
 'words','reduced','join','unread','alerts','compare','instant','resume','room','duo',
 'duo-peer','idle','sync','sync-peer','race','race-peer','modes','badge','invite','clock',
 'interrupt','wide','manual','regrab','preference'
];
const capture={};
function checkFrames(name){
 const {frames,errors,misses,hz}=JSON.parse(readFileSync(join(root,name,'frames.json')));
 assert.deepEqual(errors,[],name);
 assert.equal(misses,0,name+' has irregular virtual frame times');
 assert.equal(hz,['desktop','roll120'].includes(name)?120:60);
 let mounted=false;
 for(const [i,{dice}] of frames.entries()){
  if(!mounted&&!dice.length&&['join','instant','resume'].includes(name))continue;
  mounted=true;
  assert.equal(dice.length,12,name+' dice count at '+i);
  for(const [x,y,w,h,letter,style,back] of dice){
   assert(Number.isFinite(x+y)&&w>0&&h>0&&/^[A-Z]$/.test(letter),name+' die at '+i);
   if(style.includes('flipping'))assert.match(back,/^[A-Z]$/,name+' new face at '+i);
  }
 }
 assert(mounted,name+' never mounted');
 if(['roll','roll120','resize','clock','interrupt','sync','sync-peer'].includes(name)){
  const start=frames.findIndex(f=>f.dice.some(d=>d[5].includes('flipping')));
  assert(start>0,name+' did not roll');
  // Pair by old visible letter and position. Die IDs are reassigned during a toss.
  const next=frames[start].dice.slice();
  for(const [x,y,,,letter] of frames[start-1].dice){
   const match=next.findIndex(d=>letter===d[4]&&Math.hypot(x-d[0],y-d[1])<1);
   assert(match>=0,name+' jumped at roll start');
   next.splice(match,1);
  }
  assert(frames.at(-1).dice.every(d=>!d[5].includes('flipping')),name+' unfinished roll');
 }
 capture[name]=frames;
 return frames.length;
}
async function green(name,i,left,top,width,height){
 return sharp(join(root,name,String(i).padStart(4,'0')+'.png'))
  .extract({left,top,width,height}).extractChannel('green').raw().toBuffer();
}
async function main(){
 const count=names.map(checkFrames).reduce((a,b)=>a+b,0);
 const {reduced,preference,regrab,win}=capture;
 assert(reduced.every(f=>!f.confetti&&!f.animations),'motion ran while reduced');
 assert(preference[10].confetti&&preference.slice(14).every(f=>!f.confetti),'confetti ignored preference change');
 for(const frames of [reduced,win]){
  const solved=frames.filter(f=>f.panel?.[0]==='review');
  assert(solved.length&&solved.every(f=>f.dice.every(d=>d[7]==='hidden')),'duplicate dice under result');
 }
 for(const name of ['room','editor','words','interrupt','join']){
  const frames=capture[name];
  const last=frames.findLastIndex(f=>f.panel);
  assert(last>0&&last<frames.length-1&&frames[last].panel[5]<.25,name+' abrupt or unfinished exit');
 }
 // A quick reversal must fade continuously, even if the close callback
 // runs one paint later than the end of the reversed animation.
 const exit=capture.interrupt.slice(30).map(f=>f.panel?.[5]??0);
 assert(exit[0]>0&&exit.every((a,i)=>!i||a<=exit[i-1]+.01),'flash during History reversal');
 const tile=i=>regrab[i].editor.find(d=>d[4]==='S');
 assert(Math.abs(tile(6)[1]-tile(5)[1])<10,'tile jumped under finger');
 assert(Math.abs(tile(21)[0]-tile(19)[0])<10,'tile snapped on cancellation');
 for(let i=3;i<=8;i++){
  const grid=await green('roll',i,262,55,128,76);
  assert(grid.some(g=>g>46),'blank grid corner at '+i);
 }
 const first=win.findIndex(f=>f.panel?.[0]==='review');
 const mean=async i=>{
  const pixels=await green('win',i,121,5,54,34);
  return pixels.reduce((a,b)=>a+b,0)/pixels.length;
 };
 assert(Math.abs(await mean(first)-await mean(first-1))<12,'double dim on solved panel entry');
 console.log(names.length,'sequences and',count,'frames passed motion regression checks.');
}
main().catch(e=>{console.error(e);process.exitCode=1});
