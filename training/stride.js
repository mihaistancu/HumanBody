import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {check,guard,save,trial} from './pose-observe.js'
import {eligible} from './hold-check.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const name='Warrior I',rows=[]
for(const spec of process.argv.slice(2)){
 check()
 const start=performance.now(),[share,tilt=.01,align=.13,armPenalty=90,reach=900,load=.6,heel=.003,depth=.0006]=spec.split(',').map(Number)
 const control=structuredClone(lib['Warrior II'].control)
 Object.assign(control.body,{point:0,reach,load})
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment()
 const {rest,max,rms,floor}=warriorStart(sim,{align,share,tilt,armPenalty,stride:true,fit:true,heel,depth})
 const points=e.floorSamples()
 const heights=['foot_r','arch_r','foot_l','arch_l'].map(id=>Math.round(points.find(p=>p.id===id).at.y*1000))
 sim.dispose()
 const r=trial(name,control,rest,false,true,90)
 console.log(spec,Math.round(rest.forceError),Math.round(rest.momentError),max.toFixed(3),rms.toFixed(3),heights.join(','),r.time,r.part,JSON.stringify(r.loads))
 rows.push({spec,control,rest,r,max,rms,floor})
 save('stride.json',rows)
 await guard.rest(start)
 if(eligible(name,r,90)&&floor>-.003)break
}
console.log(guard.usage())
