import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import {limits} from './limits.js'
const name='Upward Salute'
const guard=limits(300,'test-results/stop-arms',process.platform==='darwin')
for(const opt of JSON.parse(process.argv[2]??'[null,{},{"reach":300}]')){
 const stop=guard.check()
 if(stop)throw Error(stop)
 const start=performance.now()
 const sim=trainingBody(name,{pad:.001})
 try{
  const trial=poseHold(sim,name,starts[name],false,60,opt)
  let r
  do{r=trial.advance(.2).poseTest}while(!r.reason&&!r.driftAt)
  console.log(opt,r.driftAt,r.seconds,r.reason,r.worst,r.farthest)
 }finally{sim.dispose()}
 await guard.rest(start)
}
console.log(guard.usage())
