import {trainingBody} from './rollout.js'
import {poseControl} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import stand from '../src/stance.json' with {type:'json'}
import {limits} from './limits.js'
// Compare the command to the controller's linear torque estimate at
// the same instant, relative to resting drive, before activation lag.
function authority(axis,drive){
 const m=d.actuator_moment,col=d.moment_colind,adr=d.moment_rowadr,count=d.moment_rownnz
 let min=0,planned=0
 const paths=[]
 for(let i=0;i<e.muscles.length;i++)for(let j=adr[i];j<adr[i]+count[i];j++){
   if(col[j]!==axis+6)continue
   const coefficient=m[j]*e.muscles[i].capacity
   min+=coefficient*((coefficient<0?1:0)-drive[i])
   planned+=coefficient*(e.actions[i]-drive[i])
   if(Math.abs(coefficient)>.5)paths.push([ids[i],coefficient,e.actions[i],drive[i]])
 }
 return {min,planned,paths}
}
const guard=limits(300,'test-results/stop-diagnosis',process.platform==='darwin')
const baseline=structuredClone(stand.units)
const name='Reverse Tabletop'
const sim=trainingBody(name,{pad:.001}),e=sim.directEnvironment(),{data:d,axes,byId}=e
const original=starts[name]
const flip=id=>id.replace(/_([lr])(?=_|$)/,(_,s)=>s==='l'?'_r':'_l')
const ids=e.muscles.map(m=>m.ids[0])
const mirrorDrive=u=>u.map((_,i)=>u[ids.indexOf(flip(ids[i]))])
function mirrorPose(q){
 const p=q.slice()
 for(const i of [0,5,6])p[i]*=-1
 axes.forEach(({name,id,axis},i)=>{
   const j=axes.findIndex(a=>a.name===flip(name))
   const sign=/^(neck|spine)/.test(id)&&axis!=='flexion'?-1:1
   p[i+7]=sign*q[j+7]
 })
 return p
}
// Repeat recruitment on a frozen sample. No diagnostic commands are
// sent to the body. Compare coupled allocation with a single-axis solve.
function allocation(goal,axis,base,onlyRotation,penalty,passes){
 const residual=goal.slice(),delta=new Float64Array(base.length)
 const j=axis+6
 const rows=e.muscles.map(({capacity},i)=>{
   const a=[]
   for(let k=d.moment_rowadr[i];k<d.moment_rowadr[i]+d.moment_rownnz[i];k++){
     const col=d.moment_colind[k]
     if(!onlyRotation||col===j)a.push([col,d.actuator_moment[k]*capacity])
   }
   return a
 })
 for(let pass=0;pass<passes;pass++)for(let i=0;i<rows.length;i++){
   let dot=-penalty*delta[i],square=penalty
   for(const [col,a] of rows[i]){dot+=a*residual[col];square+=a*a}
   if(!square)continue
   const change=Math.max(-base[i]-delta[i],Math.min(1-base[i]-delta[i],dot/square))
   delta[i]+=change
   for(const [col,a] of rows[i])residual[col]-=a*change
 }
 return goal[j]-residual[j]
}
function run(label,rest,rotation=1,wrist=1,seconds=25){
 e.reset()
 axes.forEach(({id,axis},i)=>{
   const gain=id.startsWith('upper_arm')&&axis==='rotation'?rotation:id.startsWith('hand_')?wrist:1
   if(id.startsWith('upper_arm')||id.startsWith('hand_'))stand.units[i][1]=baseline[i][1]*gain
 })
 const p=poseControl(sim,e,rest,name)
 const initial=sim.center
 let outcome='held',duration=0,unloaded,peak=0
 const trace=[]
 const angle=id=>axes.findIndex(a=>a.id===id&&a.axis==='rotation')
 const right=angle('upper_arm_r'),left=angle('upper_arm_l')
 let sample,compare=false
 e.inspectRequest=goal=>{
   if(!compare)return
   const estimate=(single,penalty,passes)=>allocation(goal,right,rest.drive,single,penalty,passes)
   sample={request:goal[right+6],normal:estimate(false,80,12),long:estimate(false,80,500),
     noCost:estimate(false,0,500),isolated:estimate(true,80,12),isolatedFree:estimate(true,0,500)}
   console.log(sample)
 }
 const change=j=>(d.qpos[j+7]-rest.pose[j+7])*180/Math.PI
 for(let i=0;i<seconds*50;i++){
   compare=label==='baseline'&&i===749
   const request=stand.units[right][1]*change(right)*Math.PI/180
   p.step()
   const correction=authority(right,rest.drive)
   for(let j=1;j<6;j++)p.step()
   duration=(i+1)/50
   const c=sim.center
   const contacts=e.contacts()
   const l=side=>Math.round(contacts.find(s=>s.name==='palm_'+side)?.normal||0)
   if(!unloaded&&duration>.2&&Math.min(l('l'),l('r'))<5)unloaded={side:l('l')>l('r')?'right':'left',duration}
   peak=Math.max(peak,Math.abs(c.x-initial.x))
   if(i%50===49||i===894){
     const active=e.muscles.filter(m=>m.value>.95).map(m=>m.ids[0])
     trace.push({duration,x:c.x,y:c.y,L:l('l'),R:l('r'),left:change(left),right:change(right),
       request,correction,
       torque:d.qfrc_actuator[right+6],active})
   }
   if(initial.y-c.y>Math.max(.08,.2*initial.y)){outcome='drop';break}
 }
 console.log(label,outcome,duration,unloaded,Math.round(peak*1000),trace[14]?.right.toFixed(1),trace[14]?.left.toFixed(1))
 return {label,outcome,duration,unloaded,peak,trace,sample}
}
import {writeFileSync} from 'node:fs'
const reflected={pose:mirrorPose(original.pose),drive:mirrorDrive(original.drive)}
const symmetric={pose:original.pose.map((v,i)=>(v+reflected.pose[i])/2),drive:original.drive.map((v,i)=>(v+reflected.drive[i])/2)}
symmetric.pose[3]=Math.sqrt(1-symmetric.pose[4]**2)
const results=[]
try{
 for(const args of [['baseline',original],['reflected',reflected],['symmetric',symmetric],['weaker',original,.5],['double',original,2],['quadruple',original,4],['wrist',original,1,4]]){
   const stop=guard.check()
   if(stop)throw Error(stop)
   const start=performance.now()
   results.push(run(...args))
   writeFileSync('test-results/reverse-diagnosis.json',JSON.stringify(results))
   await guard.rest(start)
 }
 console.log(guard.usage())
}finally{sim.dispose()}
