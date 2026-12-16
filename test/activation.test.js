import {test} from 'node:test'
import assert from 'node:assert/strict'
import {activationDisplay} from '../src/activation.js'

const rows=value=>[{ids:['left','right'],value}]
test('Heat and opacity fall gradually even if a muscle vanishes from the estimates',()=>{
  const {muscles,update}=activationDisplay()
  assert.equal(update(rows(1),.05,0),false)
  const m=muscles.get('left')
  assert.equal(m.level,1)
  assert.equal(m.strength,1)
  let changing=true
  for(let i=0;i<80;i++){
    const {level,strength}=m
    changing=update([],.05,5000+i*16)
    assert.ok(m.level<=level&&m.level>level-.12)
    assert.ok(m.strength<=strength&&m.strength>strength-.12)
  }
  assert.equal(changing,false)
  assert.equal(m.level,0)
  assert.equal(m.strength,0)
})
test('Threshold crossings fade in both directions and retarget from the displayed value',()=>{
  const {muscles,update}=activationDisplay()
  update(rows(.05),.05,0)
  const m=muscles.get('left')
  update(rows(.049),.05,16)
  assert.ok(m.strength>.99&&m.strength<1)
  update(rows(0),.05,48)
  const {level,strength}=m
  update([...rows(.01),...rows(.08)],.05,64)
  assert.ok(m.level>level&&m.level<.08)
  assert.ok(m.strength>strength&&m.strength<1)
  assert.equal(update(rows(.3),.05,80,true),false)
  assert.equal(m.level,.3)
  assert.equal(m.strength,1)
})
test('Fades track elapsed time across different display rates',()=>{
  function sample(hz){
    const {muscles,update}=activationDisplay()
    update(rows(.8),.05,0)
    for(let i=0;i<=hz/5;i++)update(rows(0),.05,1000*i/hz)
    return muscles.get('right')
  }
  for(const key of ['level','strength'])assert.ok(Math.abs(sample(30)[key]-sample(120)[key])<1e-6)
})
