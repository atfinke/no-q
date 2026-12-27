// Invite previews use only the sender's display name. The artwork is static.
const previews={
 home:['Play Qless','A word dice game for one or more players.','Qless'],
 together:['Join the game','Play together on the same board.','Qless Together'],
 challenge:['Can you solve this roll?','Try a twelve-die challenge.','Qless Challenge']
};
async function inviteCaption(kind,params,db){
 const fallback=previews[kind][0];
 if(!db||kind==='home')return fallback;
 const from=params.get('from');
 if(kind==='together'&&!hex(from,12))return fallback;
 try{
  // A room can have several senders. Never guess from the current seats.
  const row=kind==='challenge'
   ?await db.prepare('SELECT name FROM qchallenges WHERE code=?').bind(params.get('challenge')).first()
   :await db.prepare(`SELECT p.name FROM qplayers p JOIN qrooms r ON r.code=p.room
     WHERE r.code=? AND r.expires>? AND p.id=?`).bind(params.get('room'),Date.now(),from).first();
  const name=row?.name?.replace(/[\p{Cc}\p{Bidi_Control}]/gu,' ').replace(/\s+/gu,' ').trim();
  if(!name||name.toLowerCase()==='player')return fallback;
  return kind==='challenge'?name+' challenged you to Qless':'Join '+name+'’s game';
 }catch{return fallback}
}
function escapeAttribute(text){
 return text.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}
async function metadata(url,privatePage,db){
 const kind=hex(url.searchParams.get('challenge'),32)?'challenge':
  hex(url.searchParams.get('room'),32)?'together':'home';
 const [label,description,alt]=previews[kind];
 const caption=await inviteCaption(kind,url.searchParams,db);
 const image=home+'/images/'+kind+'.png?v=5';
 const title=kind==='home'?'Q-Less | Play the word dice game online':'Q-Less | '+label;
 return `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${home}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Q-Less">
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
 '@context':'https://schema.org','@type':'Game',name:'Q-Less',description,url:home+'/',image
})}</script>`}`;
}
async function serveAsset(url,head,db){
 const path=url.pathname==='/'?'/index.html':url.pathname;
 const privatePage=url.pathname!=='/'||!!url.search;
 const headers={'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
 if(privatePage)headers['X-Robots-Tag']='noindex, nofollow';
 if(Object.hasOwn(images,path)){
  headers['Content-Type']='image/png';
  headers['Cache-Control']='public, max-age=86400';
  return new Response(head?null:Uint8Array.from(atob(images[path]),c=>c.charCodeAt(0)),{headers});
 }
 if(!Object.hasOwn(assets,path))return new Response(null,{status:404,headers});
 const type={txt:'text/plain',mjs:'text/javascript',css:'text/css',html:'text/html',xml:'application/xml',webmanifest:'application/manifest+json'};
 headers['Content-Type']=type[path.split('.').at(-1)]+'; charset=utf-8';
 if(path==='/wordlist.txt'&&url.searchParams.has('v'))headers['Cache-Control']='public, max-age=604800';
 let body=assets[path];
 if(path==='/index.html'){
  if(privatePage)headers['Cache-Control']='private, no-store';
  if(!head){
   const tags=await metadata(url,privatePage,db);
   body=body.replace('<!-- page metadata -->',()=>tags);
  }
 }
 return new Response(head?null:body,{headers});
}
