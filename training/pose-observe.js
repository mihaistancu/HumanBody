import {trainingBody} from './rollout.js'
import {poseHold,poseSettings} from '../src/pose-hold.js'
import {poses} from '../src/pose.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import {limits} from './limits.js'
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
export const dir='test-results/equilibrium/'
mkdirSync(dir,{recursive:true})
export const read=file=>existsSync(dir+file)?JSON.parse(readFileSync(dir+file)):{}
export function save(file,obj){
 writeFileSync(dir+file+'.tmp',JSON.stringify(obj))
 renameSync(dir+file+'.tmp',dir+file)
}
export const names=[...new Set(['Cobra','Upward-Facing Dog','Warrior II','Plank','Downward-Facing Dog','Cat','Fish','Sphinx','Tabletop','Cow','Reverse Tabletop','Four-Limbed Staff',...Object.keys(poses)])]
export let guard=limits(7200,dir+'STOP',process.platform==='darwin')
export function renewBudget(){
 guard=limits(7200,dir+'STOP',process.platform==='darwin')
}
export function check(){
 const message=guard.check()
 if(message)throw Error(message+JSON.stringify(guard.usage()))
}
const round=x=>Math.round(x*1000)/1000
export function trial(name,control=poseSettings(name),rest=starts[name],verify=false,trace=false,duration=90){
 const sim=trainingBody(name,{pad:.001,bilateral:control?.bilateral,deepNeck:control?.deepNeck,fingerPaths:control?.fingerPaths})
 try{
 const e=sim.directEnvironment(),{data:d,axes}=e
 const p=poseHold(sim,name,rest,false,duration,control)
 const q=d.qpos.slice()
 const observations=[]
 const wrist=axes.flatMap((a,i)=>/^(radius|hand)_/.test(a.id)?[i+7]:[])
 const fingers=['l','r'].map(side=>['index','middle','ring'].map(f=>7+axes.findIndex(a=>a.id===f+'_01_'+side)))
 const digits=axes.flatMap((a,i)=>/^(index|middle|ring|little|thumb)_/.test(a.id)?[i+7]:[])
 let limitAxis=null
 let maxDigit=0,maxWrist=0,twist=0,curl=0,maxSway=0,maxTilt=0,limitTorque=0
 const initialHead=d.xmat.slice(e.head*9,e.head*9+9)
 let loadError=0,armError=0,imbalance=0,measured=0,paired=0,maxSide=0,totalLoad=0
 const pairs=axes.flatMap(({name},i)=>{
    const j=axes.findIndex(a=>a.name===name.replace('_r_','_l_'))
    return j>=0&&i!==j?[[i+7,j+7]]:[]
 })
 let r,steps=0,effort=0,near=0,peak=0,loads,high={},slip=0
 const contacts=new Map()
 do{
  const {poseTest:t,analysis:a}=p.advance(verify?.06:.1)
  r=t
  assert.ok(Number.isFinite(t.peak+t.worst+t.speed))
  assert.equal(a.assistMoment+a.assistJoint,0)
  assert.ok(d.qfrc_applied.every(x=>x===0)&&d.xfrc_applied.every(x=>x===0),'Unexpected applied force')
  for(const i of digits)maxDigit=Math.max(maxDigit,Math.abs(d.qpos[i]-q[i])*180/Math.PI)
  for(const i of wrist)maxWrist=Math.max(maxWrist,Math.abs(d.qpos[i]-q[i])*180/Math.PI)
  if(t.seconds>duration-15)maxSway=Math.max(maxSway,t.sway)
  const traceHead=initialHead.reduce((sum,v,i)=>sum+v*d.xmat[e.head*9+i],0)
  maxTilt=Math.max(maxTilt,Math.acos(Math.max(-1,Math.min(1,(traceHead-1)/2)))*180/Math.PI)
  const type=d.efc_type,force=d.efc_force
  for(let i=0;i<d.nefc;i++)if(type[i]===3&&Math.abs(force[i])>limitTorque){
    limitTorque=Math.abs(force[i])
    limitAxis=axes[d.efc_id[i]-1]?.name
  }
  loads={}
  for(const s of a.sites)if(s.normal>5){
    loads[s.name]=Math.round(s.normal)
    if(/^(foot|palm|shin)_/.test(s.name)&&s.normal>25){
      const id=s.name.replace('palm','hand'),k=e.byId[id]*3
      if(!Number.isFinite(k))continue
      if(!contacts.has(id))contacts.set(id,[d.xpos[k],d.xpos[k+2]])
      const [x,z]=contacts.get(id)
      slip=Math.max(slip,Math.hypot(d.xpos[k]-x,d.xpos[k+2]-z))
    }
  }
  if(r.seconds>=1){
    twist+=Math.max(...wrist.map(i=>Math.abs(d.qpos[i]-q[i])))*180/Math.PI
    curl+=Math.max(...fingers.map(([i,m,r])=>Math.abs(d.qpos[i]-(d.qpos[m]+d.qpos[r])/2)))*180/Math.PI
    const support=(side,pattern)=>a.sites.reduce((v,s)=>v+(s.name.endsWith(side)&&pattern.test(s.name)?s.normal:0),0)
    const delta=pattern=>Math.abs(support('_r',pattern)-support('_l',pattern))
    const hands=delta(/^(palm|forearm|radius)_/)
    const legs=delta(/^(foot|shin|thigh)_/)
    const diff=Math.max(hands,legs,delta(/.*/))
    loadError+=diff
    armError+=hands
    imbalance=Math.max(imbalance,diff)
    totalLoad+=a.total
    measured++
    maxSide=Math.max(maxSide,Math.abs(sim.center.x))
    paired+=Math.sqrt(pairs.reduce((v,[i,j])=>v+(d.qpos[i]-d.qpos[j])**2,0)/pairs.length)*180/Math.PI
  }
  for(const m of a.rows){
    assert.ok(m.value>=0&&m.value<=1)
    effort+=m.value**2
    if(m.value>.95){near++;high[m.ids[0]]=(high[m.ids[0]]||0)+1}
  }
  peak=Math.max(peak,a.rows[0].value)
  if(trace&&(steps===0||steps===4||steps===19||r.reason||r.driftAt!=null)){
    const motion=axes.map((a,i)=>[a.name,round((d.qpos[i+7]-q[i+7])*57.296)]).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
    const residual=axes.map((a,i)=>{
     const j=i+6
     return [a.name,round(d.qfrc_bias[j]-d.qfrc_passive[j]-d.qfrc_constraint[j]-d.qfrc_actuator[j])]
    }).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1]))
    observations.push({time:r.seconds,loads,motion:motion.slice(0,6),residual:residual.slice(0,5),muscles:a.rows.slice(0,8).map(m=>[m.ids[0],round(m.value)])})
  }
  if(++steps%50===0)check()
 }while(!r.reason&&r.driftAt==null)
 return {time:r.driftAt??r.seconds,reason:r.driftAt!=null?'Posture drift':r.reason,part:r.farthest,peakError:r.worst,rms:r.peak,
   hands:measured?{twist:round(twist/measured),curl:round(curl/measured)}:null,
   symmetry:measured?{mean:round(loadError/measured),hands:round(armError/measured),peak:round(imbalance),angle:round(paired/measured),side:round(maxSide),load:round(totalLoad/measured)}:null,
   maxDigit,maxWrist,maxSway,maxTilt,limitTorque,limitAxis,margin:r.margin,speed:r.speed,loads,slip:round(slip),effort:round(effort/steps),near:round(near/steps),peak:round(peak),
   sustained:Object.keys(high).filter(id=>high[id]>steps/2),observations}
 }finally{sim.dispose()}
}
