import {trainingBody} from './rollout.js'
import {poseHold,armSettings} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import {limits} from './limits.js'
import {readFileSync,writeFileSync} from 'node:fs'
const previous=JSON.parse(readFileSync('test-results/holds-60.json'))
const guard=limits(1500,'test-results/stop-body',process.platform==='darwin')
const variants=JSON.parse(process.argv[2]??'[{}]')
const names=process.argv.slice(3)
const file='test-results/body-'+(names.length?'pilot':'screen')+'.json'
const results=[]
for(const name of names.length?names:Object.keys(previous)){
 const old=previous[name]
 if(!names.length&&old.reason==='Held 60 s')continue
 for(const body of variants){
 const stop=guard.check()
 if(stop)throw Error(stop+JSON.stringify(guard.usage()))
 const start=performance.now()
 const sim=trainingBody(name,{pad:.001})
 try{
  const trial=poseHold(sim,name,starts[name],false,60,body===null?armSettings(name):{body})
  let r,total=0,saturated=0,samples=0
  do{
    const frame=trial.advance(.1)
    r=frame.poseTest
    if(frame.analysis.assistMoment||frame.analysis.assistJoint)throw Error('Assistance')
    for(const m of frame.analysis.rows){
      if(!(m.value>=0&&m.value<=1))throw Error('Invalid activation')
      total+=m.value*m.value
      if(m.value>.95)saturated++
    }
    samples++
  }while(!r.reason&&r.driftAt==null)
  const before=old.driftAt??old.seconds,after=r.driftAt??r.seconds
  results.push({name,body,before,after,r,effort:total/samples,saturated:saturated/samples})
  if(names.length||after>before+.1)console.log(name,body,before,after,r.reason||r.farthest,+(total/samples).toFixed(2),+(saturated/samples).toFixed(1))
 }finally{sim.dispose()}
 writeFileSync(file,JSON.stringify(results))
 await guard.rest(start)
 }
}
console.log(guard.usage())
