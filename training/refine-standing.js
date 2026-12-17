import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import {guard,save,read,check} from './pose-observe.js'
import {warriorAlignment} from '../src/warrior-alignment.js'
const name=process.argv[2]||'Reverse Warrior',id=name.replaceAll(' ','-')
const source=read('tune-'+id+'.json').best
const results=[]
for(const spec of process.argv.slice(3)){
 check()
 const start=performance.now(),[flex,turn,lower=0,weight=5,gaze=180,gain=.5]=spec.split(',').map(Number)
 const {rest,control}=structuredClone(source)
 Object.assign(control.body,{neckWeight:weight,gaze})
 control.body.axisGain.neck=gain
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment(),{axes,data:d}=e
 const neck=[]
 for(const [i,a] of axes.entries())if(a.id.startsWith('neck')){
 const shift={neck_01_rotation:turn,neck_02_rotation:-turn,neck_01_flexion:lower,neck_02_flexion:flex}
 rest.pose[i+7]+=(shift[a.name]||0)*Math.PI/180
 neck.push(i+7)
 }
 const p=poseHold(sim,name,rest,false,90,control),measure=warriorAlignment(e)
 let r,head=0,bend=0,joint=0,stop=0,curl=0
 do{
 r=p.advance(.1).poseTest
 const a=measure()
 head=Math.max(head,a.head)
 bend=Math.max(bend,a.bend)
 curl=Math.max(curl,a.curl)
 joint=Math.max(joint,...neck.map(j=>Math.abs(d.qpos[j]-rest.pose[j])*57.296))
 stop=Math.max(stop,...neck.map(j=>Math.abs(d.qfrc_constraint[j-1])))
 }while(!r.reason&&r.driftAt===null&&joint<29&&head<18)
 console.log(spec,neck.map(j=>Math.round(d.qpos[j]*57)).join(','),r.seconds,...[head,bend,joint,stop,curl].map(x=>x.toFixed(2)))
 results.push({spec,rest,control,r,head,bend,joint,stop,curl})
 save('refine-'+id+'.json',results)
 sim.dispose()
 await guard.rest(start)
 if(r.reason==='Held 90 s'&&head<5&&joint<6&&stop<.01)break
}
console.log(guard.usage())
