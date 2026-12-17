import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {check,guard,save} from './pose-observe.js'
const name='Warrior I',rows=[]
for(const spec of process.argv.slice(2)){
 check()
 const start=performance.now(),{rest,control}=structuredClone(lib[name])
 const [hip=1,dampingGain=0,filter=.1,leg=1,gain=0]=spec.split(',').map(Number)
 if(gain)control.body.footShare={right:.352,gain}
 Object.assign(control.body,{dampingGain,filter})
 Object.assign(control.body.axisGain,{thigh_r_rotation:hip,foot:leg})
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment()
 const j=e.axes.findIndex(a=>a.name==='thigh_r_rotation')+7
 const p=poseHold(sim,name,rest,true,90,control)
 const bins=[]
 let prev=sim.center.clone(),path=0,load=0,head=0,r
 for(let i=1;i<=5500;i++){
 const f=p.advance(.02),c=sim.center
 r=f.poseTest
 path+=Math.hypot(c.x-prev.x,c.z-prev.z)*1000
 prev=c.clone()
 load+=f.analysis.sites.find(s=>s.name==='foot_r')?.normal||0
 head=Math.max(head,r.orientation.head)
 if(i%250===0){
 check()
 bins.push([r.seconds,+((e.data.qpos[j]-rest.pose[j])*57.296).toFixed(3),+(path/5).toFixed(3),+(load/250).toFixed(2)])
 path=load=0
 }
 if(r.failure||r.driftAt!=null&&r.seconds<85)break
 }
 console.log(spec,r.seconds,r.driftAt,r.failure,head.toFixed(2),JSON.stringify(bins.slice(-4)))
 rows.push({spec,control,bins,head,time:r.seconds,drift:r.driftAt,failure:r.failure})
 save('one-combined.json',rows)
 sim.dispose()
 await guard.rest(start)
}
console.log(guard.usage())
