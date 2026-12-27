import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from './node-handler.mjs';

test('crawler metadata and Home Screen icons use the configured origin and never join a game',async()=>{
 const code='a'.repeat(32);
 let queries=0;
 const read=(path,method='GET')=>worker.fetch(new Request('https://example.test'+path,{method}),{
  DB:{prepare:()=>{queries++;throw Error('Preview lookup unavailable')}}
 });
 for(const [path,image] of [['/','home'],['/?room='+code,'together'],['/?challenge='+code,'challenge'],['/?challenge=bad','home'],['/index.html','home']]){
  const page=await read(path),html=await page.text();
  assert.equal(page.status,200);
  assert.equal(page.headers.get('X-Frame-Options'),'SAMEORIGIN');
  assert.equal(page.headers.has('X-Robots-Tag'),path!=='/');
  assert.equal(html.includes('application/ld+json'),path==='/');
  assert(!html.includes(code));
  assert.match(html,/property="og:site_name" content="No Q"/);
  assert.match(html,/<meta name="apple-mobile-web-app-title" content="No Q">/);
  assert.match(html,/<title>No Q \| /);
  assert.equal(html.match(/property="og:image:alt" content="([^"]+)"/)[1],
   {home:'No Q',together:'No Q Together',challenge:'No Q Challenge'}[image]);
  if(path==='/'){
   assert.match(html,/<title>No Q .*word dice game online<\/title>/);
   const game=JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
   assert.equal(game.name,'No Q');
  }
  const caption=html.match(/property="og:title" content="([^"]+)"/)[1];
  assert.equal(caption,{home:'Play No Q',together:'Join the game',challenge:'Can you solve this roll?'}[image]);
  const url=new URL(html.match(/property="og:image" content="([^"]+)"/)[1]);
  assert.equal(url.protocol,'https:');
  assert.equal(url.pathname,'/images/'+image+'.png');
  const png=await read(url.pathname);
  assert.equal(png.headers.get('content-type'),'image/png');
  const bytes=Buffer.from(await png.arrayBuffer());
  assert.equal(bytes.readUInt32BE(16),1200);
  assert.equal(bytes.readUInt32BE(20),630);
  assert(bytes.length<1000000);
  const head=await read(path,'HEAD');
  assert.equal(head.headers.get('X-Frame-Options'),'SAMEORIGIN');
  assert.equal((await head.arrayBuffer()).byteLength,0);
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
