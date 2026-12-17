import test from 'node:test'
import assert from 'node:assert/strict'
import {fitImitation,inferMovement} from '../src/imitation.js'

test('Imitation conditions on continuous goals, respects phase, and excludes external motors',()=>{
  const demos=[0,2].map(x=>({input:[x],rows:Array.from({length:20},(_,i)=>[x,i]),motors:[[999]]}))
  const model=fitImitation(demos,2)
  assert.ok(!JSON.stringify(model).includes('[999]'))
  const f=inferMovement(model,[1])
  assert.ok(Math.abs(f(8)[0]-1)<1e-6)
  assert.ok(f(15)[1]>f(3)[1])
  assert.ok(inferMovement(model,[0])(9)[0]<.001)
})
