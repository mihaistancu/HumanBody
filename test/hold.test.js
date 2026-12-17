import test from 'node:test'
import assert from 'node:assert/strict'
import {singleSupportBody} from '../training/rollout.js'
import {previewHold} from '../src/hold-preview.js'
import comparison from '../training/hold-comparison.json' with {type:'json'}

test('The one-leg preview reproduces the combined controller at varying frame rates',t=>{
  const sim=singleSupportBody(5.4)
  t.after(()=>sim.dispose())
  const trial=previewHold(sim)
  let frame
  for(let i=0;i<500&&!trial.reason;i++){
    frame=trial.advance(i%2?.035:.045)
    assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
  }
  const check=comparison.results.find(r=>r.name==='combined').results[0]
  assert.ok(Math.abs(frame.hold.seconds-check.held)<=.021)
  assert.ok(trial.reason)
})

test('Arch and hallux move separately and transmit load through the supporting foot',t=>{
  for(const arch of [false,true])for(const hallux of [false,true]){
    const sim=singleSupportBody(5.4,{arch,hallux})
    t.after(()=>sim.dispose())
    const trial=previewHold(sim)
    let bend=0,separation=0,load=0
    for(let i=0;i<750&&!trial.reason;i++){
      const frame=trial.advance(.02),a=frame.angles
      assert.equal(!!a.arch_l,arch)
      assert.equal(!!a.hallux_l,hallux)
      assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
      if(arch)bend=Math.max(bend,Math.abs(a.arch_l.extension))
      if(hallux){
        separation=Math.max(separation,Math.abs(a.hallux_l.extension-a.toes_l.extension))
        load=Math.max(load,frame.hold.toe)
        assert.ok(frame.hold.toe<=frame.hold.load+1e-8)
      }
    }
    if(arch)assert.ok(bend>.1)
    if(hallux)assert.ok(separation>.1&&load>0)
  }
})

test('A 1 mm big toe pad takes early load without changing the starting pose',t=>{
  for(const pad of [0,.001]){
    const sim=singleSupportBody(5.4,{arch:true,hallux:true,pad})
    t.after(()=>sim.dispose())
    const hold=previewHold(sim)
    let load=0
    for(let i=0;i<50;i++){
      const frame=hold.advance(.02)
      if(i>=10)load+=frame.hold.toe/40
      assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
    }
    assert.ok(pad?load>10:load===0)
  }
})
