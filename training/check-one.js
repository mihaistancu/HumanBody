import {check,guard,save,read} from './pose-observe.js'
import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
const name='Warrior I'
let settled=read('one-settled.json')
for(const spec of process.argv.slice(2)){
 check()
 const start=performance.now(),[wait,reach=650,spread=0]=spec.split(',').map(Number)
 const {rest,control}=structuredClone(read('stride-pass.json')[0])
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment(),{data:d}=e
 if(wait){
 if(wait===1)Object.assign(rest,settled)
 if(wait===2){
   for(const [i,a] of e.axes.entries())if(/^(upper_arm|scapula|forearm|radius|hand)_/.test(a.id))rest.pose[i+7]=settled.pose[i+7]
 }
 for(const [i,a] of e.axes.entries())if(a.id.startsWith('upper_arm')&&a.axis==='abduction')rest.pose[i+7]+=spread*Math.PI/180
 control.body.reach=reach
 }
 const p=poseHold(sim,name,rest,false,90,control),origin=d.xpos.slice()
 let r,head=0,joint=0,limit=0,arm=0,hand=0,slip=0,min=Infinity,high=0
 do{
 const {poseTest:t,analysis:a}=p.advance(.02)
 r=t
 if(a.assistJoint||a.assistMoment)throw Error('Assistance')
 if(r.seconds%5===0)check()
 head=Math.max(head,t.orientation.head)
 joint=Math.max(joint,t.orientation.joint)
 limit=Math.max(limit,t.orientation.limit)
 arm=Math.max(arm,...t.orientation.rotation.map(Math.abs))
 high=Math.max(high,a.rows.filter(m=>m.value>.95).length)
 for(const side of ['r','l']){
 const w=e.byId['hand_'+side]*3,f=e.byId['foot_'+side]*3
 hand=Math.max(hand,Math.hypot(...[0,1,2].map(k=>d.xpos[w+k]-origin[w+k])))
 slip=Math.max(slip,Math.hypot(...[0,2].map(k=>d.xpos[f+k]-origin[f+k])))
 min=Math.min(min,a.sites.find(x=>x.name==='foot_'+side)?.normal||0)
 }
 if(!wait&&r.seconds===55){
 settled={pose:[...d.qpos],drive:e.muscles.map(m=>m.value)}
 for(const [i,a] of e.axes.entries()){
 const [lo,hi]=a.range.map(x=>Math.PI*x/180)
 settled.pose[i+7]=Math.min(hi,Math.max(lo,settled.pose[i+7]))
 }
 save('one-settled.json',settled)
 }
 }while(!r.reason&&r.driftAt==null)
 const stats={head,joint,limit,arm,hand,slip,min,high}
 console.log(spec,r.seconds,r.reason,stats)
 save('one-'+spec+'.json',{control,rest,r,stats})
 sim.dispose()
 await guard.rest(start)
 if(r.reason==='Held 90 s'&&arm<5&&head<5&&joint<6&&limit<.01&&min>5)break
}
console.log(guard.usage())
