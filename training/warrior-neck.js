import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import verified from '../src/verified-holds.json' with {type:'json'}
const name='Warrior II',{rest,control}=verified[name]
const sim=trainingBody(name,{pad:.001}),e=sim.directEnvironment(),{data:d,axes}=e
const a=e.byId.head*9
const fmt=x=>Math.round(x*100)/100
const p=poseHold(sim,name,rest,false,90,control)
const neck=axes.flatMap((v,i)=>v.id.startsWith('neck')?[i+6]:[])
for(const t of [0,1,4,5,10,15,55]){
 const f=p.advance(t)
 console.log(f.poseTest.seconds,neck.map(j=>fmt(d.qpos[j+1]*57.3)),fmt(Math.asin(d.xmat[a+5])*57.3),f.analysis.rows.filter(m=>/scalene|sternocleid|splenius/.test(m.ids[0])).map(m=>fmt(m.value)))
}
sim.dispose()
