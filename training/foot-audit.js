import {singleSupportBody} from './rollout.js'
import {previewHold} from '../src/hold-preview.js'
import {writeFileSync} from 'node:fs'
import {setTimeout as rest} from 'node:timers/promises'
const results=[]
for(const arch of [false,true])for(const hallux of [false,true]){
  const t=performance.now(),sim=singleSupportBody(5.4,{arch,hallux})
  try{
    const preview=previewHold(sim)
    let f,maxArch=0,maxSplit=0,maxLoad=0
    for(let i=0;i<750&&!preview.reason;i++){
      f=preview.advance(.02)
      const a=f.angles
      maxArch=Math.max(maxArch,Math.abs(a.arch_l?.extension??0))
      maxSplit=Math.max(maxSplit,hallux?Math.abs(a.hallux_l.extension-a.toes_l.extension):0)
      for(const site of f.analysis.sites)maxLoad=Math.max(maxLoad,site.loads.hallux_l||0)
    }
    const row={arch,hallux,seconds:f.hold.seconds,reason:f.hold.reason,maxArch,maxSplit,maxLoad}
    console.log(row)
    results.push(row)
  }finally{sim.dispose()}
  await rest(Math.ceil(performance.now()-t))
}
writeFileSync('test-results/foot-audit.json',JSON.stringify(results,null,2))
