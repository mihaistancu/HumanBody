import {equilibriumTrial} from '../src/equilibrium.js'
import {trainingBody,singleSupportBody} from './rollout.js'
import assert from 'node:assert/strict'
import {setTimeout as rest} from 'node:timers/promises'
for(const single of [false,true]){
  const feet={pad:.001}
  const sim=single?singleSupportBody(5.5,feet):trainingBody('Mountain',feet)
  try{
    for(const force of [null,[0,0],[5,0],[-5,0],[0,5],[0,-5],[3,-4],[-3,4]]){
      const start=performance.now()
      const trial=equilibriumTrial(sim,single,!!force)
      let frame=trial.advance(0)
      assert.ok(Math.abs(frame.analysis.total-686.7)<.1)
      for(let i=0;i<150&&!trial.reason;i++){
        if(i===10&&force)trial.push(...force)
        frame=trial.advance(.1)
        assert.equal(frame.analysis.assistMoment+frame.analysis.assistJoint,0)
      }
      const {seconds,peak,dx,dz}=frame.equilibrium
      console.log(single?'Single':'Mountain',force,seconds,trial.reason,peak*1000,Math.hypot(dx,dz)*1000)
      if(force&&(seconds!==15||Math.hypot(dx,dz)>.001))process.exitCode=1
      await rest(performance.now()-start)
    }
  }finally{sim.dispose()}
}
