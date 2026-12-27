// GETs for invites are read-only. Neither the URL nor a private identifier is
// reflected into the canonical URL, social image, title, or structured data.
const previews={
 home:['Play word dice','A word dice game for one or more players.','Qless'],
 together:['Join a shared board','Play together on the same board.','Qless Together'],
 challenge:['Solve this roll','Try a twelve-die challenge.','Qless Challenge']
};
function metadata(url,privatePage){
 const kind=hex(url.searchParams.get('challenge'),32)?'challenge':
  hex(url.searchParams.get('room'),32)?'together':'home';
 const [caption,description,alt]=previews[kind];
 const image=home+'/images/'+kind+'.png?v=5';
 const title=kind==='home'?'Q-Less | Play the word dice game online':'Q-Less | '+caption;
 return `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${home}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Q-Less">
<meta property="og:title" content="${caption}">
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
function serveAsset(url,head){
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
  body=body.replace('<!-- page metadata -->',metadata(url,privatePage));
 }
 return new Response(head?null:body,{headers});
}
