import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMistakeEvent, incorrectAnswerFields, isReviewDue, makeMistakeEvent, mistakeIdFor } from '../src/mistake-bank.js';

const day=24*60*60*1000;
function sourceRow(id='q1') {
  return { examId:'exam-a', examTitle:'Northern Province 2026', section:{id:'reading',title:'Reading',skill:'reading'}, task:{id:'part-a',title:'Part A',content:'A shared source passage.'}, question:{id,number:12,type:'matching',prompt:'Match each statement.',acceptedAnswers:[['A','B']],marking:{method:'partial'},explanation:'Use paragraph B.'}, key:`exam-a::${id}` };
}
function attemptResult({attemptId='attempt-1',kind='exam',response=['A','C'],earned=1,max=2,status='partial',at=1000,row=sourceRow()}={}) {
  const attempt={id:attemptId,kind,finishedAt:at,answers:{[row.key]:response}};
  const result={key:row.key,earned,max,status,question:row.question};
  return makeMistakeEvent({attempt,result,row,exam:{id:'exam-a',title:'Northern Province 2026',year:2026},at});
}

test('incorrect objective and partial-credit answers create one stable canonical mistake event with source context', () => {
  const event=attemptResult();
  assert.equal(event.mistakeId,mistakeIdFor('exam-a','q1'));
  assert.equal(event.eventType,'error');
  assert.equal(event.source.questionNumber,12);
  assert.equal(event.context.task.content,'A shared source passage.');
  assert.deepEqual(event.fieldErrors,[{index:2,submitted:'C',accepted:'B',reason:'incorrect'}]);
  const created=applyMistakeEvent(null,event);
  assert.equal(created.mistake.status,'urgent');
  assert.equal(created.mistake.errorCount,1);
  assert.deepEqual(created.event.stateAfter,'urgent');
});

test('special answer diagnostics preserve incorrect positional fields and multiple-select omissions', () => {
  const positional=incorrectAnswerFields({type:'matching',acceptedAnswers:[['A','B']],marking:{method:'partial'}},['A','C']);
  assert.deepEqual(positional.map(field=>field.index),[2]);
  const selected=incorrectAnswerFields({type:'multiple-select',acceptedAnswers:[['A','C']],marking:{method:'partial'}},['A','B']);
  assert.deepEqual(selected.map(field=>field.reason),['missing','incorrect']);
});

test('urgent, reinforcement, incorrect-return, and spaced mastery transitions preserve history', () => {
  const first=applyMistakeEvent(null,attemptResult({attemptId:'exam-run',at:1000})).mistake;
  const firstCorrect={id:'rev-1',mistakeId:first.id,examId:'exam-a',questionId:'q1',attemptId:'rev-1',revisionSessionId:'session-1',eventType:'revision-correct',earned:2,max:2,createdAt:2000,fieldErrors:[],source:first.source,context:first.context,submittedAnswer:['A','B']};
  const reinforced=applyMistakeEvent(first,firstCorrect);
  assert.equal(reinforced.mistake.status,'reinforcement');
  assert.equal(reinforced.mistake.successfulRevisionCount,1);
  assert.equal(isReviewDue(reinforced.mistake,2000),false);

  const wrongAgain={...firstCorrect,id:'rev-2',attemptId:'rev-2',revisionSessionId:'session-2',eventType:'revision-error',earned:0,createdAt:day+3000,submittedAnswer:['C','C']};
  const urgentAgain=applyMistakeEvent(reinforced.mistake,wrongAgain).mistake;
  assert.equal(urgentAgain.status,'urgent');
  assert.equal(urgentAgain.errorCount,2);
  assert.equal(urgentAgain.successfulRevisionCount,1);

  const secondCorrect={...firstCorrect,id:'rev-3',attemptId:'rev-3',revisionSessionId:'session-2',createdAt:day*2};
  const reinforcementAgain=applyMistakeEvent(urgentAgain,secondCorrect).mistake;
  const thirdCorrect={...firstCorrect,id:'rev-4',attemptId:'rev-4',revisionSessionId:'session-1',createdAt:day*3};
  const mastered=applyMistakeEvent(reinforcementAgain,thirdCorrect).mistake;
  assert.equal(mastered.status,'mastered');
  assert.equal(mastered.successfulRevisionCount,3);
  assert.equal(mastered.masteryCount,1);
  const reopened=applyMistakeEvent(mastered,{...wrongAgain,id:'later-error',createdAt:day*4}).mistake;
  assert.equal(reopened.status,'urgent');
  assert.equal(reopened.masteryCount,1);
  assert.ok(reopened.masteredAt);
});

test('same-session repetitions do not reach mastery and manual or unavailable results are excluded', () => {
  const initial=applyMistakeEvent(null,attemptResult()).mistake;
  const correct={id:'rev-a',mistakeId:initial.id,attemptId:'rev-a',revisionSessionId:'same-session',eventType:'revision-correct',earned:2,max:2,createdAt:day,source:initial.source,context:initial.context,fieldErrors:[]};
  const second=applyMistakeEvent(initial,correct).mistake;
  const third=applyMistakeEvent(second,{...correct,id:'rev-b',attemptId:'rev-b',createdAt:day*3}).mistake;
  const fourth=applyMistakeEvent(third,{...correct,id:'rev-c',attemptId:'rev-c',createdAt:day*5}).mistake;
  assert.equal(fourth.status,'reinforcement');
  assert.equal(makeMistakeEvent({attempt:{id:'manual',kind:'exam',answers:{}},result:{earned:null,max:10,status:'manual'},row:sourceRow()}),null);
  assert.equal(makeMistakeEvent({attempt:{id:'unavailable',kind:'exam',answers:{}},result:{earned:null,max:1,status:'unavailable'},row:sourceRow()}),null);
});
