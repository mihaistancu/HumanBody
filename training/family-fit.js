import {check,guard,save,trial} from './pose-observe.js'
import {trainingBody} from './rollout.js'
import {poseHold,markerError} from '../src/pose-hold.js'
import {prepareSupport} from '../src/pose-support.js'
import {eligible} from './hold-check.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const rows=[]
for(const spec of process.argv.slice(2)){
 const [type,hip=0,ankle=0,reach=650,tilt=.08,knee=0,load=.6,spread=4,neck=0]=spec.split(',').map(Number)
 const name=['Crescent Lunge','Half Forward Bend','Forward fold'][type]
 if(rows.some(x=>x.name===name&&eligible(name,x.r,90)))continue
 check()
 const start=performance.now()
 const control=structuredClone(lib['Warrior I'].control)
 Object.assign(control.body,{reach,load})
 if(type)control.bilateral=true
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment(),{axes,data:d}=e
 const seed=prepareSupport(sim,e,false,tilt)
 const rest={pose:[...seed.pose],drive:[...seed.drive]}
 for(const [i,a] of axes.entries()){
 const key=a.name.replace(/_[rl]_/,'_')
 const v=type?{thigh_flexion:hip,foot_dorsiflexion:ankle,shin_flexion:knee,neck_01_flexion:neck}[key]:{thigh_r_flexion:hip,foot_r_dorsiflexion:ankle,shin_l_flexion:knee,upper_arm_l_abduction:spread,upper_arm_r_abduction:spread,toes_l_extension:-68,hallux_l_extension:-65}[a.name]
 const [lo,hi]=a.range.map(x=>Math.PI*x/180)
 rest.pose[i+7]=Math.max(lo,Math.min(hi,rest.pose[i+7]+(v||0)*Math.PI/180))
 }
 e.initializeRest(rest)
 rest.pose[1]-=e.floorSamples()[0].at.y+.0004
 const p=poseHold(sim,name,rest,false,90,control)
 p.advance(.02)
 rest.drive=e.muscles.map(m=>m.value)
 sim.dispose()
 const r=trial(name,control,rest,false,true,90)
 console.log(spec,r.time,r.part,JSON.stringify(r.loads),r.observations.at(-1)?.motion[0])
 rows.push({spec,name,control,rest,r})
 save('family-fit.json',rows)
 await guard.rest(start)
}
console.log(guard.usage())
