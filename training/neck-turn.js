import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import library from '../src/verified-holds.json' with {type:'json'}
import {guard,save,check} from './pose-observe.js'
const name='Warrior II',{rest,control}=library[name]
const results=[]
for(const [turn,gaze,neck] of [[25,220,.6],[23,220,.6],[26,100,.8],[24,120,.5],[22,150,.5],[26,200,.25],[27,220,.6],[24,200,1],[25,240,1.4],[24,260,1.2],[23,240,.3]]){
 const neckWeight=1
 check()
 const start=performance.now()
 const sim=trainingBody(name,{pad:.001}),e=sim.directEnvironment(),{data:d}=e
 const body={...control.body,neckWeight,gaze,axisGain:{...control.body.axisGain,neck}}
 const adjusted=structuredClone(rest)
 for(const [i,a] of e.axes.entries())if(a.id.startsWith("neck")&&a.axis==="rotation")adjusted.pose[i+7]=turn*Math.PI/180
 const p=poseHold(sim,name,adjusted,false,90,{body})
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
 console.log(turn,gaze,r.seconds,r.reason||r.driftAt,max.toFixed(2),bend.toFixed(2))
 results.push({body,max,bend,r,turn,rest:adjusted})
 save('neck-turn.json',results)
 sim.dispose()
 await guard.rest(start)
 if(r.reason==='Held 90 s'&&max<4)break
}
console.log(guard.usage())
