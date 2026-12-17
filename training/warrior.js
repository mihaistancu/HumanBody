import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
const name='Warrior II'
const s=trainingBody(name,{pad:.001}),e=s.directEnvironment(),{axes,data:d}=e
const p=poseHold(s,name,undefined,false,90,null),q=d.qpos.slice()
const n=v=>Math.round(v*100)/100
for(const dt of [0,.02,.08,.04,.16]){
 const f=p.advance(dt)
 console.log(f.poseTest.seconds,s.center.toArray().map(n),f.poseTest.margin,f.analysis.sites.filter(x=>x.normal>1).map(x=>[x.name,x.at.toArray().map(n),n(x.normal)]))
 const a=[]
 for(const [i,{id,axis,name}] of axes.entries()){
  if(!/^(thigh|shin|foot|spine_01|upper_arm)/.test(id))continue
  const j=i+6
  const gravity=d.qfrc_bias[j],ground=d.qfrc_constraint[j],act=d.qfrc_actuator[j]
  let lo=0,hi=0
  for(const [k,m] of e.muscles.entries())for(let x=d.moment_rowadr[k];x<d.moment_rowadr[k]+d.moment_rownnz[k];x++)if(d.moment_colind[x]===j){
    const t=d.actuator_moment[x]
    lo+=t*m.passive+Math.min(0,t*m.gain)
    hi+=t*m.passive+Math.max(0,t*m.gain)
  }
  a.push([name,...[(d.qpos[j+1]-q[j+1])*57.3,gravity,ground,gravity-ground,act,lo,hi].map(n)])
 }
 if(dt===.02||dt===.08)console.log(a.filter(x=>Math.abs(x[4]-x[5])>10||Math.abs(x[1])>3).map(x=>x.join(' ')).join('\n'))
}
s.dispose()
