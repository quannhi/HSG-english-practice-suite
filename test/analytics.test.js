import test from 'node:test';
import assert from 'node:assert/strict';
import { attemptBreakdown, attemptSectionScore, bestAttemptScore, comparisonRows, sortByPerformance } from '../src/analytics.js';

function makeAttempt(id, percent, finishedAt, firstScore) {
  const questionRows = [
    { examId:'exam-a', section:{ id:'reading', title:'Reading' }, task:{ id:'part-1', title:'Part 1' }, question:{ id:'q1' }, key:'exam-a::q1' },
    { examId:'exam-a', section:{ id:'reading', title:'Reading' }, task:{ id:'part-1', title:'Part 1' }, question:{ id:'q2' }, key:'exam-a::q2' },
    { examId:'exam-a', section:{ id:'grammar', title:'Lexico-grammar' }, task:{ id:'part-2', title:'Part 2' }, question:{ id:'q3' }, key:'exam-a::q3' }
  ];
  return {
    id, examId:'exam-a', kind:'exam', status:'completed', percent, finishedAt, questionRows,
    results:{ rows:[
      { key:'exam-a::q1', examId:'exam-a', earned:firstScore, max:1, status:firstScore?'correct':'incorrect' },
      { key:'exam-a::q2', examId:'exam-a', earned:null, max:1, status:'unavailable' },
      { key:'exam-a::q3', examId:'exam-a', earned:0, max:2, status:'incorrect' }
    ] }
  };
}

test('attempt breakdown groups legacy rows by section and part while keeping unscored work out of the denominator', () => {
  const attempt=makeAttempt('attempt-1',33,100,1);
  const breakdown=attemptBreakdown(attempt);
  assert.equal(breakdown.length,2);
  assert.deepEqual({title:breakdown[0].title,earned:breakdown[0].earned,max:breakdown[0].max,percent:breakdown[0].percent,unscored:breakdown[0].unscored},
    {title:'Reading',earned:1,max:1,percent:100,unscored:1});
  assert.equal(breakdown[0].tasks[0].title,'Part 1');
  assert.equal(attemptSectionScore(attempt,'exam-a::grammar').percent,0);
});

test('best section score ranking handles missing results and can order ascending or descending', () => {
  const attempts=[makeAttempt('attempt-1',33,100,1),makeAttempt('attempt-2',67,200,0)];
  const exams=[{id:'exam-a',title:'A paper'},{id:'exam-b',title:'B paper'}];
  assert.equal(bestAttemptScore(attempts,'exam-a','exam-a::reading'),100);
  assert.equal(bestAttemptScore(attempts,'exam-b'),null);
  assert.deepEqual(sortByPerformance(exams,attempts,'exam-a::grammar','desc').map(exam=>exam.id),['exam-a','exam-b']);
  assert.deepEqual(sortByPerformance(exams,attempts,'exam-a::grammar','asc').map(exam=>exam.id),['exam-a','exam-b']);
});

test('attempt comparison keeps newest completed attempts for one examination', () => {
  const attempts=[makeAttempt('old',33,100,1),makeAttempt('middle',50,200,0),makeAttempt('new',67,300,1)];
  const rows=comparisonRows(attempts,'exam-a',2);
  assert.deepEqual(rows.map(row=>row.attempt.id),['new','middle']);
  assert.equal(rows[0].sections.find(section=>section.sectionId==='reading').tasks[0].title,'Part 1');
});
