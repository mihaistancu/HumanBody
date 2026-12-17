import {trainingBody} from './rollout.js'
import {prepareSupport} from '../src/pose-support.js'
const s=trainingBody('Crescent Lunge',{pad:.001}),e=s.directEnvironment(),{pose,drive}=prepareSupport(s,e,false,.001)
for(const ankle of [-30,-10,0,10,20,30])for(const toe of [35,60]){
 pose[63]=ankle/57.3;pose[66]=pose[67]=toe/57.3
 e.initializeRest({pose,drive})
 const pts=e.floorSamples()
 console.log(ankle,toe,['foot_r','arch_r','hallux_r','toes_r','foot_l','arch_l'].map(id=>Math.round(pts.find(p=>p.id===id).at.y*1000)))
}
s.dispose()
