import {poses} from '../src/pose.js'
import {names,read,save,guard,trial,check} from './pose-observe.js'
import {fitStart} from './fit-start.js'
import {poseSettings} from '../src/pose-hold.js'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
import assert from 'node:assert/strict'
const baseline=read('baseline.json'),corrected=read('corrected.json'),cobra=read('cobra.json')
assert.ok(names.every(n=>baseline[n]))
import {symmetric,eligible} from './hold-check.js'
const held=r=>r?.reason==='Held 90 s'
const rank=r=>r.sustained.length*2+r.near+r.effort*.25+50*r.rms+20*r.slip+(r.symmetry?.mean||0)*.05
const metrics=read('progress.json')
const file='src/verified-holds.json'
const existing=JSON.parse(readFileSync(file))
// Pick a held neighbour using actual supporting segments and target joint angles.
function reference(name){
 const keys=n=>Object.keys(baseline[n].observations[0].loads).map(k=>k.replace(/_[lr]$/,''))
 const distance=n=>{
   const a=keys(n),b=keys(name)
   let score=new Set([...a,...b].filter(k=>!a.includes(k)||!b.includes(k))).size
   for(const k of new Set([...Object.keys(poses[n]),...Object.keys(poses[name])])){
     const x=poses[n][k]||{},y=poses[name][k]||{}
     for(const j of new Set([...Object.keys(x),...Object.keys(y)]))score+=((x[j]||0)-(y[j]||0))**2/8100
   }
   return score
 }
 const relative={Cobra:'Sphinx','Upward-Facing Dog':'Sphinx',Cat:'Cow',Plank:'Four-Limbed Staff','Downward-Facing Dog':'Four-Limbed Staff','Warrior II':'Mountain'}
 return relative[name]||names.filter(n=>n!==name&&held(baseline[n])).sort((a,b)=>distance(a)-distance(b))[0]
}
function plan(name){
 const b=baseline[name],x=b.observations.at(-1),ref=reference(name)
 const target={}
 for(const [joint] of x.residual.slice(0,3))target[joint.split('_')[0]]=1.7
 for(const [joint] of x.motion.slice(0,3))target[joint.split('_')[0]]=2
 const peer=baseline[ref].observations.at(-1)
 const group=id=>id.replace(/_[lr]$/,'')
 const muscles=x.muscles.filter(([id,v])=>v>.7&&!peer.muscles.some(([other,w])=>group(other)===group(id)&&w>=v-.15)).map(([id])=>id)
 const paired=symmetric(name)
 const cases=[]
 if(held(b))cases.push({key:'baseline',control:poseSettings(name)})
 if(name==='Cobra')cases.push({key:'matched',control:cobra.control})
 if(held(corrected[name]))cases.push({key:'corrected',control:{body:{}}})
 if(paired){
   cases.push({key:'balanced',control:{bilateral:true,body:{mirror:true,pair:.2,pressure:1.5}}})
   cases.push({key:'paired',control:{body:{mirror:true,pair:.2,pressure:.5}}})
 }
 cases.push({key:'regional',control:{body:{axisGain:target,dampingGain:.15,filter:.35,cost:6}}})
 cases.push({key:'slower',control:{body:{feedback:2,filter:.06,cost:40,load:.5}}})
 for(let i=0;i<3;i++)cases.push({key:'contact'+i,fit:i,control:{bilateral:paired&&i!==1,body:{mirror:paired&&i!==1,pair:paired?.15:0,pressure:paired?.65:0,filter:[.22,.11,.4][i],cost:[12,5,45][i]}}})
 for(let i=0;i<18;i++){
   const mirror=paired&&i%3!==1
   const body={feedback:[.7,1.3,2.4][i%3],filter:[.05,.2,.6][Math.floor(i/3)%3],cost:[2,18,80][(i+Math.floor(i/3))%3],load:i<9?1:.6,
      reach:[0,200,600][(i+Math.floor(i/6))%3],axisGain:i%2?target:{},dampingGain:i%2?.28:0,mirror,pair:mirror?[.08,.35,.7][Math.floor(i/3)%3]:0,pressure:mirror?[.25,1,2][Math.floor(i/3)%3]:0}
   cases.push({key:'feedback'+i,control:{bilateral:mirror&&i%2===0,body}})
 }
 return {cases,ref,muscles}
}
const plans=Object.fromEntries(names.map(n=>[n,plan(n)]))
function publish(){
 const verified={...existing}
 const lines=['# Pose review','','90-second trials under gravity, with muscle commands only. An earlier stop marks loss of posture or balance. High activation counts muscle paths over 95% for at least half the samples. Candidate comparisons are diagnostic clues.','','| Pose | Comparison | Previous seconds | Best tested seconds | Verified control | High activation | Mean load difference (N) |','|---|---|---:|---:|---|---:|---:|']
 for(const n of names){
   const row=metrics[n],best=row?.best,b=baseline[n]
   if(best){
     const {control,rest,r,key}=best
     if(key!=='baseline')verified[n]={control,rest,before:b.time,high:r.sustained.length}
     else verified[n]={high:r.sustained.length}
   }
   lines.push('| '+[n,plans[n].ref,b.time,Math.max(b.time,...Object.values(row?.attempts||{}).map(v=>v.time||0)),best?.key??(held(b)?'Held · review symmetry':'Unresolved'),best?.r.sustained.length??'—',symmetric(n)?best?.r.symmetry.mean??'—':'—'].join(' | ')+' |')
 }
 writeFileSync('test-results/equilibrium/review.md',lines.join('\n')+'\n')
 const data=JSON.stringify(verified,null,2)+'\n'
 if(readFileSync(file,'utf8')!==data){
   writeFileSync(file+'.tmp',data)
   renameSync(file+'.tmp',file)
 }
}
function persist(){save('progress.json',metrics);save('usage.json',guard.usage())}
try{
 for(let index=0;index<30;index++){
  for(const name of names){
   const {cases,ref,muscles}=plans[name],c=cases[index]
   const row=metrics[name]??={ref,muscles,attempts:{}}
   if(!c||row.attempts[c.key])continue
   if(row.best&&(row.best.r.near<1||index>=5))continue
   check()
   let start=performance.now()
   const rest=c.fit===undefined?undefined:fitStart(name,c.fit,c.control.bilateral)
   if(rest===null)row.attempts[c.key]={reason:'Rejected start'}
   else{
     const r=trial(name,c.control,rest,true)
     row.attempts[c.key]={time:r.time,reason:r.reason,part:r.part,near:r.near,slip:r.slip,symmetry:r.symmetry,loads:r.loads}
     if(eligible(name,r)&&(!row.best||rank(r)<rank(row.best.r))){
       await guard.rest(start)
       check()
       start=performance.now()
       const v=trial(name,c.control,rest,false)
       if(eligible(name,v)&&Math.abs(v.rms-r.rms)<1e-6){
         row.best={...c,rest,r}
         console.log('Verified',name,c.key,r.symmetry.mean,r.near)
       }
     }
   }
   persist()
   await guard.rest(start)
  }
  publish()
  console.log('Round',index,Object.values(metrics).filter(r=>r.best).length,guard.usage())
 }
 // Secondary check after the main controller sweep. Keep the same
 // anatomy and require improvement in wrist or finger tracking.
 for(const name of ['Cobra','Upward-Facing Dog']){
   const row=metrics[name]
   if(!row.best)continue
   const source=name==='Cobra'?cobra.control:{body:{}}
   for(const handWeight of [1,8,35,120]){
     const key='hand'+handWeight
     if(row.attempts[key])continue
     check()
     let start=performance.now()
     const control={...source,body:{...source.body,handWeight,axisGain:handWeight===1?{}:{index:4,hand:3,radius:4}}}
     const r=trial(name,control,undefined,true)
     row.attempts[key]=r
     const old=row.best.r.hands??row.attempts.hand1.hands
     const score=h=>name==='Cobra'?h.curl+.4*h.twist:h.twist+.4*h.curl
     if(old&&eligible(name,r)&&score(r.hands)<score(old)*.9&&r.near<row.best.r.near+2&&r.symmetry.mean<6){
       await guard.rest(start)
       check()
       start=performance.now()
       const v=trial(name,control)
       if(eligible(name,v)&&Math.abs(v.rms-r.rms)<1e-6)row.best={control,r,key}
     }
     persist()
     await guard.rest(start)
   }
 }
 console.log('Finished',guard.usage())
}finally{persist();publish()}
