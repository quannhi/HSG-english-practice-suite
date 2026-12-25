import test from 'node:test';
import assert from 'node:assert/strict';
import { groupQuickPracticeTasks, selectQuickPracticeTasks } from '../src/quick-practice.js';

const asset = { path:'reading.png', blob:{size:10} };
function exam(id, questions, skill='reading', extras={}) {
  return { id, title:`Paper ${id}`, packageAssets:[asset], sections:[{id:`${id}-section`,skill,tasks:[{id:`${id}-task`,title:'Part',content:[{type:'paragraph',text:'Source passage.'}],questions,...extras}]}] };
}

test('Quick Practice only selects answerable imported questions and keeps whole task context', () => {
  const exams=[
    exam('a',[{id:'a1',type:'single-choice',acceptedAnswers:['A'],marking:{method:'exact'}},{id:'a2',type:'single-choice',acceptedAnswers:['B'],marking:{method:'exact'}}]),
    exam('b',[{id:'b1',type:'custom',marking:{method:'manual'}}],'writing'),
    exam('c',[{id:'c1',type:'single-choice',marking:{method:'unavailable'}}]),
    exam('d',[{id:'d1',type:'single-choice',acceptedAnswers:['A'],marking:{method:'exact'}}],'listening',{audio:['missing.mp3']})
  ];
  const groups=groupQuickPracticeTasks(exams);
  assert.equal(groups.length,1);
  assert.equal(groups[0].rows.length,2);
  assert.equal(groups[0].rows[0].task.content[0].text,'Source passage.');
});

test('selection spreads across enabled skills, avoids the previous session and preserves each task bundle', () => {
  const groups=[
    {key:'r1',skill:'reading',rows:[{key:'r1a'},{key:'r1b'}]},
    {key:'r2',skill:'reading',rows:[{key:'r2a'}]},
    {key:'g1',skill:'grammar',rows:[{key:'g1a'},{key:'g1b'}]},
    {key:'l1',skill:'listening',rows:[{key:'l1a'}]}
  ];
  const result=selectQuickPracticeTasks(groups,{skills:['reading','grammar','listening'],questionLimit:3,previousKeys:['r1a','r1b'],attemptedKeys:['g1a'],adaptive:true,random:()=>0});
  assert.ok(result.groups.some(group=>group.skill==='grammar'));
  assert.ok(result.groups.some(group=>group.skill==='reading'&&group.key==='r2'));
  assert.ok(result.questionCount>=3);
  assert.ok(!result.rows.some(row=>row.key==='r1a'));
  assert.equal(result.rows.filter(row=>row.key.startsWith('g1')).length,2);
});

test('selection uses the prior session only when no unused task remains', () => {
  const groups=[{key:'only',skill:'reading',rows:[{key:'q1'}]}];
  const result=selectQuickPracticeTasks(groups,{skills:['reading'],questionLimit:1,previousKeys:['q1'],random:()=>0});
  assert.deepEqual(result.rows.map(row=>row.key),['q1']);
});
