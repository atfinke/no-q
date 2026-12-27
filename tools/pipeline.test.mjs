import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {dictionary} from './dictionary.mjs';

test('the release workflow requires checks, serializes trusted main pushes and stops at failures',()=>{
 const source=readFileSync('.github/workflows/no-q.yml','utf8');
 const [checks,release]=source.split('\n  deploy:\n');
 assert.ok(checks.includes('pull_request:')&&checks.includes('run: npm test\n')&&!checks.includes('secrets.'));
 for(const required of ['needs: check',"github.repository == 'atfinke/no-q'","github.event_name == 'push'",
  "github.ref == 'refs/heads/main'","vars.NOQ_DEPLOY == 'enabled'",'environment: production','cancel-in-progress: false']){
  assert.ok(release.includes(required),required);
 }
 assert.ok(!source.includes('continue-on-error')&&!source.includes('upload-artifact'));
 assert.match(checks,/migrations apply 00000000-0000-4000-8000-000000000000 --dir drizzle --local\n/);
 const steps=source.split('\n').map(line=>line.trim().replace(/^- run: /,'')).filter(line=>
  /^(npm test$|npm run build:production|node tools\/verify-build|node_modules\/.bin\/cf )/.test(line)&&!line.endsWith(' --local'));
 assert.deepEqual(steps,[
  'npm test','npm run build:production','node tools/verify-build.mjs',
  'node_modules/.bin/cf deploy --prebuilt --dry-run',
  'node_modules/.bin/cf d1 migrations apply "$QLESS_DATABASE_ID" --dir drizzle',
  'node_modules/.bin/cf deploy --prebuilt'
 ]);
 // Execute exactly the checked commands under fail-fast shell semantics.
 // PATH contains only test doubles and the fixture has no credentials.
 const cwd=mkdtempSync(tmpdir()+'/noq-release-');
 mkdirSync(cwd+'/node_modules/.bin',{recursive:true});
 for(const name of ['npm','node','node_modules/.bin/cf']){
  writeFileSync(cwd+'/'+name,'#!/bin/sh\necho "$*" >> "$LOG"\n[ "$*" != "$FAIL" ]\n',{mode:0o700});
 }
 for(const [i,fail] of ['test','run build:production','tools/verify-build.mjs','deploy --prebuilt --dry-run','d1 migrations apply fake --dir drizzle','none'].entries()){
  const LOG=cwd+'/log'+i;
  const result=spawnSync('/bin/bash',['-e','-c',steps.join('\n')],{cwd,env:{PATH:cwd,LOG,FAIL:fail,QLESS_DATABASE_ID:'fake'}});
  assert.equal(result.status===0,fail==='none');
  const invocations=readFileSync(LOG,'utf8').trim().split('\n');
  assert.equal(invocations.length,i+1);
  assert.equal(invocations.includes('deploy --prebuilt'),fail==='none');
 }
});
test('production rejects missing, sample, malformed, empty and unapproved lists',()=>{
 const dir=mkdtempSync(tmpdir()+'/noq-dict-');
 const env={QLESS_WORDLIST:dir+'/list',QLESS_WORDLIST_NOTICE:dir+'/notice'};
 writeFileSync(env.QLESS_WORDLIST_NOTICE,'fixture notice');
 assert.throws(()=>dictionary({},true));
 for(const text of ['', 'CAT\nD0G', 'SAMPLE',Array.from({length:50000},(_,n)=>'ABC'+n.toString(26).split('').map(c=>String.fromCharCode(65+parseInt(c,26))).join('')).join('\n')]){
  writeFileSync(env.QLESS_WORDLIST,text);
  assert.throws(()=>dictionary(env,true));
 }
});
