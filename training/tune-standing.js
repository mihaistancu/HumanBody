import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {guard,trial,save,read,check} from './pose-observe.js'
import {eligible} from './hold-check.js'
import {poseHold} from '../src/pose-hold.js'
import {warriorAlignment} from '../src/warrior-alignment.js'
import {poses} from '../src/pose.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const name=process.argv[2]||'Reverse Warrior'
if(!poses[name])throw Error('Unknown pose')
// Keep a successful balance replay distinct from a stable head and neck.
async function confirm(row){
 check()
 const start=performance.now()
 const {control,rest}=row
 const sim=trainingBody(name,{pad:.001,...control})
 try{
   const e=sim.directEnvironment(),{data:d}=e
   const neck=e.axes.flatMap((a,i)=>a.id.startsWith('neck_')?[i+7]:[])
   const session=poseHold(sim,name,rest,false,90,control),measure=warriorAlignment(e)
   let head=0,joint=0,limit=0,first=null
   for(let i=1;i<=4500;i++){
     if(i%250===0)check()
     const frame=session.advance(.02)
     head=Math.max(head,measure().head)
     joint=Math.max(joint,...neck.map(j=>Math.abs(d.qpos[j]-rest.pose[j])*180/Math.PI))
     limit=Math.max(limit,measure().limit)
     if(first===null&&!(head<5&&joint<6&&limit<.01))first=frame.poseTest.seconds
     if(frame.poseTest.reason)break
   }
   return {head,joint,limit,first,passed:first===null&&session.reason==='Held 90 s'}
 }finally{
   sim.dispose()
   await guard.rest(start)
 }
}
const file='tune-'+name.replaceAll(' ','-')+'.json'
const log=read(file)
log.name=name
if(log.verified&&!log.verified.alignment){
 log.balanceReplay=log.verified
 delete log.verified
}
log.rows??=[]
log.queue??=[{align:.1,share:.55,armPenalty:60,neckShift:0,reach:0,load:.6}]
const key=x=>JSON.stringify(x)
while(log.queue.length&&!log.balanceReplay&&log.rows.length<40){
 check()
 const start=performance.now(),params=log.queue.shift()
 const {reach,load,...options}=params
 const control=structuredClone(lib['Warrior II'].control)
 Object.assign(control.body,{point:0,reach,load})
 let fit=log.rows.find(x=>Object.keys(options).every(k=>x.params[k]===options[k]))
 if(!fit){
 const sim=trainingBody(name,{pad:.001,...control})
 fit=warriorStart(sim,{...options,fit:true})
 sim.dispose()
 }
 const {rest,max,rms,floor}=fit
 const r=trial(name,control,rest,false,true,90)
 const last=r.observations.at(-1),motion=last?.motion||[]
 const row={params,control,rest,r,max,rms,floor}
 const candidates=[]
 const vary=(id,values)=>values.forEach(v=>candidates.push({...params,[id]:v}))
 if(r.part?.startsWith('hand')&&!reach)vary('reach',[350,900])
 if(motion.some(([id,x])=>id==='neck_02_flexion'&&x< -2)){
   vary('neckShift',[8,4,10])
 }
 if(rms>.044||r.part?.startsWith('hand')){
   vary('armPenalty',[90,75,120,35])
   vary('reach',[350,900,1400])
 }
 if(rest.forceError>5||rest.momentError>20||r.part?.startsWith('foot')){
   vary('align',[.08,.12,.14])
   vary('share',[.5,.45,.6])
 }
 vary('load',[1,.3,0])
 log.rows.push(row)
 const seen=new Set([...log.queue,...log.rows.map(x=>x.params)].map(key))
 const fresh=candidates.filter(x=>!seen.has(key(x))&&seen.add(key(x)))
 if(!log.best||r.time>log.best.r.time){
   log.best=row
   log.queue.unshift(...fresh)
 }else log.queue.push(...fresh)
 console.log(log.rows.length,Object.values(params).join(','),r.time,r.part,rest.momentError.toFixed(2),motion.slice(0,2))
 save(file,log)
 await guard.rest(start)
 if(eligible(name,r,90)&&floor>-.003){
   check()
   const replayStart=performance.now(),replay=trial(name,control,rest,true,true,90)
   if(eligible(name,replay,90))log.balanceReplay={...row,r:replay}
   save(file,log)
   await guard.rest(replayStart)
 }
}
if(log.balanceReplay){
 const alignment=log.alignment??await confirm(log.balanceReplay)
 log.alignment=alignment
 if(alignment.passed)log.verified={...log.balanceReplay,alignment}
 save(file,log)
 console.log('Alignment',alignment)
}
console.log(guard.usage())
