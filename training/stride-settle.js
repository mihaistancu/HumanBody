import {check,guard,save,trial,read} from './pose-observe.js'
import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import {eligible} from './hold-check.js'
import starts from '../src/pose-starts.json' with {type:'json'}
const name='Warrior I',rows=[]
for(const spec of process.argv.slice(2)){
 check()
 const start=performance.now(),[wait,reach=900,upper=0,armWeight=1,overhead=0,load=.6]=spec.split(',').map(Number)
 const {rest,control}=structuredClone(read('stride.json')[1])
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment()
 if(wait){
 const f=poseHold(sim,name,rest,false,90,control).advance(wait)
 rest.pose=[...e.data.qpos]
 rest.drive=e.muscles.map(m=>m.value)
 console.log('settled',wait,f.poseTest.seconds,f.poseTest.driftAt,f.poseTest.worst.toFixed(3))
 }
 if(upper){
 const a=starts['Upward Salute']
 for(const [i,axis] of e.axes.entries())if(/^(upper_arm|forearm|scapula|radius)_/.test(axis.id))rest.pose[i+7]+=upper*(a.pose[i+7]-rest.pose[i+7])
 }
 for(const [i,a] of e.axes.entries()){
 const [lo,hi]=a.range.map(x=>x*Math.PI/180)
 rest.pose[i+7]=Math.max(lo,Math.min(hi,rest.pose[i+7]))
 }
 delete rest.forceError
 delete rest.momentError
 sim.dispose()
 Object.assign(control.body,{reach,armWeight,overhead,load})
 const r=trial(name,control,rest,false,true,90)
 console.log(spec,r.time,r.part,JSON.stringify(r.loads),r.observations.at(-1)?.motion[0])
 rows.push({spec,control,rest,r})
 save('stride-settle.json',rows)
 await guard.rest(start)
 if(eligible(name,r,90))break
}
console.log(guard.usage())
