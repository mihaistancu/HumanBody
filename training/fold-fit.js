import {check,guard,save,trial} from './pose-observe.js'
import {trainingBody} from './rollout.js'
import {solve} from './static-fit.js'
import {poseHold} from '../src/pose-hold.js'
import {eligible} from './hold-check.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const rows=[]
for(const spec of process.argv.slice(2))for(const name of ['Forward fold','Half Forward Bend']){
 if(rows.some(x=>x.name===name&&eligible(name,x.r,90)))continue
 check()
 const start=performance.now(),[fit,reach=300,load=.5,armPenalty=60,tilt=0]=spec.split(',').map(Number)
 const control=structuredClone(lib['Warrior II'].control)
 Object.assign(control.body,{point:0,reach,load,filter:.06,cost:40})
 const original=trainingBody(name,{pad:.001}),old=original.directEnvironment()
 poseHold(original,name,null,false,90,lib['Big Toe'].control)
 const seed={pose:[...old.data.qpos],drive:old.muscles.map(m=>m.value)}
 original.dispose()
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment()
 while(seed.drive.length<e.muscles.length)seed.drive.push(0)
 e.initializeRest(seed)
 const rest=fit?solve(e,{search:true,precision:true,armPenalty}):seed
 sim.dispose()
 const r=trial(name,control,rest,false,true,90)
 console.log(name,spec,r.time,r.part,Math.round(rest.momentError||0),r.observations.at(-1)?.motion[0],r.loads)
 rows.push({spec,name,control,rest,r})
 save('fold-fit.json',rows)
 await guard.rest(start)
}
console.log(guard.usage())
