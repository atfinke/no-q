import {readFile} from 'node:fs/promises';
import {handle} from '../worker/handler.mjs';
const types={html:'text/html',txt:'text/plain',mjs:'text/javascript',css:'text/css',xml:'application/xml',webmanifest:'application/manifest+json',png:'image/png'};
async function asset(req){
 const {pathname}=new URL(req.url);
 const type=types[pathname.split('.').at(-1)];
 if(!type||!/^\/(images\/)?[a-z0-9-]+\.[a-z]+$/.test(pathname))return new Response(null,{status:404});
 try{
  const data=await readFile(new URL('../.noq/public'+pathname,import.meta.url));
  return new Response(req.method==='HEAD'?null:data,{headers:{'Content-Type':type,'Cache-Control':'no-cache','X-Robots-Tag':'noindex, nofollow'}});
 }catch{return new Response(null,{status:404})}
}
export default {fetch:(req,env)=>handle(req,env,env.rooms,asset)};
