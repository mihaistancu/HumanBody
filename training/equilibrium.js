import {trainingBody,singleSupportBody} from './rollout.js'
import {footNetwork} from '../src/foot-model.js'
import {stance} from '../src/stance.js'
import hold from '../src/hold-preview.json' with {type:'json'}
import stand from '../src/stance.json' with {type:'json'}

import {solve} from './static-fit.js'
import {writeFileSync} from 'node:fs'
const points={}
for(const single of [false,true]){
  const feet={pad:.001}
  const sim=single?singleSupportBody(5.5,feet):trainingBody('Mountain',feet)
  try{
    const e=sim.directEnvironment()
    const p=stance(sim,footNetwork({...(single?hold:stand),resolveSupport:true},e.axes),e)
    // Settle under gravity before fitting a nearby zero-velocity stance.
    for(let i=0;i<150;i++)p.step()
    const name=single?'single':'mountain'
    const point=points[name]=solve(e)
    console.log(name,point.forceError,point.momentError,e.contacts().map(c=>c.loads))
  }finally{sim.dispose()}
}
writeFileSync(new URL('../src/equilibria.json',import.meta.url),JSON.stringify(points)+'\n')
