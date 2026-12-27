import {personalRecords} from './records.mjs';
import {setupImport} from './import.mjs';
import {fitPanel,dismissPanel} from './panel.mjs';
import {arrangementKey,wordsOnBoard} from './rules.mjs';
import {drawBoard,openShare,timeLabel as duration} from './share.mjs';

export function newId(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}

export function deviceId(storage){
 const key='qless-device';
 const current=storage.getItem(key);
 if(/^[a-f0-9]{32}$/.test(current))return current;
 const id=newId();
 storage.setItem(key,id);
 if(storage.getItem(key)!==id)throw Error('Storage unavailable');
 return id;
}

// One entry per layout means two open tabs can drain the queue independently.
// Persist before sending so a reroll, offline session or reload cannot lose a win.
export function createArchive(storage,send){
 const prefix='qless-outbox:';
 const pending=new Map(),volatile=new Set(),blocked=new Set();
 let revision=0;
 try{
  for(const key of Object.keys(storage)){
   if(!key.startsWith(prefix))continue;
   try{
    const item=JSON.parse(storage.getItem(key));
    if(item?.op==='save'&&item.gameId&&Number.isFinite(item.solvedAt))pending.set(key,item);
   }catch{}
  }
 }catch{}
 const inFlight=new Map();
 async function flush(){
  // A quota outage must not fan out into a request per offline solve.
  const batch=[...pending];
  for(let i=0;i<batch.length;i+=2){
   const saved=await Promise.all(batch.slice(i,i+2).map(([key,item])=>{
    if(!pending.has(key)||blocked.has(key))return true;
    if(!inFlight.has(key)){
     const task=send(item).then(()=>{
      pending.delete(key);volatile.delete(key);revision++;
      try{storage.removeItem(key)}catch{}
      return true;
     }).catch(error=>{
      // An old dictionary or an identity conflict may affect a single
      // entry. Retain it locally without starving the rest of this device.
      if([400,409,422].includes(error.status)){blocked.add(key);return true}
      return false;
     }).finally(()=>inFlight.delete(key));
     inFlight.set(key,task);
    }
    return inFlight.get(key);
   }));
   if(saved.includes(false))break;
  }
 }
 function record(gameId,dice,solvedAt,elapsedMs){
  const board=dice.map(({id,x,y,letter})=>({id,x,y,letter}));
  const item={op:'save',gameId,board,solvedAt,elapsedMs};
  const key=prefix+gameId+':'+arrangementKey(board);
  if(!pending.has(key)){
   pending.set(key,item);
   try{storage.setItem(key,JSON.stringify(item))}catch{volatile.add(key)}
  }
  return flush();
 }
 // Show locally saved wins while the server catches up. Keep the server
 // offsets and cached records independent of this temporary merged view.
 function withLocal(games){
  if(!pending.size)return games;
  const merged=new Map(games.map(g=>[g.gameId,g]));
  for(const {gameId,board,solvedAt,elapsedMs} of pending.values()){
   if(!Array.isArray(board)||board.length!==12||!board.every(d=>d&&/^[A-Z]$/.test(d.letter)
    &&Number.isSafeInteger(d.x)&&Number.isSafeInteger(d.y)))continue;
   const {complete,words}=wordsOnBoard(board);
   if(!complete)continue;
   const game=merged.get(gameId)??{gameId,mode:'solo',solutions:[]};
   const key=arrangementKey(board);
   if(game.solutions.some(s=>arrangementKey(s.board)===key))continue;
   const local={board,words:words.map(w=>w.word),mode:'solo',participants:[],solvedAt,elapsedMs};
   const solutions=[...game.solutions,local].sort((a,b)=>a.solvedAt-b.solvedAt);
   merged.set(gameId,{...game,solutions});
  }
  return [...merged.values()].sort((a,b)=>b.solutions.at(-1).solvedAt-a.solutions.at(-1).solvedAt);
 }
 async function list(offset){
  let result;
  try{result=await send({op:'list',offset})}
  catch(error){
   if(offset||!pending.size)throw error;
   return {offset:0,more:false,games:withLocal([]),localOnly:true};
  }
  return {...result,offset:offset+result.games.length,games:offset?result.games:withLocal(result.games)};
 }
 // Keep a session-only index, never an independent set of counters. On
 // subsequent solves only the new layouts need to cross the network.
 const byId=new Map();
 let offset=0,reading=Promise.resolve();
 let attempts;
 async function readAttempts(){
  const result=[];
  let after=null;
  do{
   const page=await send({op:'attempts',after});
   result.push(...page.games);
   after=page.next;
  }while(after);
  return result;
 }
 async function sync(refresh){
  if(refresh||!attempts)attempts=await readAttempts();
  for(;;){
   const before=revision;
   const {entries,more}=await send({op:'records',offset});
   for(const {gameId,letters,solution} of entries){
    if(!byId.has(gameId))byId.set(gameId,{gameId,letters,solutions:[]});
    byId.get(gameId).solutions.push(solution);
   }
   offset+=entries.length;
   if(!more&&before===revision)return withLocal([...byId.values(),...attempts]);
  }
 }
 function all(refreshAttempts=true){
  // A save can land during a previous read. Always start after that
  // read advances the offset, even when it only fetched a partial page.
  const read=()=>sync(refreshAttempts);
  reading=reading.then(read,read);
  return reading;
 }
 async function savePhysical(gameId,board,solvedAt){
  await send({op:'save',gameId,mode:'physical',board,solvedAt,elapsedMs:null});
  revision++;
 }
 return {record,flush,savePhysical,all,list,get blocked(){return blocked.size},get unsaved(){return pending.size},get volatile(){return volatile.size}};
}

function node(tag,className,text){
 const el=document.createElement(tag);
 el.className=className;
 if(text!=null)el.textContent=text;
 return el;
}
export function boardImage(solution,thumb=false,highlight,frame){
 const canvas=node('canvas',thumb?'game-thumb':'game-board');
 // Comparison cards are capped at 259 CSS pixels high. Match their backing
 // size to the display density instead of allocating a full export per player.
 const unit=frame?Math.min(60,24*Math.ceil(devicePixelRatio||1)):60;
 canvas.width=thumb?192:15*unit;
 canvas.height=thumb?168:11*unit;
 canvas.setAttribute('role','img');
 canvas.setAttribute('aria-label',solution.words.join(', '));
 const inset=thumb?12:38*unit/60;
 const step=drawBoard(canvas.getContext('2d'),solution.board,{
  x:inset,y:inset,width:canvas.width-2*inset,height:canvas.height-2*inset,...frame
 },thumb?null:{x:0,y:0,width:canvas.width,height:canvas.height,minRadius:unit/24},highlight);
 if(step)canvas.dataset.step=step;
 return canvas;
}
const dayLabel=new Intl.DateTimeFormat(undefined,{month:'long',day:'numeric'});
const clockLabel=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const shortDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
function playedAt(ms){
 const date=new Date(ms);
 const day=date.getFullYear()===new Date().getFullYear()?shortDate.format(date):date.toLocaleDateString();
 return day+', '+clockLabel.format(date).replace(/\s/g,'\u00a0');
}
const modeLabel=game=>({physical:'Real Dice',together:'Together',challenge:'Challenge',solo:'Solo'})[game.mode];

export function solveLabel({mode,elapsedMs,timeHidden},clockOn){
 return clockOn&&!timeHidden&&mode!=='physical'?duration(elapsedMs):'';
}
export function appendSolveTime(parent,solution,clockOn,{before=null,own=false}={}){
 const label=solveLabel(solution,clockOn);
 if(!label)return;
 const time=node('span','game-time',label);
 time.prepend(document.querySelector('#clock-toggle svg').cloneNode(true));
 if(own)time.prepend('You · ');
 time.setAttribute('aria-label',(own?'Your solve time ':'Solve time ')+label);
 parent.insertBefore(time,before);
}

export function dayHeading(at){
 const day=new Date(at),now=new Date(),yesterday=new Date(now);
 yesterday.setDate(now.getDate()-1);
 if(day.toDateString()===now.toDateString())return 'Today';
 if(day.toDateString()===yesterday.toDateString())return 'Yesterday';
 if(day.getFullYear()!==now.getFullYear())return day.toLocaleDateString(undefined,{dateStyle:'medium'});
 return dayLabel.format(day);
}
function wordLabel(words){
 return [...words].sort((a,b)=>b.length-a.length)
  .map(w=>w[0]+w.slice(1).toLowerCase()).join(' · ');
}

export function setupHistory(archive,clockVisible,durable,challenges,dictionary){
 const get=id=>document.getElementById(id);
 const dialog=get('history-dialog'),list=get('history-list'),detail=get('history-detail');
 const back=get('history-back'),title=get('history-title'),more=get('history-more');
 const status=get('history-status'),retry=get('history-retry'),rows=get('history-rows');
 let request=0,offset=0,selected,scroll=0,lastDay;
 const seen=new Set();
 const add=get('history-add'),importer=get('import-board'),records=get('personal-records');
 const tabs=[['games','history-saved'],['challenges','challenge-recent'],['records','personal-records']];
 let recordRequest=0;
 const atRisk='Couldn’t save. Keep this tab open and retry.';
 function selectTab(name){
  for(const [tab,section] of tabs){
   get('history-'+tab).setAttribute('aria-pressed',String(tab===name));
   get(section).hidden=tab!==name;
  }
  dialog.scrollTop=0;
 }
 for(const [name] of tabs)get('history-'+name).onclick=()=>{
  fitPanel(dialog,()=>{
   selectTab(name);
   if(name==='records'&&!records.childNodes.length)loadRecords();
  });
 };
 const glyph=id=>get(id).querySelector('svg').cloneNode(true);
 function view(game,index,moveFocus){
  fitPanel(dialog,()=>renderGame(game,index,moveFocus));
 }
 function renderGame(game,index,moveFocus){
  const solution=game.solutions[index];
  title.textContent='Saved Game';title.className='sr-only';
  list.hidden=add.hidden=true;detail.hidden=false;back.hidden=false;
  back.lastChild.textContent=records.hidden?'History':'Records';
  back.setAttribute('aria-label',records.hidden?'Back to history':'Back to records');
  const caption=node('div','game-caption'),text=node('div','');
  text.append(node('strong','',wordLabel(solution.words)),
   node('p','',modeLabel(solution)+' · '+playedAt(solution.solvedAt)));
  if(solution.participants.length)text.append(node('p','',solution.participants.join(', ')));
  caption.append(text);
  appendSolveTime(caption,solution,clockVisible());
  const controls=node('div','game-controls');
  const share=node('button','panel-action main-action','Share Image');
  share.prepend(glyph('share-open'));
  share.onclick=()=>openShare({...solution,clockOn:clockVisible()});
  detail.replaceChildren(boardImage(solution),caption,controls);
  if(game.solutions.length>1){
   const nav=node('div','solution-nav');
   const arrow=(direction,label)=>{
    const btn=node('button','panel-action panel-icon');
    btn.setAttribute('aria-label',label+' solution');
    const icon=glyph('history-back');
    if(direction>0)icon.style.transform='rotate(180deg)';
    btn.append(icon);
    btn.disabled=!game.solutions[index+direction];
    btn.onclick=()=>view(game,index+direction,direction);
    return btn;
   };
   const prev=arrow(-1,'Previous'),next=arrow(1,'Next');
   const label=node('span','',(index+1)+' of '+game.solutions.length);
   label.setAttribute('aria-live','polite');
   nav.append(prev,label,next);
   controls.append(nav);
   if(moveFocus){
    const target=moveFocus===1?next:prev;
    (target.disabled?(moveFocus===1?prev:next):target).focus({preventScroll:true});
   }
  }
  const challenge=node('button','panel-action invite','Challenge');
  challenge.prepend(glyph('result-challenge'));
  challenge.onclick=()=>challenges.invite({...solution,clockOn:clockVisible()});
  controls.append(challenge,share);
  if(!moveFocus){dialog.scrollTop=0;back.focus({preventScroll:true})}
 }
 function row(game){
  const first=game.solutions[0],n=game.solutions.length;
  const btn=node('button','game-row');
  const meta=node('span','game-meta');
  const when=game.solutions.at(-1).solvedAt;
  const thumb=boardImage(first,true);
  thumb.setAttribute('aria-hidden','true');
  meta.append(node('strong','',wordLabel(first.words)),
   node('span','game-when',modeLabel(game)+' · '+clockLabel.format(when)));
  if(n>1)meta.append(node('span','game-count',n+' layouts'));
  btn.append(thumb,meta);
  appendSolveTime(btn,first,clockVisible());
  btn.onclick=()=>{
   selected=btn;scroll=dialog.scrollTop;
   view(game,0);
  };
  return btn;
 }
 function showList(){
  detail.hidden=back.hidden=importer.hidden=true;list.hidden=add.hidden=false;
  title.className='';title.textContent='Game History';
 }
 function renderRecords(data){
  const totals=node('div','record-totals');
  totals.append(node('strong','',data.games.toLocaleString()),node('span','','Games solved'));
  records.replaceChildren(totals);
  function metric(label,item,value){
   const button=node('button','record-row');
   const caption=node('span','',label);
   if(item?.ties>1)caption.append(node('small','',item.ties+' tied'));
   button.append(caption,node('strong','',value));
   button.disabled=!item;
   if(item){
    button.append(glyph('history-back'));
    button.onclick=()=>{
     selected=button;scroll=dialog.scrollTop;
     view({solutions:item.matches.map(match=>match.solution)},0);
    };
   }
   records.append(button);
  }
  if(data.games){
   const {longest,fewest,twoWord,fastest,fastestChallenge}=data;
   metric('Longest word',longest,longest.value[0]+longest.value.slice(1).toLowerCase());
   metric('Fewest words',fewest,fewest.value);
   metric('Two-word games',twoWord,twoWord?.value??0);
   if(clockVisible()&&fastest)metric('Fastest Solo',fastest,duration(fastest.value));
   if(clockVisible()&&fastestChallenge)metric('Fastest Challenge',fastestChallenge,duration(fastestChallenge.value));
  }else records.append(node('p','records-empty','Solve a game to set a record.'));
  if(archive.volatile)recordWarning(atRisk);
 }
 function recordWarning(text){
  const again=node('button','panel-action','Try Again');
  again.onclick=retryLoad;
  const warning=node('div','record-error');
  warning.setAttribute('role','alert');
  warning.append(node('p','records-empty',text),again);
  records.append(warning);
 }
 async function loadRecords(){
  const id=++recordRequest;
  const populated=!!records.querySelector('.record-totals');
  if(!populated)records.replaceChildren();
  else records.querySelector('.record-error')?.remove();
  const slow=setTimeout(()=>{
   if(!populated&&recordRequest===id)records.textContent='Loading records…';
  },180);
  try{
   await archive.flush();
   const data=personalRecords(await archive.all());
   if(recordRequest!==id)return;
   if(records.hidden||list.hidden)renderRecords(data);
   else fitPanel(dialog,()=>renderRecords(data));
  }catch{
   if(recordRequest!==id)return;
   if(!populated)records.replaceChildren();
   recordWarning(archive.volatile?atRisk:'Couldn’t load your records.');
  }finally{clearTimeout(slow)}
 }
 const editor=setupImport(importer,dialog,title,dictionary,async(board,words,gameId,solvedAt,signal)=>{
  await archive.savePhysical(gameId,board,solvedAt);
  if(signal.aborted||!dialog.open||importer.hidden)return;
  fitPanel(dialog,()=>{
   editor.close();
   importer.hidden=true;
   const solution={board,words,mode:'physical',solvedAt,elapsedMs:null,participants:[]};
   const game={...solution,gameId,solutions:[solution]};
   records.replaceChildren();recordRequest++;
   selectTab('games');
   renderGames({games:[game],more:true},true);
   selected=rows.querySelector('.game-row');scroll=0;
   renderGame(game,0);
  });
  load(true);
 },newId);
 add.onclick=()=>fitPanel(dialog,()=>{
  list.hidden=add.hidden=true;
  back.hidden=false;back.lastChild.textContent='';
  back.setAttribute('aria-label','Back to history');
  importer.hidden=false;
  dialog.scrollTop=0;
  editor.open();
  back.focus({preventScroll:true});
 });
 back.onclick=()=>{
  if(!importer.hidden){
   if(editor.back())return;
   fitPanel(dialog,()=>{editor.close();showList()});add.focus({preventScroll:true});
  }else{
   fitPanel(dialog,showList);
   (selected?.isConnected?selected:get('history-games')).focus({preventScroll:true});
   dialog.scrollTop=scroll;
  }
 };
 function renderGames(result,reset){
  if(reset){
   rows.replaceChildren();seen.clear();offset=0;lastDay=null;
  }
  for(const game of result.games){
   if(seen.has(game.gameId))continue;
   const day=dayHeading(game.solutions.at(-1).solvedAt);
   if(day!==lastDay)rows.append(node('h3','history-day',day));
   lastDay=day;
   rows.append(row(game));seen.add(game.gameId);
  }
  offset=result.offset??result.games.length;
  more.hidden=!result.more;
  status.textContent=seen.size?'':'No games yet. Shared rolls are in Challenges.';
  if(!seen.size)status.prepend(glyph('history-open'));
  retry.hidden=!archive.volatile&&!result.localOnly;
  if(result.localOnly)status.textContent="Showing unsynced games on this device.";
  if(archive.blocked)status.textContent="A game couldn’t sync. It’s still on this device.";
  if(archive.volatile)status.textContent=atRisk;
 }
 async function load(reset){
  const id=++request;
  more.disabled=retry.disabled=true;
  // Open directly onto the list on a fast connection. On a slow one, show
  // progress in the space reserved for the first row, keeping Close available.
  const slow=setTimeout(()=>{
   if(id!==request||!dialog.open)return;
   if(dialog.hasAttribute('data-waiting')){
    status.textContent='Loading games…';
    dialog.removeAttribute('data-waiting');
   }else (reset?retry:more).textContent='Loading…';
  },180);
  try{
   await archive.flush();
   if(id!==request)return;
   const result=await archive.list(reset?0:offset);
   if(id!==request)return;
   if(list.hidden||get('history-saved').hidden)renderGames(result,reset);
   else fitPanel(dialog,()=>renderGames(result,reset));
  }catch{
   if(id!==request)return;
   fitPanel(dialog,()=>{
    status.textContent=archive.volatile?atRisk:navigator.onLine?'Couldn’t load your games.':'You’re offline.';
    more.hidden=true;retry.hidden=false;
   });
  }finally{
   clearTimeout(slow);
   if(id===request){
    more.disabled=retry.disabled=false;
    more.textContent='More Games';retry.textContent='Try Again';
    dialog.removeAttribute('data-waiting');
   }
  }
 }
 if(!durable)get('history-device').textContent='Storage unavailable. History lasts until this tab closes.';
 get('history-open').onclick=()=>{
  if(dialog.open)return;
  records.replaceChildren();
  const alerted=get('history-open').hasAttribute('data-alert');
  showList();selectTab(alerted?'challenges':'games');
  rows.replaceChildren();status.textContent='';
  more.hidden=retry.hidden=true;
  dialog.toggleAttribute('data-waiting',!alerted);
  dialog.showModal();dialog.scrollTop=0;
  load(true);
  // Populate both tabs once per visit. Switching back keeps the existing rows.
  challenges.recent(get('challenge-recent'));
 };
 more.onclick=()=>load(false);
 function refresh(){
  if(!dialog.open||list.hidden)return archive.flush();
  if(records.hidden){recordRequest++;records.replaceChildren()}
  else loadRecords();
  return load(true);
 }
 async function retryLoad(){
  if(dictionary.waiting())await dictionary.retry();
  refresh();
 }
 retry.onclick=retryLoad;
 window.addEventListener('online',refresh);
 document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&(archive.unsaved||dictionary.waiting()||dialog.open))refresh();
 });
 get('history-done').onclick=()=>dismissPanel(dialog);
 dialog.oncancel=e=>{e.preventDefault();dismissPanel(dialog)};
 dialog.onclose=()=>{
  if(dialog.open)return;
  request++;recordRequest++;
  editor.close();
 };
 return refresh;
}
