import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
import {guard,trial,save,check} from './pose-observe.js'
import {eligible} from './hold-check.js'
import lib from '../src/verified-holds.json' with {type:'json'}
import {balanceDrive,musclePairs} from '../src/body-control.js'
const name='Star',w=lib['Warrior II'],rows=[]
const specs=process.argv.length>2?process.argv.slice(2):['.1','.04','.16','.1,.02','.1,-.02','.1,0,90','.1,0,35,0,1,1','.1,0,35,0,.6,0']
for(const spec of specs){
 check()
 const start=performance.now()
 const [align,offset=0,armPenalty=35,reach=0,load=.6,pair=.5,transfer=1]=spec.split(',').map(Number)
 const control=structuredClone(w.control)
 control.bilateral=true
 Object.assign(control.body,{reach,load,pair})
 const sim=trainingBody(name,{pad:.001,...control}),e=sim.directEnvironment()
 const {rest,max,rms,floor}=warriorStart(sim,{align,share:.5,fit:true,armPenalty,offset})
 const {axes,muscles,data:d}=e
 if(transfer){
 const arm=/^(upper_arm|forearm|scapula|radius|hand|index|middle|ring|little|thumb)_/
 for(const [i,a] of axes.entries())if(arm.test(a.id))rest.pose[i+7]=w.rest.pose[i+7]
 for(let i=0;i<muscles.length;i++)for(let j=d.moment_rowadr[i];j<d.moment_rowadr[i]+d.moment_rownnz[i];j++){
 if(arm.test(axes[d.moment_colind[j]-6]?.id))rest.drive[i]=w.rest.drive[i]
 }
 }
 for(const [i,a] of axes.entries()){
   const [lo,hi]=a.range.map(x=>x*Math.PI/180)
   rest.pose[i+7]=Math.max(lo,Math.min(hi,rest.pose[i+7]))
 }
 delete rest.forceError
 delete rest.momentError
 balanceDrive(rest.drive,musclePairs(muscles),pair)
 sim.dispose()
 const r=trial(name,control,rest,false,true,90)
 console.log(spec,max.toFixed(3),floor.toFixed(4),r.time,r.part,JSON.stringify(r.loads),r.symmetry?.mean,r.hands?.twist)
 rows.push({spec,control,rest,r})
 save('star.json',rows)
 await guard.rest(start)
 if(eligible(name,r,90)){
   check()
   const replayStart=performance.now()
   const replay=trial(name,control,rest,true,true,90)
   await guard.rest(replayStart)
   if(eligible(name,replay,90)){
     save('star-verified.json',{control,rest,r:replay})
     console.log('Verified',spec,replay.time,replay.symmetry)
     break
   }
 }
}
console.log(guard.usage())
