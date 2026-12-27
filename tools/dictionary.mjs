import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export function dictionary(env,production){
 const path=env.QLESS_WORDLIST;
 const digest=s=>createHash('sha256').update(s).digest('hex');
 const raw=readFileSync(path||'examples/wordlist.txt','utf8');
 const entries=raw.trim().toUpperCase().split(/\s+/);
 if(!raw.trim()||entries.some(w=>!/^[A-Z]+$/.test(w)))throw Error('Empty or malformed word list');
 const words=[...new Set(entries.filter(w=>w.length>=3&&w.length<=12))].sort();
 const notice=env.QLESS_WORDLIST_NOTICE?readFileSync(env.QLESS_WORDLIST_NOTICE,'utf8'):'';
 if(production){
  if(!path||words.length<50000||!notice.trim())throw Error('Full dictionary and redistribution notice required');
  if(env.QLESS_WORDLIST_APPROVED!=='browser-and-server'||env.QLESS_WORDLIST_SHA256!==digest(raw)||
     env.QLESS_NOTICE_SHA256!==digest(notice)||Number(env.QLESS_WORD_COUNT)!==words.length)
   throw Error('Dictionary approval, digest, rights notice or playable count mismatch');
 }
 const text=(notice?notice.split(/\r?\n/).map(line=>'# '+line+'\n').join(''):'')+words.join('\n')+'\n';
 if(Buffer.byteLength(text)>8*1024*1024)throw Error('Dictionary exceeds release budget');
 return {text,version:digest(text),words};
}
