import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import library from '../src/verified-holds.json' with {type:'json'}
import {guard,save,check} from './pose-observe.js'
const name='Warrior II',{rest,control}=library[name]
const results=[]
for(const [neckWeight,gaze,neck] of [[1,0,1],[5,60,1],[1,120,.5],[1,210,.5],[5,180,.5],[10,230,1]]){
 check()
 const start=performance.now()
 const sim=trainingBody(name,{pad:.001,deepNeck:true}),e=sim.directEnvironment(),{data:d}=e
 const body={...control.body,neckWeight,gaze,axisGain:{...control.body.axisGain,neck}}
 const p=poseHold(sim,name,rest,false,90,{body})
 const a=e.byId.head*9,init=d.xmat.slice(a,a+9)
 let bend=0,max=0,r,angle=0
 do{
  r=p.advance(.1).poseTest
  let trace=0
  for(let i=0;i<9;i++)trace+=init[i]*d.xmat[a+i]
  angle=Math.acos(Math.max(-1,Math.min(1,(trace-1)/2)))*180/Math.PI
  bend=Math.max(bend,Math.abs(d.qpos[23])*57.3,Math.abs(d.qpos[26])*57.3)
  max=Math.max(max,angle)
 }while(!r.reason&&r.driftAt===null&&max<6&&bend<12)
 console.log(neckWeight,gaze,r.seconds,r.reason||r.driftAt,max.toFixed(2),bend.toFixed(2))
 results.push({body,max,bend,r})
 save('neck-deep.json',results)
 sim.dispose()
 await guard.rest(start)
 if(r.reason==='Held 90 s'&&max<4)break
}
console.log(guard.usage())
