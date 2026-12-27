import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const assets={};
for(const name of [
 'index.html','manifest.webmanifest','roll.mjs','rules.mjs','board.mjs','dice.mjs','word-worker.mjs','history.mjs','records.mjs',
 'panel.mjs','share.mjs','definitions.mjs','challenge.mjs','comparison.mjs',
 'import.mjs','editor.mjs','photo-reader.mjs','photo-worker.mjs','photo-resolver.mjs','history.css'
])assets['/'+name]=await readFile('dist/'+name,'utf8');
const home=new URL(process.env.QLESS_HOME||'https://qless.j3d1.chatgpt.site/');
if(home.protocol!=='https:'||home.username||home.password||home.pathname!=='/'||home.search||home.hash)
 throw new Error('QLESS_HOME must be an HTTPS origin');
assets['/index.html']=assets['/index.html'].replace('</head>',`<meta name="qless-home" content="${home.origin}"></head>`);
const images={};
for(const name of ['home','challenge','together','icon-180','icon-192','icon-512']){
 const path='/images/'+name+'.png';
 images[path]=await readFile('dist'+path,'base64');
}
assets['/robots.txt']='User-agent: *\nDisallow: /api/\nSitemap: '+home.origin+'/sitemap.xml\n';
assets['/sitemap.xml']='<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+home.href+'</loc></url></urlset>';
assets['/wordlist.txt']=await readFile(process.env.QLESS_WORDLIST||'examples/wordlist.txt','utf8');
const digest=createHash('sha256').update(assets['/wordlist.txt']).digest('hex');
assets['/word-worker.mjs']=assets['/word-worker.mjs'].replace("'wordlist.txt'","'wordlist.txt?v="+digest.slice(0,16)+"'");
const shared=['rules','board','dice'].map(name=>assets['/'+name+'.mjs']).join('\n');
const source=(shared+'\n'+await readFile('worker/api.mjs','utf8')).replace(/^import .*\.mjs.*;\n/gm,'').replace(/^export /gm,'');
const worker=source+'\nconst assets='+JSON.stringify(assets)+';\nconst images='+JSON.stringify(images)
 +';\nconst home='+JSON.stringify(home.origin)+';\n'+await readFile('worker/discovery.mjs','utf8')+`
let dict;
function isSolved(board){
 const {complete,words}=wordsOnBoard(board);
 if(!complete)return false;
 dict??=new Set(assets['/wordlist.txt'].trim().toUpperCase().split(/\\s+/));
 return words.every(({word})=>dict.has(word));
}
export default {async fetch(req,env){
 const url=new URL(req.url),p=url.pathname;
 if(p==='/api/challenge'){
  try{return env.DB?await challengeApi(req,env.DB,isSolved):error('Challenges are unavailable.',503)}
  catch(e){console.error('Q-less challenge:',e.message);return error('Could not access this challenge.',503)}
 }
 if(p==='/api/history'){
  try{return env.DB?await historyApi(req,env.DB,isSolved):error('History is unavailable.',503)}
  catch(e){console.error('Q-less history:',e.message);return error('Could not access game history.',503)}
 }
 if(p==='/api/room'){
  try{return env.DB?await roomApi(req,env.DB,isSolved):error('Rooms aren’t available right now.',503)}
  catch(e){console.error('Q-less room:',e.message);return error('Room connection interrupted. Try again.',503)}
 }
 if(req.method!=='GET'&&req.method!=='HEAD')return new Response(null,{status:405});
 return serveAsset(url,req.method==='HEAD',env.DB);
}};
`;
await mkdir('dist/server',{recursive:true});await writeFile('dist/server/index.js',worker);
