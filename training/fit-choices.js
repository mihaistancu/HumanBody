import {laboratory,base} from './response.js'
import {writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'

// Select the lowest cost successful response for each disturbance. The
// runtime receives only past velocities and the fitted motor weights.
const lab=laboratory(),units=[]
async function simulate(push,action,seconds){
  const t=performance.now()
  const a=lab.trial(push,action,seconds)
  await rest(Math.ceil(performance.now()-t))
  return a
}
try{
  for(const [x,z] of [[0,-54],[0,-50],[0,-58],[5,-54],[-5,-54],[10,-54],[-10,-54]]){
    const push=[x,z]
    if((await simulate(push,null,6)).pass)continue
    let best,score=Infinity
    for(const foot of ['r','l']){
      for(const [delay,width] of x?[[8,0],[8,10],[10,10],[10,20]]:[[6,0],[8,0],[9,0],[10,0]]){
        const weights=base.slice()
        weights[1]+=width
        weights[17]+=.6*width
        const a=await simulate(push,{delay,foot,weights},5)
        if(!a.pass||a.slip>.11)continue
        const {dx,dz}=a.landing
        const error=Math.abs(dx*z-dz*x)/Math.hypot(x,z)
        const loss=40*error+2*a.slip+a.effort*.05+3*a.lean+delay*.01
        if(loss<score){
          score=loss
          best={sensor:a.sensor,foot,weights,radius:.009}
        }
      }
    }
    if(!best)throw Error('No successful step at '+push)
    console.log(push,best.foot,score)
    units.push(best)
  }
  mkdirSync('test-results',{recursive:true})
  writeFileSync('test-results/fitted.json',JSON.stringify({units}))
}finally{lab.dispose()}
