import test from 'node:test'
import assert from 'node:assert/strict'
import {activationOrder,activationLabel} from '../src/activation-order.js'

test('activation labels cover the scale in thirds',()=>{
  assert.deepEqual([0,.33,1/3,.66,2/3,1].map(value=>activationLabel({value})),
    ['Low','Low','Moderate','Moderate','High','High'])
})

test('equal rounded bar widths keep the previous order across the fifth spot',()=>{
  const a={value:.97},b={value:.98}
  const muscles=[a,b,...Array.from({length:4},()=>({value:1}))]
  const rank=activationOrder(muscles)
  assert.equal(rank()[4],b)
  for(const delta of [.004,-.003,.002]){
    a.value=.98+delta
    b.value=.98-delta
    assert.equal(rank()[4],b)
  }
  a.value=.99
  assert.equal(rank()[4],a)
  assert.equal(muscles[0],a)
  assert.equal(b.value,.978)
})
