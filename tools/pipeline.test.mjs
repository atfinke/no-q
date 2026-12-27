import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {dictionary,parseESDB} from './dictionary.mjs';

test('the release workflow requires checks, serializes trusted main pushes and stops at failures',()=>{
 const source=readFileSync('.github/workflows/no-q.yml','utf8');
 const [checks,release]=source.split('\n  deploy:\n');
 assert.ok(checks.includes('pull_request:')&&checks.includes('run: npm test\n')&&!checks.includes('secrets.'));
 for(const required of ['needs: check',"github.repository == 'atfinke/no-q'","github.event_name == 'push'",
  "github.ref == 'refs/heads/main'","vars.NOQ_DEPLOY == 'enabled'",'environment: production','cancel-in-progress: false']){
  assert.ok(release.includes(required),required);
 }
 assert.match(JSON.parse(readFileSync('package.json')).scripts['build:production'],/--production && cf build && node tools\/verify-build.mjs --production$/);
 assert.ok(checks.includes('node tools/full-list.cjs')&&!source.includes('QLESS_WORDLIST_URL'));
 assert.ok(!source.includes('continue-on-error')&&!source.includes('upload-artifact'));
 assert.match(checks,/migrations apply 00000000-0000-4000-8000-000000000000 --dir drizzle --local\n/);
 const steps=source.split('\n').map(line=>line.trim().replace(/^- run: /,'')).filter(line=>
  /^(npm test$|npm run build:production|node tools\/verify-build|node_modules\/.bin\/cf )/.test(line)&&!line.endsWith(' --local'));
 assert.deepEqual(steps,[
  'npm test','npm run build:production',
  'node_modules/.bin/cf deploy --prebuilt --dry-run',
  `node_modules/.bin/cf d1 get "$QLESS_DATABASE_ID" | jq -e '(.result // .).name == "no-q"'`,
  'node_modules/.bin/cf d1 migrations apply "$QLESS_DATABASE_ID" --dir drizzle',
  'node_modules/.bin/cf deploy --prebuilt --tag "${GITHUB_SHA:0:10}" "${flags[@]}"'
 ]);
 // Execute exactly the checked commands under fail-fast shell semantics.
 // PATH contains only test doubles and the fixture has no credentials.
 const cwd=mkdtempSync(tmpdir()+'/noq-release-');
 mkdirSync(cwd+'/node_modules/.bin',{recursive:true});
 for(const name of ['npm','node','node_modules/.bin/cf']){
  writeFileSync(cwd+'/'+name,'#!/bin/sh\necho "$*" >> "$LOG"\n[ "$*" != "$FAIL" ]\n',{mode:0o700});
 }
 // A failed target check must prevent both the schema change and deployment.
 writeFileSync(cwd+'/jq','#!/bin/sh\n[ "$FAIL" != "wrong database" ]\n',{mode:0o700});
 for(const [i,fail] of ['test','run build:production','deploy --prebuilt --dry-run','wrong database','d1 migrations apply fake --dir drizzle','none'].entries()){
  const LOG=cwd+'/log'+i;
  const result=spawnSync('/bin/bash',['-euo','pipefail','-c','flags=()\n'+steps.join('\n')],{cwd,env:{PATH:cwd,LOG,GITHUB_SHA:'abcde12345ffffffff',FAIL:fail,QLESS_DATABASE_ID:'fake'}});
  assert.equal(result.status===0,fail==='none');
  const invocations=readFileSync(LOG,'utf8').trim().split('\n');
  assert.equal(invocations.length,i+1);
  assert.equal(invocations.includes('deploy --prebuilt --tag abcde12345'),fail==='none');
 }
});
test('development and production pin the same full dictionary including the notices',()=>{
 const {text,notice,words,version}=dictionary({},true);
 assert.equal(version,dictionary({},false).version);
 assert.equal(words.length,114643);
 assert.ok(words.includes('CRUFT')&&words.includes('SELFIE'));
 assert.match(notice,/Copyright 2000-2026 by Kevin Atkinson/);
 assert.match(notice,/Corpus of Contemporary American English \(COCA\)/);
 assert.throws(()=>parseESDB(text,''),/notice mismatch/);
 assert.throws(()=>parseESDB(text,notice.replace('COCA','')),/notice mismatch/);
 assert.throws(()=>parseESDB(text.replace('SELFIE','SELFII'),notice),/digest mismatch/);
 assert.throws(()=>parseESDB(text.slice(text.indexOf('AAH')),notice),/notice mismatch/);
});
test('local test lists cannot override the production dictionary or notices',()=>{
 const env={QLESS_WORDLIST:'examples/wordlist.txt'};
 assert.equal(dictionary(env,false).words.length,32);
 assert.throws(()=>dictionary(env,true),/bundled ESDB/);
 assert.throws(()=>dictionary({QLESS_WORDLIST_NOTICE:'examples/wordlist.txt'},true),/bundled ESDB/);
});
