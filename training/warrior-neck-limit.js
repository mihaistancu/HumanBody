import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {guard,check,save} from './pose-observe.js'
const name='Warrior II',{rest,control}=lib[name],out=[]
for(const spec of process.argv.slice(2)){
 check()
 const start=performance.now(),[angle,upper=angle]=spec.split(',').map(Number)
 const s=trainingBody(name,{pad:.001,...control}),e=s.directEnvironment(),{data:d}=e
 const seed=structuredClone(rest),js=e.axes.flatMap((a,i)=>/^neck_.*rotation/.test(a.name)?[i+6]:[])
 if(angle)js.forEach((j,i)=>seed.pose[j+1]=(i?upper:angle)*Math.PI/180)
 const p=poseHold(s,name,seed,false,90,control)
 let r,peak=0,turn=0,tilt=0
 const samples=[]
 do{
 const f=p.advance(!r?0:.1)
 r=f.poseTest
 const stops=js.map(j=>d.qfrc_constraint[j])
 peak=Math.max(peak,...stops.map(Math.abs))
 turn=Math.max(turn,r.orientation.head)
 tilt=Math.max(tilt,r.orientation.bend)
 if([0,.5,2,10,20,90].includes(r.seconds)||r.driftAt!=null){
 const muscle=e.muscles.filter(m=>/^(sternocleidomastoid|splenius|levator_scapulae|trapezius_upper|longus_capitis|scalenes)_/.test(m.ids[0])&&m.value>.001).map(m=>[m.ids[0],+(m.value*100).toFixed(2)])
 samples.push({time:r.seconds,angles:js.map(j=>d.qpos[j+1]*180/Math.PI),stops,muscle})
 }
 if(r.seconds%5===0)check()
 }while(!r.reason&&r.driftAt==null)
 console.log(spec,r.seconds,r.reason,peak.toFixed(4),turn.toFixed(2),tilt.toFixed(2),JSON.stringify(samples.at(-1)))
 out.push({spec,peak,turn,tilt,samples,r})
 save('warrior-neck-limits.json',out)
 s.dispose()
 await guard.rest(start)
}
console.log(guard.usage())
