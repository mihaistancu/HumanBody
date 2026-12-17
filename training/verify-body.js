import {trainingBody} from './rollout.js'
import {poseHold,bodyPoses} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import {limits} from './limits.js'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const guard=limits(300,'test-results/stop-body',process.platform==='darwin')
const report={}
for(const name of bodyPoses){
 const stop=guard.check()
 if(stop)throw Error(stop)
 const start=performance.now(),sim=trainingBody(name,{pad:.001})
 try{
  const trial=poseHold(sim,name,starts[name],false,60)
  let frame
  const hits=new Map()
  let samples=0
  while(!trial.reason){
    frame=trial.advance(.06)
    const {analysis:a}=frame
    assert.equal(a.assistMoment+a.assistJoint,0)
    for(const m of a.rows){
      assert.ok(m.value>=0&&m.value<=1)
      if(m.value>.95)hits.set(m.ids[0],(hits.get(m.ids[0])||0)+1)
    }
    samples++
  }
  assert.equal(trial.reason,'Held 60 s')
  const {analysis:a,poseTest:r}=frame
  const loads=a.sites.filter(x=>x.normal>1).map(x=>[x.name,Math.round(x.normal)])
  const sustained=[...hits].filter(([,n])=>n>samples/2).map(([id])=>id)
  assert.ok(Math.abs(a.total-a.weight)<.02*a.weight)
  for(const side of ['l','r'])assert.ok(a.sites.some(x=>x.name==='palm_'+side&&x.normal>5))
  console.log(name,loads,sustained)
  report[name]={...r,loads,sustained}
  writeFileSync('test-results/verified-body.json',JSON.stringify(report))
 }finally{sim.dispose()}
 await guard.rest(start)
}
console.log(guard.usage())
