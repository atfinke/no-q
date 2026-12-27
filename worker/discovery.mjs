// GETs for invites are read-only. Neither the URL nor a private identifier is
// reflected into the canonical URL, social image, title, or structured data.
function metadata(url,privatePage){
 const caption='Play word dice',description='A word dice game for one or more players.';
 const title='Q-Less | Play the word dice game online';
 return `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${home}/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Q-Less">
<meta property="og:title" content="${caption}">
<meta property="og:description" content="${description}">
${privatePage?'<meta name="robots" content="noindex,nofollow">':
 `<meta property="og:url" content="${home}/">
<script type="application/ld+json">${JSON.stringify({
 '@context':'https://schema.org','@type':'Game',name:'Q-Less',description,url:home+'/'
})}</script>`}`;
}
function serveAsset(url,head){
 const path=url.pathname==='/'?'/index.html':url.pathname;
 const privatePage=url.pathname!=='/'||!!url.search;
 const headers={'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
 if(privatePage)headers['X-Robots-Tag']='noindex, nofollow';
 if(!Object.hasOwn(assets,path))return new Response(null,{status:404,headers});
 const type={txt:'text/plain',mjs:'text/javascript',css:'text/css',html:'text/html',xml:'application/xml'};
 headers['Content-Type']=type[path.split('.').at(-1)]+'; charset=utf-8';
 let body=assets[path];
 if(path==='/index.html'){
  if(privatePage)headers['Cache-Control']='private, no-store';
  body=body.replace('<!-- page metadata -->',metadata(url,privatePage));
 }
 return new Response(head?null:body,{headers});
}
