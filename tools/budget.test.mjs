import {test} from 'node:test';
import assert from 'node:assert/strict';
import {budget} from './budget.mjs';
test('aggregate daily budgets distinguish inbound frames, billed requests and time thresholds',()=>{
 const day={workers:42500,objectCalls:30000,frames:100000,activeSeconds:48000,d1Reads:500,d1Writes:50100,objectReads:100,objectWrites:0};
 const report=budget({a:day,b:day});
 assert.equal(report.workers.status,'warning');
 assert.equal(report.doRequests.used,70000);assert.equal(report.doRequests.status,'ok');
 assert.equal(report.durationGBs.status,'warning');assert.equal(report.d1Writes.status,'exhausted');
 assert.equal(report.objectWrites.status,'ok');
 for(const [workers,status] of [[79999,'ok'],[80000,'warning'],[99999,'warning'],[100000,'exhausted']]){
  assert.equal(budget({a:{...day,workers}}).workers.status,status);
 }
 assert.throws(()=>budget({a:{}}));
});
