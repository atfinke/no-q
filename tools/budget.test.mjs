import {test} from 'node:test';
import assert from 'node:assert/strict';
import {budget} from './budget.mjs';
test('aggregate daily budgets distinguish inbound frames, billed requests and time thresholds',()=>{
 const day={workers:42500,objectCalls:30000,frames:100000,activeSeconds:48000,d1Reads:500,d1Writes:50100,objectReads:100,objectWrites:0};
 const report=budget({a:day,b:day});
 assert.equal(report.workers.status,'critical');
 assert.equal(report.doRequests.used,70000);assert.equal(report.doRequests.status,'warning');
 assert.equal(report.durationGBs.status,'critical');assert.equal(report.d1Writes.status,'exhausted');
 assert.equal(report.objectWrites.status,'ok');
 assert.throws(()=>budget({a:{}}));
});
