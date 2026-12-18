import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {existsSync,readFileSync,renameSync,writeFileSync,mkdirSync} from 'node:fs'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const {names,read,save,guard:initialGuard,renewBudget,trial,dir}=await import('./pose-observe.js')
const obs=await import('./pose-observe.js')
const {poseSettings}=await import('../src/pose-hold.js')
const {fitStart}=await import('./fit-start.js')
const {settledFit}=await import('./settled-fit.js')
const {issueFit,refitLimit,foldedHip}=await import('./issue-fit.js')
const {symmetric,eligible}=await import('./hold-check.js')
const baseline=read('baseline.json')
const file='src/verified-holds.json',duration=90
const library=JSON.parse(readFileSync(file))
// Issue runs keep candidates separate until pose-specific review.
const review=process.argv.includes('--issues')
function qualifies(name,r,control){
 if(!eligible(name,r,duration))return false
 if(!review)return true
 return r.limitTorque<1&&r.maxDigit<10&&r.maxWrist<10&&r.maxTilt<5&&r.maxSway<.01&&
   (name!=='T-pose'||control?.fingerPaths===true)
}
const folder=review?'issues/':'adaptive/'
const tickets=new Map()
if(review){
 for(const {title,number} of JSON.parse(readFileSync('test-results/body-open.json'))){
   const name=/^Stabilize (.+) for a 90-second hold$/.exec(title)?.[1]
   if(!name)continue
   if(!names.includes(name)||tickets.has(name))throw Error('Unknown or duplicate pose '+name)
   tickets.set(name,number)
 }
 for(const name of names)if(!library[name]&&!tickets.has(name))throw Error('Missing issue for '+name)
 console.log('Issues',tickets.size)
}
mkdirSync(dir+folder,{recursive:true})
const runs=names.filter(name=>!review||tickets.has(name)&&!library[name]).map((name,i)=>{
 const key=folder+(review?tickets.get(name):i)+'.json'
 const row=read(key)
 if(row.name&&row.name!==name)throw Error('Pose order changed')
 if(review&&row.verified&&!qualifies(name,row.verified.r,row.verified.control)){
   row.rejected=row.verified
   delete row.verified
   save(key,row)
 }
 return {name,key,row:row.name?row:{name,n:0,elite:[]}}
})
let last=0
function status(message,force=false){
 if(!force&&Date.now()-last<10000)return
 last=Date.now()
 const passed=runs.filter(t=>t.row.verified).map(t=>t.name)
 save(review?'issues/status.json':'adaptive-status.json',{message,updated:new Date(),pid:process.pid,passed,remaining:runs.length-passed.length,
    attempts:runs.reduce((a,t)=>a+t.row.n,0),usage:obs.guard.usage()})
}
function publish(){
 if(review)return
 for(const {name,row} of runs)if(row.verified){
   const {control,rest,r}=row.verified
   library[name]={duration,control,rest,high:r.sustained.length,before:baseline[name].time}
 }
 const body=JSON.stringify(library,null,2)+'\n'
 if(readFileSync(file,'utf8')!==body){
   writeFileSync(file+'.next',body)
   renameSync(file+'.next',file)
 }
}
// Reproducible mutations of the best few previously tested starts.
// Every fifth proposal explores a new region independently.
function propose(name,row,index){
 let seed=(Math.imul(row.n+1,2654435761)^Math.imul(index+1,2246822519))>>>0
 const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296}
 const pick=a=>a[Math.floor(rand()*a.length)]
 const log=(lo,hi)=>lo*(hi/lo)**rand()
 const mutate=(v,lo,hi)=>Math.max(lo,Math.min(hi,v*log(.45,2.2)))
 if(review){
   const best=row.elite[0]
   // With both feet and palms bearing weight, first try changing how
   // the muscle solver estimates the tangential component of support.
   if(row.n%8===2&&best?.control?.body&&
      ['palm_l','palm_r','foot_l','foot_r'].every(id=>best.r.loads?.[id]>10)){
     const control=structuredClone(best.control)
     const body=control.body
     body.verticalShare=pick([.25,.5,.75,1,1])
     body.load=pick([.75,1,1])
     body.pair=0
     if(symmetric(name))body.footShare={right:.5,gain:pick([.25,.75,1.5])}
     body.axisGain={...body.axisGain,foot:pick([.35,.5,.65]),toes:.2,hallux:.2}
     body.reach=pick([150,200,250,300,400])
     return {control,rest:best.rest,method:'vertical support estimate'}
   }
   // With a folded trunk the solver can trade one lumbar error against
   // another. Test differential recruitment while keeping the current base.
   if(row.n%8===6&&best?.control?.body&&(
      /^spine_0[12]_flexion$/.test(best.r.limitAxis??'')||
      best.signals?.residual?.some(([id])=>/^spine_0[12]_flexion$/.test(id)))){
     const control=structuredClone(best.control)
     const body=control.body
     body.lumbarWeight=pick([.25,.5,1,3,10,25,50])
     if(best.r.maxWrist>=10||best.r.maxDigit>=10){
       control.fingerPaths=true
       body.handWeight=pick([120,300,600])
       body.axisGain={...body.axisGain,hand:pick([2,4,8]),forearm:pick([2,4])}
       body.axisWeight={...body.axisWeight,thumb_01_r_flexion:600,thumb_01_l_flexion:600}
     }
     // Palm loading couples the shoulder blades and wrists to the trunk.
     // Tune these joint requests together instead of increasing hand effort alone.
     const loads=best.r.loads
     if(loads?.palm_r>5&&loads?.palm_l>5){
       control.fingerPaths=true
       body.lumbarWeight=pick([10,25,40])
       body.armWeight=pick([2,5,10])
       body.handWeight=120
       body.axisWeight={...body.axisWeight,thumb_01_r_flexion:300,thumb_01_l_flexion:300}
       body.axisGain={...body.axisGain,hand:2,scapula:pick([2,5]),spine_01_flexion:pick([.8,.9,1])}
       body.axisWeight.spine_02_side_bend=pick([1,4,10,25])
       const lateral=pick([.5,1,1.8,3])
       for(let i=1;i<=5;i++)body.axisGain['spine_0'+i+'_side_bend']=lateral
     }
     return {control,rest:best.rest,method:'lumbar recruitment'}
   }
   // Re-test a stable base with independent finger paths. Preserve the leg
   // policy and strength budget while changing recruitment priorities.
   if(row.n%8===7){
     const stable=row.elite.find(x=>x.r.time>=4&&x.r.limitTorque<1&&
       (x.r.maxDigit>=10||x.r.maxWrist>=10)&&x.control?.body)
     if(stable){
       const control=structuredClone(stable.control)
       control.fingerPaths=true
       control.body.handWeight=pick([30,120,600])
       const thumb=pick([60,600,1200])
       control.body.axisWeight={...control.body.axisWeight,thumb_01_r_flexion:thumb,thumb_01_l_flexion:thumb}
       if(stable.r.maxWrist>=10){
         const gains=control.body.axisGain??={}
         gains.hand=pick([2,4,8,12,20])
         if(stable.rest&&stable.r.limitAxis?.startsWith('hand_')){
           const fit=refitLimit(name,{control,rest:stable.rest},stable.r.limitAxis,3,true)
           if(fit)return fit
         }
       }
       return {control,rest:stable.rest,method:'hand recruitment'}
     }
   }
   if(best?.r.time>=4&&row.n%4===3&&!best.method?.startsWith('settle')){
     const seconds=Math.min(best.r.time*.6,[2,5,10,15][Math.floor(row.n/4)%4])
     const fit=settledFit(name,best,seconds,row.n%3===0?.8:1)
     if(fit)return fit
   }
   const rejected=row.rejected
   if(name==='Revolved Head to Knee'&&rejected&&row.n%2===0){
     const n=Math.floor(row.n/2)
     const hinge=['thigh_r_abduction','shin_r_flexion','thigh_r_flexion','shin_r_rotation'][n%4]
     const fit=foldedHip(rejected,[2,3,4,1][Math.floor(n/4)%4],hinge)
     if(fit){
       fit.control=structuredClone(fit.control)
       const body=fit.control.body
       body.axisGain.spine_01_flexion=[1.6,1.7,1.8,1.4][n%4]
       if(n%3===0)body.axisWeight={spine_01_flexion:pick([1.1,1.25,1.5]),spine_02_flexion:pick([1,1.2,1.5])}
       body.dampingGain=[.05,.15,.3,0][Math.floor(n/3)%4]
       body.load=[.4,.6,.8][Math.floor(n/7)%3]
       return fit
     }
   }
   const source=rejected&&row.n%2===0?rejected:row.elite[0]
   const axis=source?.r.limitAxis??(name==='Revolved Head to Knee'?'thigh_r_rotation':null)
   if(axis&&source?.r.limitTorque>=1&&row.n%4===2){
     const control=structuredClone(source.control)
     const gains=control.body.axisGain??={}
     gains[axis]=[.7,1.3,1.6,2][Math.floor(row.n/4)%4]
     control.body.dampingGain=[.03,.12,.3][Math.floor(row.n/3)%3]
     return {control,rest:source.rest,method:'feedback '+axis}
   }
   if(axis&&source?.r.limitTorque>=1&&source.rest&&row.n%4===0){
     const n=Math.floor(row.n/2)
     const fit=refitLimit(name,source,axis,[3,1,5,2,4][n%5],Math.floor(n/5)%2===0)
     if(fit)return fit
   }
 }
 if(review&&(row.n%4===1||name==='T-pose'&&row.n<6)){
   const axis=row.elite[0]?.r.limitAxis
   const clearance=axis&&row.n%8===5?{[axis]:2}:{}
   const fit=issueFit(name,name==='T-pose'?row.n-1:Math.floor(row.n/4),row.baseline.observations.at(-1),undefined,clearance)
   if(fit)return fit
 }
 const current=library[name]
 if(!row.n&&current)return {control:current.control??poseSettings(name),rest:current.rest}
 const parent=row.n%5&&row.elite.length?pick(row.elite):null
 const symmetricPose=symmetric(name)
 const bilateral=parent?parent.control?.bilateral??false:symmetricPose&&rand()<.52
 const body=structuredClone(parent?.control?.body??{})
 const target=parent?.signals??row.baseline?.observations.at(-1)??baseline[name].observations.at(-1)
 const axes=[...target.motion,...target.residual].slice(0,10)
 const gains=body.axisGain??={}
 for(let k=0;k<3;k++){
   const id=pick(axes)[0].split('_')[0]
   gains[id]=mutate(gains[id]??1,.15,6)
 }
 for(const [key,low,high] of [['feedback',.4,4],['load',.12,1.3],['cost',1,160],['filter',.025,.85],['reach',30,1200],['dampingGain',.01,.85],['handWeight',1,40]]){
   if(body[key]==null)body[key]=log(low,high)
   else if(rand()<.4)body[key]=mutate(body[key],low,high)
 }
 if(symmetricPose){
   body.mirror=bilateral||rand()<.5
   body.pair=rand()*.65
   body.pressure=rand()*2
 }
 let rest=parent?.rest
 if(!parent?.control?.fingerPaths&&(row.n%3===0||rand()<.2)){
   const offsets={}
   for(const [id] of axes)offsets[id]=(rand()-.5)*.16
   const options={tilt:rand()*.085,ticks:1+Math.floor(rand()*27),depth:log(.00008,.0016),offsets}
   rest=fitStart(name,0,bilateral,options)??rest
 }
 return {control:{...parent?.control,body,bilateral},rest}
}
function score(name,r){
 const symmetry=symmetric(name)?r.symmetry?.mean??0:0
 const quality=(review?Math.min(50,r.limitTorque)+Math.max(0,r.maxDigit-10,r.maxWrist-10,r.maxTilt-5)*5:0)+.2*r.near+.04*r.effort+20*r.slip+symmetry*.04+8*r.rms
 return Math.log(1+r.time)-.012*quality-.5*Math.min(.25,r.margin??.1)-.2*r.peakError
}
async function evaluate(t,index){
 const {name,row,key}=t
 let start=performance.now()
 if(review&&!row.baseline){
   const ref=trial(name,poseSettings(name),undefined,false,true,duration)
   row.baseline=ref
   row.ticket=tickets.get(name)
   save(key,row)
   console.log('Baseline',row.ticket,name,ref.time,ref.part)
   await obs.guard.rest(start)
   status('Baseline · '+name)
   return
 }
 const candidate=propose(name,row,index)
 const r=trial(name,candidate.control,candidate.rest,false,true,duration)
 const signals=r.observations.at(-1)
 delete r.observations
 if(qualifies(name,r,candidate.control)){
   await obs.guard.rest(start)
   obs.check()
   start=performance.now()
   const replay=trial(name,candidate.control,candidate.rest,true,false,duration)
   if(qualifies(name,replay,candidate.control)&&Math.abs(replay.rms-r.rms)<1e-6){
     row.verified={...candidate,r:replay}
     console.log('Verified',name,replay.time)
   }
 }
 row.n++
 row.last={time:r.time,reason:r.reason,part:r.part,method:candidate.method,limitAxis:r.limitAxis,limitTorque:r.limitTorque}
 row.elite.push({...candidate,r,signals,score:score(name,r)})
 row.elite.sort((a,b)=>b.score-a.score)
 row.elite.length=Math.min(4,row.elite.length)
 save(key,row)
 if(row.verified)publish()
 await obs.guard.rest(start)
 status('Searching · '+name,!!row.verified)
}
let guard=initialGuard
guard.check()
status('Starting',true)
publish()
while(runs.some(t=>!t.row.verified)){
 // Mix previous holds with early failures so neither group blocks the other.
 const queue=runs.filter(t=>!t.row.verified).sort((a,b)=>Number(!!a.row.baseline)-Number(!!b.row.baseline)||a.row.n-b.row.n||
   Number(b.name==='T-pose')-Number(a.name==='T-pose'))
 for(const t of queue){
   if(existsSync(dir+'STOP')){status('Stopped by request',true);process.exit(0)}
   try{
     if(guard.usage().elapsed>7100){renewBudget();guard=obs.guard}
     obs.check()
     await evaluate(t,runs.indexOf(t))
   }catch(error){
     const issue=guard.check()||(error.message.startsWith('CPU budget exceeded')?'CPU budget exceeded':'')
     if(issue==='stop requested'){status('Stopped by request',true);process.exit(0)}
     if(issue){
       status('Paused · '+issue,true)
       if(issue==='memory limit')throw error
       await sleep(issue==='power or thermal guard'?120000:60000)
       renewBudget()
       guard=obs.guard
       break
     }
     t.row.errors=(t.row.errors??0)+1
     t.row.lastError=String(error).slice(0,300)
     t.row.n++
     save(t.key,t.row)
     status('Trial error · '+t.name,true)
     await sleep(2000)
   }
 }
}
status(review?'All candidates ready for review':'All poses passed',true)
