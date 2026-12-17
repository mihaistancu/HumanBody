import {predictor} from './neural.js'
import {clamp} from './pose.js'

// Illustrative force bounds (N per path). The source mesh has attachment
// points but no calibrated physiological cross sections or slack lengths.
const capacity={deep_neck:40,abs:850,obliques:650,deep_core:500,lats:1000,serratus:400,chest:680,traps:550,
  upper_back:400,lower_back:1800,intercostals:90,neck:210,shoulders:720,rotator_cuff:310,
  biceps:420,triceps:610,forearm_extensors:135,forearm_flexors:180,glutes:2200,hip_abductors:800,
  hip_rotators:430,hip_flexors:1050,quads:1450,adductors:800,hamstrings:840,calves:1350,
  deep_calf:400,shins:430,peroneals:280,hand_muscles:55,foot_muscles:90}

export function recruit(paths,d,dt,volumes={}){
  const muscles=paths.map(({st},i)=>({
    ids:[st.id],name:st.names.en,side:st.id.endsWith('_l')?'l':'r',
    area:volumes[st.id]&&d.ten_length[i]>0?volumes[st.id]/d.ten_length[i]:null,
    value:0,force:0,capacity:(capacity[st.group]||350)*(st.share??1),rest:d.ten_length[i],set:0
  }))
  const neural=predictor(muscles.length)
  const residual=new Float64Array(d.qvel.length)
  const desired=new Float64Array(muscles.length)
  const passive=desired.slice(),gain=desired.slice()
  // Solve the nonnegative least-squares problem in torque space. A column
  // is the current signed tendon moment arm times its available tension.
  function solve(request,active,plasticity,goal,options={},direct=null){
    const moment=d.actuator_moment,col=d.moment_colind,start=d.moment_rowadr,count=d.moment_rownnz
    const length=d.ten_length,speed=d.ten_velocity,ctrl=d.ctrl
    residual.set(request)
    function subtract(i,force){
      for(let j=start[i],end=j+count[i];j<end;j++)residual[col[j]]-=moment[j]*force
    }
    for(let i=0;i<muscles.length;i++){
      const m=muscles[i],rest=Math.max(.025,m.rest)
      m.lengthChange=(length[i]-m.rest)/Math.max(1e-6,m.rest)
      m.strain=m.lengthChange-m.set
      // Optional yielding of the passive element. Plastic set survives
      // unloading until reset. This is a material experiment, not an injury model.
      if(plasticity)m.set=Math.min(.12,m.set+dt*.15*Math.max(0,m.strain-.25))
      const stretch=Math.max(0,m.strain-.08)
      passive[i]=m.capacity*clamp(stretch*(.14*stretch+.003*speed[i]/rest),0,.085)
      gain[i]=m.capacity*clamp(1-1.6*m.strain*m.strain,.28,1)*clamp(1+.025*speed[i]/rest,.6,1.15)
      m.passive=passive[i]
      m.gain=gain[i]
      desired[i]=direct?clamp(direct[i],0,1):0
      subtract(i,passive[i])
    }
    if(active)for(let pass=0;pass<6;pass++){
      for(let k=0;k<muscles.length;k++){
        const i=pass%2?muscles.length-1-k:k
        const penalty=185
        let dot=-penalty*desired[i],norm=penalty
        for(let j=start[i],end=j+count[i];j<end;j++){
          const a=moment[j]*gain[i]
          dot+=a*residual[col[j]]
          norm+=a*a
        }
        const next=clamp(desired[i]+dot/norm,0,1)
        subtract(i,(next-desired[i])*gain[i])
        desired[i]=next
      }
    }
    if(active&&(options.policy||options.record)){
      neural.update(muscles,desired,d,goal,options)
      if(options.policy){
        const blend=options.policy.blend
        for(let i=0;i<muscles.length;i++){
          // Limit the learned correction and let inactive paths go quiet.
          const bound=Math.min(.18,desired[i]+muscles[i].value)
          // Activation rises twice as fast as it decays. Lead relaxation
          // more strongly to avoid spending effort after a reversal.
          const lead=neural.forecast[i]<desired[i]?1:.036/.075
          desired[i]+=blend*lead*clamp(neural.forecast[i]-desired[i],-bound,bound)
        }
      }
    }
    residual.set(request)
    for(let i=0;i<muscles.length;i++){
      const m=muscles[i]
      const tau=desired[i]>m.value ? .036 : .075
      m.value+=(desired[i]-m.value)*(1-Math.exp(-dt/tau))
      m.force=ctrl[i]=m.value*gain[i]+passive[i]
      m.stress=m.area?m.force/m.area:null
      subtract(i,m.force)
    }
    return residual
  }
  const zero=new Float64Array(residual.length)
  function excite(actions,plasticity=false){
    if(actions.length!==muscles.length||!actions.every(Number.isFinite))throw Error('Invalid muscle actions')
    solve(zero,false,plasticity,null,{},actions)
  }
  return {muscles,solve,excite,desired,resetPrediction:neural.reset}
}
