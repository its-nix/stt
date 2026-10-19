import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTranscriptTurns } from '../public/transcript-turns.js';

const segment=(id,speaker,start,end,text,extra={})=>({id,speaker,start,end,text,...extra});
test('adjacent same-speaker segments become one turn, preserving source text and timing',()=>{
  const input=[segment('s1','דובר 1',0,2,'שלום'),segment('s2','דובר 1',3,10,'ממשיכים לדבר')];
  const before=structuredClone(input),turns=groupTranscriptTurns(input);
  assert.equal(turns.length,1);
  assert.equal(turns[0].start,0);assert.equal(turns[0].end,10);
  assert.deepEqual(turns[0].segments,input);
  assert.deepEqual(input,before);
});
test('speaker changes split turns and returning speakers are not joined across others',()=>{
  const input=[segment('s1','דובר 1',0,5,'א'),segment('s2','דובר 2',5,12,'ב'),segment('s3','דובר 1',12,17,'ג')];
  assert.deepEqual(groupTranscriptTurns(input).map(t=>t.segments.map(s=>s.id)),[['s1'],['s2'],['s3']]);
});
test('unknown identity and overlapping speech do not silently join a known speaker',()=>{
  const input=[segment('s1','דובר 1',0,5,'א'),segment('s2',null,5,6,'ב'),segment('s3',null,6,7,'ג'),segment('s4','דובר 1',7,8,'ד',{overlap:true}),segment('s5','דובר 1',8,9,'ה')];
  assert.equal(groupTranscriptTurns(input).length,5);
  assert.deepEqual(groupTranscriptTurns(input).flatMap(t=>t.segments),input);
  assert.deepEqual(groupTranscriptTurns([]),[]);
});
