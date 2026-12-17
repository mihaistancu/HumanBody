import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {check,guard} from './pose-observe.js'
const name='Warrior I',{rest,control}=lib[name]
check()
const start=performance.now(),s=trainingBody(name,{pad:.001,...control}),e=s.directEnvironment(),{data:d}=e
const p=poseHold(s,name,rest,true,90,control)
let q,xyz
for(let i=1;i<=1100;i++){
 const {poseTest:r,analysis:a}=p.advance(.1)
 if(i%100===0)check()
 if(i===800){q=d.qpos.slice();xyz=d.xpos.slice()}
 if(i>=800&&(i%50===0||i>=960&&i%5===0||r.failure)){
 const moves=e.axes.map((a,k)=>[a.name,Math.round((d.qpos[k+7]-q[k+7])*573)/10]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
 const feet=a.sites.filter(x=>x.normal>5).map(x=>x.name+' '+Math.round(x.normal))
 console.log(r.seconds,r.driftAt,r.failure,r.farthest,Math.round(s.center.y*1000),feet.join(','),moves.slice(0,3).join(' '))
 }
 if(r.failure)break
}
s.dispose()
await guard.rest(start)
console.log(guard.usage())
