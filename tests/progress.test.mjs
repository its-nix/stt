import {test} from 'node:test';
import assert from 'node:assert/strict';
import {estimateRemaining} from '../lib/progress.mjs';
import {stageStatus,uploadSeconds,timeRange} from '../public/processing-status.js';

test('ETA includes remaining stages, uses measured speed, never declares success',()=>{
  const now=Date.parse('2026-10-20T10:02:00Z');
  const job={state:'transcribing',updated:'2026-10-20T10:00:00Z'};
  const progress={stage:'transcribing',stage_started_at:job.updated,duration:600,done:60,total:600};
  const eta=estimateRemaining(job,progress,null,now);
  assert.equal(eta.basis,'measured');assert.ok(eta.min_seconds>700);assert.ok(eta.max_seconds>eta.min_seconds);
  for(const state of ['complete','failed','queued'])assert.equal(estimateRemaining({...job,state},progress,null,now),null);
  assert.equal(estimateRemaining(job,null,null,now),null);
  assert.equal(estimateRemaining(job,{duration:NaN},null,now),null);
});
test('old attempts and summary completion cannot produce a fake zero ETA',()=>{
  const job={state:'summarizing',updated:'2026-10-20T10:00:00Z'};
  const eta=estimateRemaining(job,{stage:'transcribing',duration:600,done:600,total:600},null,Date.parse('2026-10-20T11:00:00Z'));
  assert.equal(eta.basis,'rough');assert.ok(eta.min_seconds>0);
});
test('upload ETA measures only the resumed session and stops at transfer completion',()=>{
  assert.equal(uploadSeconds(600,1000,500,1000,3000),8);
  assert.equal(uploadSeconds(500,1000,500,1000,3000),null);
  assert.equal(uploadSeconds(1000,1000,500,1000,3000),null);
});
test('partial results and no speech are never presented as full transcript and summary success',()=>{
  const active=stageStatus({state:'summarizing',transcript_ready:true,progress:{done:1,total:1}});
  assert.ok(active.fraction<1);assert.ok(active.active);
  assert.notEqual(stageStatus({state:'complete',no_speech:true}).title,'התמלול והסיכום מוכנים');
  assert.notEqual(stageStatus({state:'complete',transcript_ready:true,summary_ready:false}).title,'התמלול והסיכום מוכנים');
  assert.equal(stageStatus({state:'complete',transcript_ready:true,summary_ready:true}).title,'התמלול והסיכום מוכנים');
  assert.match(timeRange({min_seconds:60,max_seconds:120,basis:'rough'}),/ראשונית/);
});
