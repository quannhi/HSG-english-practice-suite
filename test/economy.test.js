import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDailyCoinCap, defaultWallet, rewardForAttempt, SHOP_CATALOGUE } from '../src/economy.js';

test('coin rewards have a separate wallet and daily earnings cap', () => {
  assert.equal(defaultWallet().balance,0);
  assert.equal(applyDailyCoinCap(12,0,35),12);
  assert.equal(applyDailyCoinCap(12,30,35),5);
  assert.equal(applyDailyCoinCap(12,35,35),0);
});

test('meaningful Quick Practice and revision corrections receive bounded, distinct reward IDs', () => {
  assert.deepEqual(rewardForAttempt({id:'misses',kind:'quick-practice',status:'completed',results:{rows:[{status:'incorrect'},{status:'incorrect'}]}}),[]);
  const quick=rewardForAttempt({id:'q1',kind:'quick-practice',status:'completed',results:{rows:[{status:'correct'},{status:'correct'}]}});
  assert.deepEqual(quick.map(item=>[item.id,item.amount]),[['quick:q1',12]]);
  assert.deepEqual(rewardForAttempt({id:'q2',kind:'quick-practice',status:'completed',rewardSuppressed:true,results:{rows:[{status:'correct'},{status:'correct'}]}}),[]);
  const revision=rewardForAttempt({id:'r1',kind:'revision'},[
    {id:'e1',eventType:'revision-correct',stateBefore:'urgent'},
    {id:'e2',eventType:'revision-correct',stateBefore:'reinforcement',wasDue:true},
    {id:'e3',eventType:'revision-error'}
  ]);
  assert.deepEqual(revision.map(item=>item.amount),[2,1]);
});

test('catalogue includes an owned-free theme and optional utilities with no real-money items', () => {
  assert.ok(SHOP_CATALOGUE.some(item=>item.category==='theme'&&item.price===0));
  assert.ok(SHOP_CATALOGUE.some(item=>item.id==='utility-time-extension'));
  assert.ok(SHOP_CATALOGUE.every(item=>Number.isInteger(item.price)&&item.price>=0));
});
