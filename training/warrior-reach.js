import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import {guard,check,save,read} from './pose-observe.js'
const name='Warrior II',base=read('warrior-control.json').verified
const results=[]
for(const spec of process.argv.slice(3)){
 const [armWeight,reach,handWeight=600,point=0,bending=.5,neckWeight=5,gaze=180,settle=0]=spec.split(",").map(Number)
 check()
 const start=performance.now(),sim=trainingBody(name,{pad:.001,deepNeck:true,fingerPaths:true})
 const e=sim.directEnvironment(),{data:d,axes}=e
 const rest=structuredClone(base.rest),body={...read('neck-deep.json').at(-1).body,handWeight,armWeight,reach,point}
 Object.assign(body,{neckWeight,gaze,axisGain:{...body.axisGain,neck_01_side_bend:bending,neck_02_side_bend:bending}})
 const control={deepNeck:true,fingerPaths:true,body}
 const joints=[]
 axes.forEach(({name,id},i)=>{
 const prefix=id.split('_')[0],deg={index:-8,middle:-17,ring:-21,little:-21,hand:name.endsWith('deviation')?23:-4}[prefix]
 if(deg!=null){rest.pose[i+7]=deg/57.3;joints.push(i+7)}
 })
 if(settle){
   const prep=trainingBody(name,{pad:.001,deepNeck:true,fingerPaths:true})
   const env=prep.directEnvironment()
   poseHold(prep,name,rest,false,90,{...control,body:{...body,neckWeight:5,gaze:180,reach:0}}).advance(settle)
   rest.pose=Array.from(env.data.qpos)
   rest.drive=env.muscles.map(m=>m.value)
   delete rest.forceError
   delete rest.momentError
   prep.dispose()
 }
 const p=poseHold(sim,name,rest,false,+process.argv[2],control)
 const a=e.byId.head*9,init=d.xmat.slice(a,a+9)
 let max=0,bend=0,aim=0,change=0,r
 do{
 r=p.advance(r?.seconds==null?0:.1).poseTest
 let trace=0
 for(let i=0;i<9;i++)trace+=init[i]*d.xmat[a+i]
 max=Math.max(max,Math.acos(Math.max(-1,Math.min(1,(trace-1)/2)))*57.3)
 bend=Math.max(bend,Math.abs(d.qpos[23])*57.3,Math.abs(d.qpos[26])*57.3)
 const angles=[]
 for(const side of ['r','l']){
 const w=e.byId['hand_'+side]*3
 for(const part of ['middle_01','middle_03']){
 const i=e.byId[part+'_'+side]*3
 const v=[0,1,2].map(k=>d.xpos[i+k]-d.xpos[w+k])
 angles.push(Math.atan2(Math.hypot(v[1],v[2]),(side==='r'?-1:1)*v[0])*57.3)
 }}
 aim=Math.max(aim,...angles)
 change=Math.max(change,...joints.map(j=>Math.abs(d.qpos[j]-rest.pose[j])*57.3))
 if([5,10,90].includes(+r.seconds.toFixed(2)))console.log(r.seconds,angles.map(Math.round),joints.map(j=>Math.round(d.qpos[j]*57.3)).join(','))
 }while(!r.reason&&r.driftAt===null&&change<45&&bend<5)
 console.log({armWeight,reach,handWeight,max,bend,aim,change,t:r.seconds,reason:r.reason})
 results.push({control,rest,max,bend,aim,change,r})
 save('warrior-reach.json',results)
 sim.dispose()
 await guard.rest(start)
}
console.log(guard.usage())
