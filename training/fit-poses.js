import {trainingBody} from './rollout.js'
import {solve} from './static-fit.js'
import {markerError,poseControl} from '../src/pose-hold.js'
import {limits} from './limits.js'
import {writeFileSync,readFileSync,existsSync} from 'node:fs'
const guard=limits(450,'test-results/stop-poses',false)
const path='test-results/pose-fits.json'
const results=existsSync(path)?JSON.parse(readFileSync(path)):{}
for(const name of process.argv.slice(2)){
 const stop=guard.check()
 if(stop)throw Error(stop)
 const start=performance.now(),sim=trainingBody(name,{pad:.001})
 try{
  const e=sim.directEnvironment(),err=markerError(e)
  const p=poseControl(sim,e,null,name)
  for(let i=0;i<Number(process.env.SETTLE||120);i++)p.step()
  const rest=solve(e)
  e.reset()
  const ctrl=poseControl(sim,e,rest,name)
  let seconds=0,rms=0,max=0
  for(let i=0;i<=750;i++){
    const v=err()
    rms=Math.max(rms,v.rms);max=Math.max(max,v.max)
    if(!(rms<.05&&max<.1&&sim.supported))break
    seconds=i/50
    for(let j=0;j<6;j++)ctrl.step()
  }
  console.log(name,seconds,rms,max,ctrl.speed)
  results[name]={seconds,rms,max,rest}
 }catch(error){console.log(name,error.message.slice(0,100))}
 finally{sim.dispose()}
 writeFileSync(path,JSON.stringify(results))
 await guard.rest(start)
}
console.log(guard.usage())
