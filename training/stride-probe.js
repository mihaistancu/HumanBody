import {trainingBody} from './rollout.js'
import {warriorStart} from './warrior-start.js'
const s=trainingBody('Warrior I',{pad:.001,deepNeck:true,fingerPaths:true}),e=s.directEnvironment()
for(const tilt of [.001,.025,.08]){
 const {rest,max,rms}=warriorStart(s,{align:.18,stride:true,share:.65,tilt})
 const pts=e.floorSamples()
 console.log(tilt,max.toFixed(3),rms.toFixed(3),rest.pose.slice(58).map(v=>Math.round(v*57)).join(','))
 for(const side of ['r','l']){
 console.log(['foot','arch','hallux','toes'].map(id=>pts.find(p=>p.id===id+'_'+side).at.toArray().map(x=>Math.round(x*1000)).join(',')).join(' / '))
 }
 e.reset()
}
s.dispose()
