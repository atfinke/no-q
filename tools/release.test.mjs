import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../dist/server/index.js';
import {faces} from '../dist/dice.mjs';
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
test('public rolls always draw one real face per die and expose no debug win',()=>{
 assert.doesNotMatch(html,/preview-win|practiceRolls|practiceSelection/);
 assert.match(html,/import \{faces\} from ['"]\.\/dice.mjs['"]/);
 const definitions=html.slice(html.indexOf('function roll('),html.indexOf('function position('));
 const roll=new Function('faces',definitions+'return roll;')(faces);
 const seen=faces.map(()=>new Set());
 for(let n=0;n<300;n++){
  const result=roll();assert.equal(result.length,faces.length);
  result.forEach((letter,i)=>{assert(faces[i].includes(letter));seen[i].add(letter)});
 }
 seen.forEach((letters,i)=>assert.equal(letters.size,new Set(faces[i]).size));
});
test('the local game serves the page and a playable dictionary',async()=>{
 const page=await worker.fetch(new Request('http://localhost/'),{});
 assert.equal(page.status,200);
 const html=await page.text();
 assert.doesNotMatch(html,/how-open|How to play|Count plays in this tab|challenge-alert|Session stats/);
 assert.match(html,/<title>No Q .*word dice game online<\/title>/);
 const words=await worker.fetch(new Request('http://localhost/wordlist.txt'),{});
 assert.equal(words.status,200);
 assert.match(await words.text(),/SNOWBALL/);
});

test('crawler metadata and Home Screen icons use the configured origin and never join a game',async()=>{
 const code='a'.repeat(32);
 let queries=0;
 const read=(path,method='GET')=>worker.fetch(new Request('https://example.test'+path,{method}),{
  DB:{prepare:()=>{queries++;throw Error('Preview lookup unavailable')}}
 });
 for(const [path,image] of [['/','home'],['/?room='+code,'together'],['/?challenge='+code,'challenge'],['/?challenge=bad','home'],['/index.html','home']]){
  const page=await read(path),html=await page.text();
  assert.equal(page.headers.has('X-Robots-Tag'),path!=='/');
  assert.equal(html.includes('application/ld+json'),path==='/');
  assert(!html.includes(code));
  assert.match(html,/property="og:site_name" content="No Q"/);
  assert.match(html,/<meta name="apple-mobile-web-app-title" content="No Q">/);
  assert.match(html,/<title>No Q \| /);
  assert.equal(html.match(/property="og:image:alt" content="([^"]+)"/)[1],
   {home:'No Q',together:'No Q Together',challenge:'No Q Challenge'}[image]);
  if(path==='/'){
   const game=JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
   assert.equal(game.name,'No Q');
  }
  const caption=html.match(/property="og:title" content="([^"]+)"/)[1];
  assert.equal(caption,{home:'Play No Q',together:'Join the game',challenge:'Can you solve this roll?'}[image]);
  const url=new URL(html.match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(url.protocol,'https:');
  assert.equal(url.pathname,'/images/'+image+'.png');
  assert(!url.search.includes(code));
  const png=await read(url.pathname);
  assert.equal(png.headers.get('content-type'),'image/png');
  const bytes=Buffer.from(await png.arrayBuffer());
  assert.equal(bytes.readUInt32BE(16),1200);
  assert.equal(bytes.readUInt32BE(20),630);
  assert(bytes.length<1000000);
  assert.equal((await (await read(path,'HEAD')).arrayBuffer()).byteLength,0);
 }
 // Only the challenge GET attempts a lookup. HEAD and unnamed rooms skip it.
 assert.equal(queries,1);
 const manifest=await (await read('/manifest.webmanifest')).json();
 assert.equal(manifest.name,'No Q');
 assert.equal(manifest.short_name,'No Q');
 assert.equal(manifest.id,'/');
 assert.equal(manifest.start_url,'/');
 assert.equal(manifest.display,'standalone');
 for(const {src,sizes} of [...manifest.icons,{src:'/images/icon-180.png',sizes:'180x180'}]){
  const icon=Buffer.from(await (await read(src)).arrayBuffer());
  assert.equal(icon.readUInt32BE(16)+'x'+icon.readUInt32BE(20),sizes);
 }
 assert.match(await (await read('/robots.txt')).text(),/Disallow: \/api\//);
 assert.doesNotMatch(await (await read('/sitemap.xml')).text(),/room|challenge|api\//);
});
