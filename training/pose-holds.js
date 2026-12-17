import {trainingBody} from './rollout.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import {poses} from '../src/pose.js'
import {poseHold} from '../src/pose-hold.js'
import {limits} from './limits.js'
import {writeFileSync,mkdirSync,renameSync,readFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
const guard=limits(1800,'test-results/stop-poses',process.platform==='darwin')
const screen=process.argv[2]==='--screen'
const file=screen?'test-results/pose-holds':'test-results/holds-60'
const checkpoint=file+'.partial.json'
const results=process.argv.length===(screen?3:2)&&existsSync(checkpoint)?JSON.parse(readFileSync(checkpoint)):{}
mkdirSync('test-results',{recursive:true})
const names=process.argv.slice(screen?3:2)
for(const name of names.length?names:Object.keys(poses)){
 if(results[name])continue
 const stop=guard.check()
 if(stop)throw Error(stop+JSON.stringify(guard.usage()))
 const start=performance.now()
 const sim=trainingBody(name,{pad:.001})
 try{
  const trial=poseHold(sim,name,starts[name],false,screen?15:60)
  let frame
  for(let i=0;i<601&&!trial.reason;i++){
    frame=trial.advance(.1)
    assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
  }
  const result=results[name]=(frame??trial.advance(0)).poseTest
  assert.ok(result.reason&&Number.isFinite(result.peak+result.worst))
  if(names.length||result.seconds>=1)console.log(name,result.seconds,result.reason,result.peak,result.worst)
 }finally{sim.dispose()}
 if(!names.length){
   writeFileSync(checkpoint+'.tmp',JSON.stringify(results))
   renameSync(checkpoint+'.tmp',checkpoint)
 }
 if(Object.keys(results).length%10===0)console.log(Object.keys(results).length,guard.usage())
 await guard.rest(start)
}
console.log(guard.usage(),Object.keys(results).length)
if(names.length)writeFileSync('test-results/pose-subset.json',JSON.stringify(results,null,2))
else renameSync(checkpoint,file+'.json')
