import test from 'node:test';
import assert from 'node:assert/strict';
import { comboMultiplier, comboSummary, comboXpBonus, questionTypeStatistics, revisionStreakSummary, skillStatistics, streakShieldGapDays, weeklyGoalReward } from '../src/practice-progression.js';

test('combo thresholds cap at x2 and bonus XP never changes question results', () => {
  assert.deepEqual([2, 3, 5, 8, 20].map(comboMultiplier), [1, 1.25, 1.5, 2, 2]);
  const result = comboSummary([
    { status:'correct', earned:1, max:1 }, { status:'correct', earned:1, max:1 },
    { status:'incorrect', earned:0, max:1 }, { status:'correct', earned:1, max:1 }
  ], { protection:true });
  assert.deepEqual(result, { current:3, best:3, sessionBest:3, multiplier:1.25, protectedErrors:1, protectionUsed:true });
  assert.equal(comboXpBonus(20, result), 5);
  assert.equal(comboSummary([{ status:'unanswered', earned:0, max:1 }], { protection:true }).protectedErrors, 0);
});

test('skill analytics requires five automatically scored questions and distinguishes blanks and improvement', () => {
  const rows = [
    { skill:'reading', status:'incorrect', earned:0, max:1 },
    { skill:'reading', status:'incorrect', earned:0, max:1 },
    { skill:'reading', status:'correct', earned:1, max:1 },
    { skill:'reading', status:'correct', earned:1, max:1 },
    { skill:'reading', status:'unanswered', earned:0, max:1 },
    { skill:'reading', status:'manual', earned:1, max:1 }
  ];
  const attempts = [{ id:'a', kind:'quick-practice', status:'completed', finishedAt:100, results:{ rows } }];
  const stats = skillStatistics(attempts, [{ id:'m', skill:'reading', status:'urgent', errorCount:3 }]);
  const reading = stats.find(item => item.skill === 'reading');
  assert.equal(reading.answered, 4);
  assert.equal(reading.unanswered, 1);
  assert.equal(reading.enoughData, false);
  assert.equal(reading.status, 'not-enough-data');
  assert.equal(reading.recurringMistakes.length, 1);
  assert.equal(reading.averageMarks, 0.5);
});

test('revision streak skips configured rest days and records its longest run', () => {
  const attempts = [
    { id:'sun', kind:'revision', status:'completed', finishedAt:new Date(2026, 5, 7, 12).getTime() },
    { id:'mon', kind:'revision', status:'completed', finishedAt:new Date(2026, 5, 8, 12).getTime() },
    { id:'tue', kind:'revision', status:'completed', finishedAt:new Date(2026, 5, 9, 12).getTime() },
    { id:'other', kind:'exam', status:'completed', finishedAt:new Date(2026, 5, 10, 12).getTime() }
  ];
  const summary = revisionStreakSummary(attempts, { now:new Date(2026, 5, 10, 12), restDays:[3] });
  assert.equal(summary.current, 3);
  assert.equal(summary.longest, 3);
});

test('Streak Shields bridge only the documented number of missed non-rest days', () => {
  const prior = [{ kind:'revision', status:'completed', finishedAt:new Date(2026, 5, 7, 12).getTime() }];
  const wednesday = new Date(2026, 5, 10, 12).getTime();
  assert.deepEqual(streakShieldGapDays(prior,wednesday,[],1),[]);
  assert.deepEqual(streakShieldGapDays(prior,wednesday,[],2),['2026-06-08','2026-06-09']);
  assert.deepEqual(streakShieldGapDays(prior,wednesday,[],2,['2026-06-08','2026-06-09']),[]);
  assert.deepEqual(streakShieldGapDays(prior,wednesday,[1],1),['2026-06-09']);
  assert.equal(revisionStreakSummary([...prior,{kind:'revision',status:'completed',finishedAt:wednesday}],{now:wednesday,shieldDays:['2026-06-08','2026-06-09']}).current,4);
});

test('question-type analytics stays cautious until five scored examples exist', () => {
  const attempts=[{id:'one',status:'completed',results:{rows:[{skill:'reading',question:{type:'single-choice'},status:'incorrect',earned:0,max:1}]}}];
  const row=questionTypeStatistics(attempts,[])[0];
  assert.equal(row.enoughData,false);
  assert.equal(row.status,'not-enough-data');
  assert.equal(row.incorrect,1);
});

test('question-type analytics reports average marks and directional improvement with enough samples', () => {
  const rows=Array.from({length:6},(_,index)=>({skill:'reading',question:{type:'single-choice'},status:index<3?'incorrect':'correct',earned:index<3?0:2,max:2}));
  const attempts=[{id:'a',status:'completed',finishedAt:100,results:{rows}}];
  const row=questionTypeStatistics(attempts,[])[0];
  assert.equal(row.enoughData,true);
  assert.equal(row.averageMarks,0.5);
  assert.equal(row.trend,1);
  assert.equal(row.status,'low-accuracy');
});

test('weekly practice goal reward is emitted once the configured minutes are reached', () => {
  const finishedAt = new Date(2026, 5, 10, 12).getTime();
  const current = { id:'today', kind:'revision', status:'completed', finishedAt, durationSeconds:1800 };
  const prior = [{ id:'prior', status:'completed', finishedAt:finishedAt - 24 * 3600 * 1000, durationSeconds:1800 }];
  assert.equal(weeklyGoalReward(prior, current, 60).amount, 15);
  assert.equal(weeklyGoalReward(prior, { ...current, durationSeconds:600 }, 60), null);
});
