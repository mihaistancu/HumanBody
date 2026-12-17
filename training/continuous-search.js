import {fileURLToPath} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {existsSync,readFileSync,renameSync,writeFileSync,mkdirSync} from 'node:fs'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const {names,read,save,guard:initialGuard,renewBudget,trial,dir}=await import('./pose-observe.js')
const obs=await import('./pose-observe.js')
const {poseSettings}=await import('../src/pose-hold.js')
const {fitStart}=await import('./fit-start.js')
const {symmetric,eligible}=await import('./hold-check.js')
const baseline=read('baseline.json'),prior=read('progress.json')
const file='src/verified-holds.json',duration=90
const library=JSON.parse(readFileSync(file))
const folder='adaptive/'
mkdirSync(dir+folder,{recursive:true})
const runs=names.map((name,i)=>{
 const key=folder+i+'.json'
 const row=read(key)
 if(row.name&&row.name!==name)throw Error('Pose order changed')
 return {name,key,row:row.name?row:{name,n:0,elite:[]}}
})
let last=0
function status(message,force=false){
 if(!force&&Date.now()-last<10000)return
 last=Date.now()
 const passed=runs.filter(t=>t.row.verified).map(t=>t.name)
 save('adaptive-status.json',{message,updated:new Date(),pid:process.pid,passed,remaining:names.length-passed.length,
    attempts:runs.reduce((a,t)=>a+t.row.n,0),usage:obs.guard.usage()})
}
function publish(){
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
 const current=library[name]
 if(!row.n&&current)return {control:current.control??poseSettings(name),rest:current.rest}
 const parent=row.n%5&&row.elite.length?pick(row.elite):null
 const symmetricPose=symmetric(name)
 const bilateral=parent?parent.control?.bilateral??false:symmetricPose&&rand()<.52
 const body=structuredClone(parent?.control?.body??{})
 const target=parent?.signals??baseline[name].observations.at(-1)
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
 if(row.n%3===0||rand()<.2){
   const offsets={}
   for(const [id] of axes)offsets[id]=(rand()-.5)*.16
   const options={tilt:rand()*.085,ticks:1+Math.floor(rand()*27),depth:log(.00008,.0016),offsets}
   rest=fitStart(name,0,bilateral,options)??rest
 }
 return {control:{body,bilateral},rest}
}
function score(name,r){
 const symmetry=symmetric(name)?r.symmetry?.mean??0:0
 const quality=.2*r.near+.04*r.effort+20*r.slip+symmetry*.04+8*r.rms
 return Math.log(1+r.time)-.012*quality-.5*Math.min(.25,r.margin??.1)-.2*r.peakError
}
async function evaluate(t,index){
 const {name,row,key}=t
 let start=performance.now()
 const candidate=propose(name,row,index)
 const r=trial(name,candidate.control,candidate.rest,false,true,duration)
 const signals=r.observations.at(-1)
 delete r.observations
 if(eligible(name,r,duration)){
   await obs.guard.rest(start)
   obs.check()
   start=performance.now()
   const replay=trial(name,candidate.control,candidate.rest,true,false,duration)
   if(eligible(name,replay,duration)&&Math.abs(replay.rms-r.rms)<1e-6){
     row.verified={...candidate,r:replay}
     console.log('Verified',name,replay.time)
   }
 }
 row.n++
 row.last={time:r.time,reason:r.reason,part:r.part}
 row.elite.push({...candidate,r,signals,score:score(name,r)})
 row.elite.sort((a,b)=>b.score-a.score)
 row.elite.length=Math.min(4,row.elite.length)
 save(key,row)
 if(row.verified)publish()
 await obs.guard.rest(start)
 status('Searching · '+name,!!row.verified)
}
let guard=initialGuard
status('Starting',true)
publish()
while(runs.some(t=>!t.row.verified)){
 // Mix previous holds with early failures so neither group blocks the other.
 const queue=runs.filter(t=>!t.row.verified).sort((a,b)=>a.row.n-b.row.n)
 for(const t of queue){
   if(existsSync(dir+'STOP')){status('Stopped by request',true);process.exit(0)}
   try{
     if(guard.usage().elapsed>7100){renewBudget();guard=obs.guard}
     obs.check()
     await evaluate(t,runs.indexOf(t))
   }catch(error){
     const issue=guard.check()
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
status('All poses passed',true)
