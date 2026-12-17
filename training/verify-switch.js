import {switchTrial} from '../src/switch.js'
import {singleSupportBody} from './rollout.js'
import assert from 'node:assert/strict'
const sim=singleSupportBody(5.5,{pad:.001})
try{
  const trial=switchTrial(sim)
  let frame,last
  for(let i=0;i<500&&!trial.reason;i++){
    frame=trial.advance(i%2?.052:.028)
    assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
    if(last!==frame.transfer.phase)console.log(frame.transfer)
    last=frame.transfer.phase
  }
  console.log(frame.transfer)
  assert.equal(trial.reason,'Switch held')
}finally{sim.dispose()}
