import {trainingBody} from './rollout.js'
import {poseHold} from '../src/pose-hold.js'
import lib from '../src/verified-holds.json' with {type:'json'}
const s=trainingBody("Warrior II",{pad:.001,deepNeck:true,fingerPaths:true}),e=s.directEnvironment(),{data:d}=e
const {rest,control}=lib['Warrior II']
const p=poseHold(s,"Warrior II",rest,false,90,control)
for(const t of [0]){
 const f=p.advance(t)
 const z=id=>[...d.xpos.slice(e.byId[id]*3,e.byId[id]*3+3)].map(x=>Math.round(x*1000))
 console.log(t,...['upper_arm','forearm','hand','middle_01','middle_03'].map(id=>z(id+'_r')))
 for(const [k,a] of e.axes.entries()){
 if(!/^(hand|radius|index|middle|ring|little|thumb).*_r$/.test(a.id))continue
 const j=k+6,paths=[]
 for(let [i,m] of e.muscles.entries())for(let x=d.moment_rowadr[i];x<d.moment_rowadr[i]+d.moment_rownnz[i];x++){
 if(d.moment_colind[x]===j)paths.push(m.ids[0]+' '+(d.actuator_moment[x]*m.gain).toFixed(2)+'@'+Math.round(m.value*100))
 }
 console.log(a.name,Math.round(d.qpos[j+1]*57),paths.join(','))
 }
}
s.dispose()
