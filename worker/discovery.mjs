import {hex} from './api.mjs';
// Invite previews use only the sender's display name. The artwork is static.
const previews={
 home:['Play No Q','A word dice game for one or more players.','No Q'],
 together:['Join the game','Play together on the same board.','No Q Together'],
 challenge:['Can you solve this roll?','Try a twelve-die challenge.','No Q Challenge']
};
async function inviteCaption(kind,params,db,rooms){
 const fallback=previews[kind][0];
 if(!db||kind==='home')return fallback;
 const from=params.get('from');
 if(kind==='together'&&!hex(from,12))return fallback;
 try{
  // A room can have several senders. Never guess from the current seats.
  const row=kind==='together'&&rooms
   ?await rooms.getByName(params.get('room')).sender(from)
   :kind==='challenge'
   ?await db.prepare('SELECT name FROM qchallenges WHERE code=?').bind(params.get('challenge')).first()
   :await db.prepare(`SELECT p.name FROM qplayers p JOIN qrooms r ON r.code=p.room
     WHERE r.code=? AND r.expires>? AND p.id=?`).bind(params.get('room'),Date.now(),from).first();
  const name=row?.name?.replace(/[\p{Cc}\p{Bidi_Control}]/gu,' ').replace(/\s+/gu,' ').trim();
  if(!name||name.toLowerCase()==='player')return fallback;
  return kind==='challenge'?name+' challenged you to No Q':'Join '+name+'’s game';
 }catch{return fallback}
}
function escapeAttribute(text){
 return text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
export async function metadata(url,privatePage,db,home,rooms){
 const kind=hex(url.searchParams.get('challenge'),32)?'challenge':
  hex(url.searchParams.get('room'),32)?'together':'home';
 const [label,description,alt]=previews[kind];
 const caption=await inviteCaption(kind,url.searchParams,db,rooms);
 const image=home+'/images/'+kind+'.png?v=6';
 const title=kind==='home'?'No Q | Play the word dice game online':'No Q | '+label;
 return `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${home}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="No Q">
<meta property="og:title" content="${escapeAttribute(caption)}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${image}">
<meta property="og:image:alt" content="${alt}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
${privatePage?'<meta name="robots" content="noindex,nofollow">':
 `<meta property="og:url" content="${home}/">
<script type="application/ld+json">${JSON.stringify({
 '@context':'https://schema.org','@type':'Game',name:'No Q',description,url:home+'/',image
})}</script>`}`;
}
