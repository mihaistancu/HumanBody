// Fixed 50 Hz sensor input. Opposite rectified units can recruit distinct
// paths or co-contract. No applied joint forces, pose writes or push cues.
export function stance(sim,net,env=sim.directEnvironment(),decide=null){
  const history=new Float64Array(24)
  let choice,unloaded,landedAt
  const {data,actions,advanceMuscles}=env
  if(net.outputs!==actions.length||net.units.length!==data.qvel.length-6)throw Error('Stance rig mismatch')
  const residual=new Float64Array(data.qvel.length)
  const w=new Float64Array(actions.length)
  let phase,previous,velocity,steps,pushX,pushZ,remaining
  function reset(restore=env.reset){
    restore()
    choice=null
    unloaded=0
    landedAt=null
    history.fill(0)
    previous=sim.center
    velocity=previous.clone().multiplyScalar(0)
    steps=remaining=phase=0
  }
  function push(x,z,duration=.2){
    pushX=x
    pushZ=z
    remaining=Math.round(duration*300)
  }
  // The split stance changes moment arms. Project the requested joint moments
  // onto bounded tensile forces, penalizing squared excitation. The simulator
  // still receives only muscle actions and the external test push.
  function recruitLanding(t){
    const {actuator_moment:m,moment_colind:col,moment_rowadr:start,moment_rownnz:count}=data
    residual.fill(0,0,6)
    env.inspectRequest?.(residual)
    const blend=Math.min(1,(t-.4)/.15)
    w.fill(0)
    for(let epoch=0;epoch<12;epoch++)for(let i=0;i<actions.length;i++){
      if(!count[i])continue
      const cap=env.muscles[i].capacity
      let norm=80,dot=-80*w[i]
      for(let k=start[i];k<start[i]+count[i];k++){
        const a=m[k]*cap
        norm+=a*a
        dot+=residual[col[k]]*a
      }
      const base=net.restingDrive?.[i]??0
      const delta=Math.min(1-base-w[i],Math.max(-base-w[i],dot/norm))
      w[i]+=delta
      for(let k=start[i];k<start[i]+count[i];k++)residual[col[k]]-=delta*m[k]*cap
      if(epoch===11)actions[i]+=blend*(base+w[i]-actions[i])
    }
  }
  function step(){
    if(steps++%6===0){
      const com=sim.center
      velocity.lerp(com.clone().sub(previous).multiplyScalar(50),.45)
      previous=com
      if(net.offset)actions.set(net.offset)
      else actions.fill(0)
      if(!phase&&decide){
        history.copyWithin(2,0,22)
        history[0]=velocity.x
        history[1]=velocity.z
        choice=decide(history)
        if(choice)phase=1
      }else if(!decide&&net.recovery&&steps>30&&!phase&&velocity.z+.8*(com.z-.038)<-.076)phase=1

      const mirror=choice?.foot==='l'
      const lateralPosition=mirror?-com.x:com.x
      const lateralSpeed=mirror?-velocity.x:velocity.x
      const t=phase?(phase++-1)*.02:0
      // A landing policy can take over only after the swing foot actually
      // unloads and bears weight again. Use the same sample rate as training.
      if(choice?.balance&&landedAt===null){
        const suffix=mirror?'_l':'_r'
        let load=0
        for(const site of env.contacts())if(site.name==='foot'+suffix||site.name==='toes'+suffix)load+=site.normal
        if(!load)unloaded++
        else if(unloaded<3)unloaded=0
        else if(load>160)landedAt=t
      }
      const elapsed=landedAt===null?0:t-landedAt
      const r=landedAt===null?choice?.weights??net.recovery:choice.balance
      const impact=landedAt===null?0:Math.exp(-((elapsed-.055)**2)/.008)
      const lift=t?Math.exp(-((t-.08)**2)/.009):0
      const land=Math.min(1,t/.24)**2
      const swing=r?.length>73?Math.exp(-((t-.18)**2)/.004):0
      const settle=Math.min(1,Math.max(0,(t-.30)/.18))
      const hold=Math.min(1,Math.max(0,(t-.52)/.38))
      for(let i=0;i<net.units.length;i++){
        const [bias,q,x,z,vx,vz,minus,plus]=net.units[i]
        let adjustment=0
        if(t&&i>=51){
          // Two blocks of eight leg axes. Timed features and state feedback
          // change neural drive, never joint angles or contact positions.
          const j=mirror?(i-51)^8:i-51
          const correction=(swing?swing*r[73+j]:0)+lift*r[j]+land*r[16+j]*(1-settle)+settle*r[32+j]
          let feedback=0
          if(j===1||j===9)feedback=(j===1?-1:1)*(r[48]*(lateralPosition-r[49])+r[50]*lateralSpeed)
          if(j===5||j===13)feedback=-(r[51]*(com.z-r[52])+r[53]*velocity.z)
          if(j===6||j===14)feedback=(j===6?-1:1)*(r[70]*(lateralPosition-r[71])+r[72]*lateralSpeed)
          adjustment=(impact?impact*r[89+j]:0)+settle*feedback+correction*(1-hold)+hold*r[54+j]
        }
        const a=adjustment+bias+q*data.qpos[7+i]+x*com.x+z*com.z+vx*velocity.x+vz*velocity.z
        residual[i+6]=a
        const out=a>0?plus:minus
        for(let k=0;k<out.length;k+=2)actions[out[k]]+=Math.abs(a)*out[k+1]
      }
      if(env.coordinateBody)env.coordinateBody(residual)
      else if(net.resolveSupport)recruitLanding(.56)
      else if(t>.4)recruitLanding(t)
      env.coordinateArms?.()
    }
    const force=data.qfrc_applied
    force[0]=remaining?pushX:0
    force[2]=remaining?pushZ:0
    if(remaining)remaining--
    advanceMuscles()
  }
  reset()
  return {step,push,reset,env,get choice(){return choice},get phase(){return phase},get speed(){return velocity.length()}}
}

// Keep control timing independent of browser frame cadence.
export function liveStance(sim,net,selector=null){
  const policy=stance(sim,net,undefined,selector)
  const {feet,data}=policy.env
  const origin=[]
  function horizontal(i){
    const j=feet[i]*3
    return [data.xpos[j],data.xpos[j+2]]
  }
  let elapsed=0,ticks=0,pending=null
  return {
    push(x,z){pending=[x,z]},
    get foot(){return policy.choice?.foot},
    get distance(){
      const i=this.foot==='l'?1:0
      if(!origin[i])return 0
      const [x,z]=horizontal(i)
      return Math.hypot(x-origin[i][0],z-origin[i][1])
    },
    get stepped(){return policy.phase>0},
    get ready(){return sim.time>=3},
    advance(dt){
      elapsed+=Math.min(.06,dt)
      while(elapsed+1e-10>=1/300){
        // Align the test to a sensor sample, regardless of render frame rate.
        if(pending&&ticks>=900&&ticks%6===0){
          for(let i=0;i<2;i++)origin[i]=horizontal(i)
          policy.push(...pending)
          pending=null
        }
        ticks++
        policy.step()
        elapsed-=1/300
      }
      return sim.snapshot()
    }
  }
}
