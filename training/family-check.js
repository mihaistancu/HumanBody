import {trainingBody} from './rollout.js'
import {poseHold,markerError} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
for(const name of ['Crescent Lunge','Half Forward Bend','Forward fold','Big Toe']){
 const s=trainingBody(name,{pad:.001}),e=s.directEnvironment()
 const p=poseHold(s,name,starts[name],false,90,null)
 const pts=e.floorSamples()
 console.log(name,!!starts[name],s.center.toArray().map(x=>Math.round(x*1000)),[...e.data.qpos.slice(3,7)].map(x=>x.toFixed(3)))
 for(const id of ['foot_r','arch_r','hallux_r','toes_r','foot_l','arch_l','hallux_l','toes_l','hand_l']){
 const x=pts.find(p=>p.id===id)
 console.log(id,x?.at.toArray().map(x=>Math.round(x*1000)).join(','))
 }
 const a=p.advance(.15)
 console.log(a.poseTest.farthest,a.analysis.sites.filter(x=>x.normal>1).map(x=>[x.name,Math.round(x.normal)]))
 s.dispose()
}
