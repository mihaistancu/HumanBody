import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import {poses} from '../src/pose.js'
import {limits} from './limits.js'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=file=>JSON.parse(readFileSync(file))
const dir='test-results/posture/'
const guard=limits(600,dir+'STOP',process.platform==='darwin')
const baseline=read(dir+'baseline.json'),records=read(dir+'refined.json')
const starts={},results={...baseline}
assert.deepEqual(Object.keys(records),Object.keys(poses))
for(const [name,{candidate,result}] of Object.entries(records)){
  if(!candidate)continue
  const stop=guard.check()
  if(stop)throw Error(stop+JSON.stringify(guard.usage()))
  const start=performance.now(),sim=trainingBody(name,{pad:.001})
  try{
    const trial=poseHold(sim,name,candidate)
    let frame=trial.advance(0)
    assert.equal(frame.poseTest.driftAt,null)
    for(let i=0;i<500&&!trial.reason;i++){
      frame=trial.advance(i%2?.052:.028)
      assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
    }
    const r=frame.poseTest,b=baseline[name]
    if(r.reason!==result.reason||r.seconds!==result.seconds||r.driftAt!==result.driftAt){
      console.log('Replay mismatch',name,r.reason,r.seconds,r.driftAt)
      continue
    }
    assert.ok(r.seconds>=b.seconds&&(r.driftAt??r.seconds)>=(b.driftAt??b.seconds))
    if(b.reason==='Held 15 s')assert.equal(r.reason,b.reason)
    results[name]=r
    starts[name]={...candidate,previous:{seconds:b.seconds,reason:b.reason,driftAt:b.driftAt}}
    console.log(name,r.reason,r.seconds,r.driftAt)
  }finally{sim.dispose()}
  await guard.rest(start)
}
console.log('Verified',Object.keys(starts).length,guard.usage())
writeFileSync('test-results/pose-holds.json',JSON.stringify(results,null,2))
writeFileSync('src/pose-starts.json',JSON.stringify(starts)+'\n')
