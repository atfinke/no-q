import {readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {dictionary} from './dictionary.mjs';

const production=process.argv.includes('--production');
if(production&&(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(process.env.QLESS_DATABASE_ID)||
 /^00000000-0000-/.test(process.env.QLESS_DATABASE_ID)))throw Error('Production D1 binding required');
const home=new URL(process.env.QLESS_HOME||'https://noq.andrewfinke.com/');
if(production&&home.origin!=='https://noq.andrewfinke.com')throw Error('Unexpected production origin');
if(home.protocol!=='https:'||home.username||home.password||home.pathname!=='/'||home.search||home.hash)
 throw Error('QLESS_HOME must be an HTTPS origin');
const {text,notice,words,version}=dictionary(process.env,production);
const dir='.noq/public';
await rm(dir,{recursive:true,force:true});
await mkdir(dir+'/images',{recursive:true});
await mkdir('dist/server',{recursive:true});
// Only allowlisted browser assets, never the source directory or generated server.
for(const name of [
 'manifest.webmanifest','roll.mjs','rules.mjs','board.mjs','dice.mjs','word-worker.mjs','history.mjs','records.mjs',
 'panel.mjs','share.mjs','definitions.mjs','challenge.mjs','comparison.mjs','room-link.mjs',
 'import.mjs','editor.mjs','photo-reader.mjs','photo-worker.mjs','photo-resolver.mjs','history.css'
]){
 let source=await readFile('dist/'+name,'utf8');
 if(name==='word-worker.mjs')source=source.replace("'wordlist.txt'","'wordlist.txt?v="+version+"'");
 await writeFile(dir+'/'+name,source);
}
for(const name of ['home','challenge','together','icon-180','icon-192','icon-512']){
 const path='/images/'+name+'.png';
 await writeFile(dir+path,await readFile('dist'+path));
}
await writeFile(dir+'/robots.txt','User-agent: *\nDisallow: /api/\nSitemap: '+home.origin+'/sitemap.xml\n');
await writeFile(dir+'/sitemap.xml','<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+home.href+'</loc></url></urlset>');
await writeFile(dir+'/wordlist.txt',text);
if(notice)await writeFile(dir+'/wordlist-notice.txt',notice);
await writeFile(dir+'/_headers','/*\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n  Referrer-Policy: no-referrer\n  Cache-Control: no-cache\n/images/*\n  Cache-Control: public, max-age=86400\n');
const html=(await readFile('dist/index.html','utf8')).replace('</head>','<meta name="game-home" content="'+home.origin+'"></head>');
await writeFile('dist/server/config.mjs','export const home='+JSON.stringify(home.origin)+',html='+JSON.stringify(html)+';\n');
await writeFile('dist/server/lexicon.mjs',`import {contains} from '../../worker/lexicon.mjs';
import {wordsOnBoard} from '../rules.mjs';
const sorted=${JSON.stringify(text)};
const start=${text.length-words.join('\n').length-1};
export const version='${version}';
export const allowed=word=>contains(sorted,word,start);
export function isSolved(board){
 const {complete,words}=wordsOnBoard(board);
 return complete&&words.every(({word})=>allowed(word));
}
`);
await writeFile('dist/server/index.js',"export {default} from '../../tools/node-handler.mjs';\n");
await writeFile('.noq/client.js','');
