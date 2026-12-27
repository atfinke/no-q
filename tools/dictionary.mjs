import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

// Pin the complete public file, including the ESDB and COCA notices.
const pin='b917b966e8d286aa8a9f7fcace106f5a2b46d7094bb8e8a38bb3f45e64a1e056';
const digest=text=>createHash('sha256').update(text).digest('hex');
const header=notice=>notice.trimEnd().split(/\r?\n/).map(line=>line?'# '+line:'#').join('\n')+'\n\n';

export function parseESDB(text,notice){
 const prefix=header(notice);
 if(!notice.trim()||!text.startsWith(prefix))throw Error('ESDB redistribution notice mismatch');
 if(digest(text)!==pin)throw Error('ESDB dictionary digest mismatch');
 const words=text.slice(prefix.length).trimEnd().split('\n');
 if(words.length!==114643||words.some((w,i)=>!/^[A-Z]{3,12}$/.test(w)||(i>0&&w<=words[i-1])))
  throw Error('Expected the sorted US ESDB size 70 list');
 return {text,notice,words,version:pin};
}

export function dictionary(env,production){
 const path=env.QLESS_WORDLIST;
 if(production&&(path||env.QLESS_WORDLIST_NOTICE))throw Error('Production requires the bundled ESDB dictionary');
 if(!path)return parseESDB(readFileSync('dictionary/esdb-us-70.txt','utf8'),readFileSync('docs/ESDB-NOTICE.txt','utf8'));

 // Preserve local fixture overrides without permitting them in a release.
 const entries=readFileSync(path,'utf8').trim().toUpperCase().split(/\s+/);
 if(entries.some(w=>!/^[A-Z]+$/.test(w)))throw Error('Empty or malformed word list');
 const words=[...new Set(entries.filter(w=>w.length>=3&&w.length<=12))].sort();
 if(!words.length)throw Error('No playable words');
 const notice=env.QLESS_WORDLIST_NOTICE?readFileSync(env.QLESS_WORDLIST_NOTICE,'utf8'):'';
 const text=(notice?header(notice):'')+words.join('\n')+'\n';
 if(Buffer.byteLength(text)>8*1024*1024)throw Error('Dictionary exceeds release budget');
 return {text,notice,version:digest(text),words};
}
