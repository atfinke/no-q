import {readFileSync,statSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {allowed,version} from '../dist/server/lexicon.mjs';
import {dictionary} from './dictionary.mjs';
const dir='.cloudflare/output/v1/workers/default/';
const read=path=>readFileSync(dir+path,'utf8');
const config=JSON.parse(read('worker.config.json'));
if(config.exports.Room.storage!=='sqlite'||config.env.DB.id!==(process.env.QLESS_DATABASE_ID||'00000000-0000-4000-8000-000000000000')
 ||!config.env.ASSETS||!config.env.CREATE_LIMIT||config.workersDev||config.previewUrls)throw Error('Unexpected bindings');
const text=read('assets/wordlist.txt');
const expected=dictionary(process.env,process.argv.includes('--production'));
const {words,notice}=expected;
const bundle=read('bundle/index.js');
if(text!==expected.text||version!==expected.version||(notice&&read('assets/wordlist-notice.txt')!==notice))
 throw Error('Published dictionary or notice mismatch');
const browser=new Set(text.split('\n').filter(w=>/^[A-Z]{3,12}$/.test(w)));
if(!read('assets/word-worker.mjs').includes(version)
 ||!bundle.includes(JSON.stringify(text))||words.length!==browser.size
 ||words.some(w=>!browser.has(w)||!allowed(w)))throw Error('Dictionary parity failed');
const bytes=statSync(dir+'bundle/index.js').size;
const gzipBytes=gzipSync(bundle).length;
if(bytes>=10*1024*1024||gzipBytes>=3*1024*1024)throw Error('Bundle over project budget');
console.log({playable:words.length,bundleBytes:bytes,gzipBytes,browserBytes:Buffer.byteLength(text)});
