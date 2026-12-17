import test from 'node:test'
import assert from 'node:assert/strict'
import {trainingBody} from '../training/rollout.js'
import {poseHold} from '../src/pose-hold.js'
import {prepareSupport} from '../src/pose-support.js'

for(const name of ['Plank','Downward-Facing Dog','Tabletop','Cat','Cow']){
  const knees=['Tabletop','Cat','Cow'].includes(name)
  test(name+' starts with distributed support and no large floor overlap',t=>{
    const sim=trainingBody(name,{pad:.001})
    t.after(()=>sim.dispose())
    const e=sim.directEnvironment()
    const {sites}=prepareSupport(sim,e,knees)
    assert.ok(e.floorSamples()[0].at.y>=-.0001)
    assert.ok(Math.abs(sites.reduce((v,s)=>v+s.weight,0)-1)<1e-5)
    const torque=e.supportTorque(sites)
    for(const side of ['l','r']){
      const j=e.axes.findIndex(a=>a.name==='upper_arm_'+side+'_flexion')
      assert.ok(Math.abs(torque[j+6]-e.data.qfrc_bias[j+6])>.01)
    }
    e.reset()
    const trial=poseHold(sim,name)
    const {analysis}=trial.advance(.1)
    for(const side of ['l','r']){
      for(const key of ['palm',knees?'shin':'foot']){
        assert.ok(analysis.sites.some(c=>c.name===key+'_'+side&&c.normal>5),key+' '+side)
      }
    }
    assert.equal(analysis.assistMoment+analysis.assistJoint,0)
    if(!knees){
      const f=trial.advance(.42)
      assert.ok(f.poseTest.driftAt>0)
      assert.equal(trial.reason,'')
      assert.equal(f.poseTest.margin,0)
    }
  })
}
