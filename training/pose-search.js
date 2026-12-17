import {trainingBody} from './rollout.js'
import {solve} from './static-fit.js'
import {poseControl,poseHold} from '../src/pose-hold.js'
import points from '../src/equilibria.json' with {type:'json'}
import {poses} from '../src/pose.js'
import {limits} from './limits.js'
import {writeFileSync,readFileSync,existsSync,mkdirSync,renameSync} from 'node:fs'
import assert from 'node:assert/strict'

const folder='test-results/posture/'
mkdirSync(folder,{recursive:true})
const guard=limits(1500,folder+'STOP',process.platform==='darwin'&&!process.argv.includes('--pilot'))
const read=file=>JSON.parse(readFileSync(file))
const reference=folder+'baseline.json'
if(!existsSync(reference))save(reference,read('test-results/pose-holds.json'))
const baseline=read(reference)
assert.equal(Object.keys(baseline).length,Object.keys(poses).length)
const refine=process.argv.includes('--refine')
const pilot=process.argv.includes('--pilot')
const file=folder+(refine?'refined.json':'progress.json')
const first=refine?read(folder+'progress.json'):{}
if(refine)assert.equal(Object.keys(first).length,Object.keys(poses).length)
const records=!pilot&&existsSync(file)?read(file):{}
function save(name,value){
  writeFileSync(name+'.tmp',JSON.stringify(value))
  renameSync(name+'.tmp',name)
}
function seed(sim,name,style){
  const e=sim.directEnvironment()
  const initial=e.data.qpos.slice()
  if(style.startsWith('mountain')){
    const pose=initial.slice()
    pose.set(points.mountain.pose.slice(0,7))
    pose.set(points.mountain.pose.slice(-20),pose.length-20)
    const bend=Number(style.split(':')[1])
    for(const [i,a] of e.axes.entries())if(a.id.startsWith('upper_arm')&&a.axis==='flexion')pose[i+7]+=bend
    e.initializeRest({pose,drive:points.mountain.drive})
    return {e,initial}
  }
  const p=poseControl(sim,e,null,name,.02)
  const pose=e.data.qpos.slice()
  p.step()
  const drive=e.actions.slice()
  if(style==='flat'){
    pose.set(points.mountain.pose.slice(0,7))
    pose.set(points.mountain.pose.slice(-20),pose.length-20)
  }
  p.reset(()=>e.initializeRest({pose,drive}))

  const ticks=style==='early'?8:30
  for(let i=0;i<ticks;i++)p.step()
  // Back off excessive settling excursions before looking for a static fit.
  const q=e.data.qpos
  for(const [i,{id,range}] of e.axes.entries()){
    const reach=id.startsWith('hallux_')?Math.PI:.15
    q[i+7]=Math.max(initial[i+7]-reach,range[0]*Math.PI/180,Math.min(initial[i+7]+reach,range[1]*Math.PI/180,q[i+7]))
  }
  if(style==='early'){
    e.initializeRest({pose:q.slice(),drive:e.actions.slice()})
    const lowest=e.floorSamples()[0].at.y
    q[1]-=lowest+.0004
  }
  return {e,initial}
}
function valid(candidate,e,initial){
 const {pose,drive}=candidate
 if(!pose.every(Number.isFinite)||!drive.every(a=>a>=0&&a<=1))return false
 const angle=Math.abs(pose.slice(3,7).reduce((s,v,i)=>s+v*initial[i+3],0))
 if(angle<Math.cos(.05))return false
 return e.axes.every(({id,range},i)=>{
   const q=pose[i+7]
   return q>=range[0]*Math.PI/180-1e-8&&q<=range[1]*Math.PI/180+1e-8&&
     (id.startsWith('hallux_')||Math.abs(q-initial[i+7])<.21)
 })
}
function run(sim,name,candidate,base){
 const t=poseHold(sim,name,candidate)
 let frame=t.advance(0)
 for(let i=0;i<150&&!t.reason;i++){
   const s=frame.poseTest
   if(s.driftAt!==null&&s.driftAt<(base.driftAt??base.seconds))return null
   frame=t.advance(.1)
   assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
 }
 return frame.poseTest
}
function better(r,b){
 if(!r||r.seconds<b.seconds||(r.driftAt??r.seconds)<(b.driftAt??b.seconds))return false
 if(b.reason==='Held 15 s')return r.reason==='Held 15 s'&&r.peak<b.peak&&r.worst<b.worst
 if(r.reason==='Held 15 s')return true
 if(b.reason==='Settled · drift'&&r.reason!==b.reason)return false
 return r.seconds>b.seconds||(r.driftAt??r.seconds)>(b.driftAt??b.seconds)
}
const names=pilot?process.argv.slice(3):Object.keys(poses)
for(const name of names){
 if(records[name])continue
 const stop=guard.check()
 if(stop)throw Error(stop+JSON.stringify(guard.usage()))
 const start=performance.now()
 const sim=trainingBody(name,{pad:.001}),reset=sim.directEnvironment().reset
 const row=first[name]??{result:baseline[name],trials:[]}
 if(row.candidate&&(row.result.driftAt===0||Math.hypot(row.candidate.forceError,row.candidate.momentError)>200)){
   delete row.candidate
   row.result=baseline[name]
 }
 const styles=refine?[]:['contact']
 if(refine){
   if(['Upward Salute','T-pose'].includes(name))styles.push('mountain:0')
   if(name==='Upward Salute')styles.push('mountain:0.045','mountain:-0.035')
   if(!row.candidate&&row.result.reason!=='Held 15 s')styles.push('early')
 }else if(['Upward Salute','Standing Prayer','T-pose','Biceps curl','Mountain'].includes(name))styles.push('flat')
 try{
  for(const style of styles){
    reset()
    const {e,initial}=seed(sim,name,style)
    let candidate
    try{candidate=solve(e,{search:true,precision:style.startsWith('mountain')})}catch(err){
      if(err.message!=='Seed outside joint limits')throw err
      row.trials.push({style,rejected:err.message})
      continue
    }
    const test={style,residual:Math.hypot(candidate.forceError,candidate.momentError)}
    row.trials.push(test)
    if(refine&&test.residual>200){test.rejected='residual';continue}
    if(!valid(candidate,e,initial)){test.rejected='limits';continue}
    e.initializeRest(candidate)
    if(e.floorSamples()[0].at.y<-.004){test.rejected='floor overlap';continue}
    reset()
    const result=run(sim,name,candidate,row.result)
    test.result=result
    if((!refine||result?.driftAt!==0)&&better(result,row.result)){
      row.result=result
      row.candidate=candidate
    }
  }
 }finally{sim.dispose()}
 records[name]=row
 if(!pilot)save(file,records)
 if(pilot||row.candidate)console.log(name,row.result.seconds,row.result.reason,JSON.stringify(row.trials.map(t=>[t.style,t.residual,t.rejected,t.result?.seconds,t.result?.driftAt])))
 if(Object.keys(records).length%10===0)console.log(Object.keys(records).length,guard.usage())
 await guard.rest(start)
}
console.log('Finished',Object.keys(records).length,guard.usage())
