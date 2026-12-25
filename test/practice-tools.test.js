import test from 'node:test';
import assert from 'node:assert/strict';
import { hintDistractor, practiceUtilitiesAllowed } from '../src/practice-tools.js';

test('practice utilities are unavailable in official exam simulation', () => {
  assert.equal(practiceUtilitiesAllowed({kind:'revision',mode:'learning',status:'in-progress'}),true);
  assert.equal(practiceUtilitiesAllowed({kind:'quick-practice',mode:'exam',status:'in-progress'}),false);
  assert.equal(practiceUtilitiesAllowed({kind:'exam',mode:'exam',status:'in-progress'}),false);
  assert.equal(practiceUtilitiesAllowed({kind:'revision',mode:'learning',status:'completed'}),false);
});

test('Hint Token eliminates one unselected distractor and never reveals an accepted answer', () => {
  const question={type:'single-choice',answer:'C',options:['A','B','C','D']};
  const hint=hintDistractor(question,undefined);
  assert.ok(['A','B','D'].includes(hint));
  assert.equal(hintDistractor(question,hint,[hint])!=='C',true);
  assert.equal(hintDistractor(question,'A',['B','D']),null);
  assert.equal(hintDistractor(question,'C',['A','D']),'B');
  assert.equal(hintDistractor({...question,options:['C']},undefined),null);
});
