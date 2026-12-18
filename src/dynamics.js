import {Quaternion,Vector3,MathUtils} from 'three'
import {physicalModel,timestep} from './physical-model.js'
import {recruit} from './muscle-drive.js'
import {clamp,vec} from './pose.js'

const {degToRad,radToDeg}=MathUtils
const readQ=(a,i=0)=>new Quaternion(a[i+1],a[i+2],a[i+3],a[i])
const xyz=(a,i=0)=>new Vector3().fromArray(a,i)


// Build the initial condition exactly once. Once the simulation is running,
// only the integrator writes positions. Pose changes replace reference angles.
export function simulation(mj,rig,hulls,initial,offset,kg=70,load=0,volumes={}){
  const {xml,axes,paths,partName}=physicalModel(rig,hulls,kg,load)
  const m=mj.MjModel.from_xml_string(xml)
  const d=new mj.MjData(m)
  const byId={},names={}
  for(const j of rig.meta.joints){
    if(j.ease||j.name==='root')continue
    const body=m.body(j.name)
    byId[j.name]=body.id
    names[body.id]=j.name
    body.delete()
  }
  mj.mj_forward(m,d)
  const drive=recruit(paths,d,timestep,volumes)
  const options={weight:(kg+2*load)*9.81,active:true,assist:true,plasticity:false,gravity:9.81,friction:.9}
  const target=new Float64Array(m.nv),request=target.slice(),reference=target.slice()
  const desiredQ=new Quaternion(),referenceQ=new Quaternion()
  const force=new mj.DoubleBuffer(6)
  let stride=null,hinging=false
  // A loaded foot cannot move to narrow or widen a stance through static
  // friction alone. Unload one leg by shortening it, then transfer weight
  // and do the other. The ground solver determines actual lift and landing.
  const legIndices=['l','r'].map(side=>axes.flatMap(({id,axis},i)=>
    id.endsWith('_'+side)&&/^(thigh|shin|foot|toes)_/.test(id)?[{j:i+6,id,axis}]:[]))
  function aim(angles,walk=true){
    const s=rig.solve(angles)
    const oneFoot=s.near.length===1&&s.near[0].name.startsWith('foot')
    const ankleHeight=side=>d.xpos[3*byId['foot_'+side]+1]
    const legRaised=Math.abs(ankleHeight('l')-ankleHeight('r'))>.45
    hinging=oneFoot||(d.xpos[3*byId.pelvis+1]>.8&&legRaised)
    desiredQ.copy(s.world.pelvis)
    axes.forEach(({id,axis,range},k)=>{
      let a=angles[id]?.[axis]||0
      if(id.startsWith('spine_'))a=(angles.spine?.[axis]||0)/5
      if(id.startsWith('neck_'))a=(angles.neck?.[axis]||0)/2
      if(id.startsWith('scapula')||axis==='counter'){
        const j='scapula_'+id.at(-1),q=s.q[j]
        const angle=2*Math.atan2(vec(rig.joints[j].dof.upward).dot(xyz(q.toArray())),q.w)
        a=radToDeg(angle)*(axis==='counter'?-1:1)
      }
      target[6+k]=degToRad(clamp(a,...range))
    })
    stride=null
    // A one-foot balance must never trigger the alternating step planner.
    if(walk&&s.near.length===2&&s.near.every(site=>site.name.startsWith('foot'))){
      const ankle=side=>xyz(d.xpos,byId['foot_'+side]*3)
      const l=ankle('l'),r=ankle('r')
      const span=l.clone().sub(r),goal=s.p.foot_l.clone().sub(s.p.foot_r)
      if(Math.max(l.y,r.y)<.2&&span.distanceTo(goal)>.12&&d.xpos[4]>.43){
        const leftBend=angles.shin_l?.flexion||0,rightBend=angles.shin_r?.flexion||0
        // Step out on the straighter leg, then step in with the opposite
        // leg first on the return. This avoids walking across the room
        // every time the same stance is opened and closed.
        const widening=span.length()<goal.length()
        const bend=leg=>reference[leg.find(a=>a.id.startsWith('shin')&&a.axis==='flexion').j]
        const rightFirst=widening?leftBend>rightBend:bend(legIndices[1])>bend(legIndices[0])+.1
        const first=rightFirst?1:0
        stride={start:d.time,transfer:0,old:reference.slice(),first}
      }
    }
    return s
  }
  function command(){
    if(!stride)return target
    // Wait for the stepping foot to bear load before lifting the other.
    // If contact fails, stop stepping and let both legs seek the goal.
    if(!stride.transfer&&d.time-stride.start>=1.05){
      const foot=stride.first===0?'foot_l':'foot_r'
      if(contacts().some(c=>c.name===foot&&c.normal>.08*kg*options.gravity))stride.transfer=d.time
      else if(d.time-stride.start>1.5){stride=null;return target}
    }
    const t=stride.transfer?1+(d.time-stride.transfer)/1.05:Math.min(1,(d.time-stride.start)/1.05)
    if(t>=2){stride=null;return target}
    const result=target.slice()
    for(let i=0;i<2;i++){
      const u=clamp(t-(i===stride.first?0:1),0,1)
      const swing=MathUtils.smoothstep(u,.22,.75)
      const lift=Math.sin(u*Math.PI)**2
      for(const {j,id,axis} of legIndices[i]){
        result[j]=MathUtils.lerp(stride.old[j],target[j],swing)
        if(axis==='flexion'){
          const bend=id.startsWith('shin')?1.34:.67
          result[j]=Math.min(degToRad(axes[j-6].range[1]),result[j]+bend*lift)
        }
      }
    }
    return result
  }
  const start=aim(initial,false)
  reference.set(target)
  referenceQ.copy(desiredQ)
  d.qpos.set(start.p.pelvis.clone().add(offset).toArray())
  d.qpos.set([desiredQ.w,desiredQ.x,desiredQ.y,desiredQ.z],3)
  d.qpos.set(target.subarray(6),7)
  mj.mj_forward(m,d)

  // Training only. Restore the exact initial condition and advance exclusively
  // through tendon forces. No planning, reference tracking or external torque.
  function directEnvironment(){
    const initialPose=d.qpos.slice()
    const actions=new Float64Array(d.ctrl.length)
    function reset(){
      mj.mj_resetData(m,d)
      m.dof_damping.fill(0,3,6)
      d.qpos.set(initialPose)
      for(const path of drive.muscles)path.value=path.force=path.set=0
      actions.fill(0)
      mj.mj_forward(m,d)
    }
    let syncMuscles=false
    function advanceMuscles(){
      if(syncMuscles){
        mj.mj_fwdPosition(m,d)
        mj.mj_fwdVelocity(m,d)
      }
      drive.excite(actions,options.plasticity)
      mj.mj_step(m,d)
    }
    function checkpoint(){
      const q=d.qpos.slice(),v=d.qvel.slice(),a=drive.muscles.map(m=>m.value)
      return ()=>{
        reset()
        d.qpos.set(q)
        d.qvel.set(v)
        drive.muscles.forEach((m,i)=>m.value=a[i])
        mj.mj_forward(m,d)
      }
    }
    function inverseAtRest(){
      d.qvel.fill(0)
      d.qacc.fill(0)
      mj.mj_inverse(m,d)
      // Evaluate the same force-length law at zero velocity, at both
      // ends of the activation interval. Only for offline pose fitting.
      mj.mj_transmission(m,d)
      const bounds=[0,1].map(level=>{
        actions.fill(level)
        for(const muscle of drive.muscles)muscle.value=level
        drive.excite(actions)
        return d.ctrl.slice()
      })
      return {required:d.qfrc_inverse.slice(),bounds}
    }
    function initializeRest({pose,drive:values,fitLengths=false}){
      if(pose.length!==d.qpos.length||values.length!==actions.length)throw Error('Rest pose rig mismatch')
      reset()
      d.qpos.set(pose)
      // New equilibrium fits use tendon lengths at the fitted angles before
      // computing the initial forces. Preserve legacy replay conditions.
      syncMuscles=fitLengths
      if(fitLengths)mj.mj_forward(m,d)
      actions.set(values)
      drive.muscles.forEach((m,i)=>m.value=values[i])
      drive.excite(actions)
      mj.mj_forward(m,d)
    }
    // Estimate vertical reactions on the actual convex ground shapes.
    // These are initial muscle targets only. Never apply external forces.
    function floorSamples(){
      const points=[]
      for(const [id,rows] of Object.entries(hulls)){
        const body=byId[id]
        if(!body)continue
        const base=xyz(d.xpos,3*body),rot=readQ(d.xquat,4*body)
        for(const row of rows){
          const at=vec(row.split(' ').map(Number)).applyQuaternion(rot).add(base)
          points.push({id,body,at})
        }
      }
      return points.sort((a,b)=>a.at.y-b.at.y)
    }
    function supportTorque(sites){
      const torque=d.qfrc_bias.slice()
      for(let i=6;i<torque.length;i++)torque[i]-=d.qfrc_passive[i]
      for(const {body,at,weight} of sites){
        for(let b=body;b>0;b=m.body_parentid[b]){
          for(let j=m.body_jntadr[b];j<m.body_jntadr[b]+m.body_jntnum[b];j++){
            if(j<=0)continue
            const k=3*j
            torque[m.jnt_dofadr[j]]-=options.weight*weight*(d.xaxis[k+2]*(at.x-d.xanchor[k])-d.xaxis[k]*(at.z-d.xanchor[k+2]))
          }
        }
      }
      return torque
    }
    return {floorSamples,supportTorque,byId,initializeRest,inverseAtRest,reset,advanceMuscles,actions,axes,data:d,muscles:drive.muscles,head:byId.head,checkpoint,contacts,feet:[byId.foot_r,byId.foot_l]}
  }

  let assistMoment=0,assistJoint=0,unserved=0,assistLevel=0
  function step(){
    const pos=d.qpos,vel=d.qvel,external=d.qfrc_applied
    external.fill(0)
    // Slow the reference, not the physical state. The body can lag, fall,
    // deflect on impact, or miss a target when the available moment runs out.
    const goal=command()
    let span=referenceQ.angleTo(desiredQ)
    for(let j=6;j<m.nv;j++)span=Math.max(span,Math.abs(goal[j]-reference[j]))
    const rate=stride ? 5 : hinging ? .58 : 1.55
    const fraction=Math.min(1,rate*timestep/Math.max(stride ? .48 : .23,span))
    referenceQ.slerp(desiredQ,fraction)
    for(let k=0;k<axes.length;k++){
      const j=6+k,a=axes[k]
      reference[j]+=(goal[j]-reference[j])*fraction
      const torque=a.kp*(reference[j]-pos[j+1])
      request[j]=options.active?clamp(torque,-a.max,a.max):0
    }
    const residual=drive.solve(request,options.active,options.plasticity,goal,options)
    unserved=0
    assistJoint=0
    for(let k=0;k<axes.length;k++){
      const j=k+6
      // Limited supplementary joint motors cover missing paths, especially
      // for axial rotation. Never count them as muscle force in the display.
      const boost=options.assist&&options.active?clamp(residual[j]*.93,-axes[k].max,axes[k].max):0
      external[j]=boost
      assistJoint=Math.max(assistJoint,Math.abs(boost))
      unserved=Math.max(unserved,Math.abs(residual[j]-boost))
    }
    // A visible, optional balance aid. Apply bounded torque only when the
    // floor supports the body. There is no root position or lifting motor.
    const weight=(kg+2*load)*Math.max(.1,options.gravity)
    const supported=clamp(d.qfrc_constraint[1]/(.2*weight),0,1)
    assistLevel+=(supported-assistLevel)*.12
    assistMoment=0
    m.dof_damping.fill(options.assist&&options.active&&supported>0?220*assistLevel:0,3,6)
    if(options.active&&options.assist&&supported>0){
      const err=readQ(pos,3).invert().multiply(referenceQ)
      const torque=xyz(err.toArray()).multiplyScalar(Math.sign(err.w)*3800)
        .clampLength(0,320)
        .multiplyScalar(assistLevel)
      assistMoment=torque.length()
      external.set(torque.toArray(),3)
    }
    if(options.monitor)options.monitor(d,drive.muscles,drive.desired)
    mj.mj_step(m,d)
  }

  function contacts(perBody=false){
    const patches=new Map(),list=d.contact
    for(let i=0;i<d.ncon;i++){
      const c=list.get(i)
      if(c.geom1===0&&c.efc_address>=0){
        mj.mj_contactForce(m,d,i,force)
        const normal=force.GetView()[0]
        if(normal>.05){
          const joint=names[m.geom_bodyid[c.geom2]]
          const name=(partName[joint]||joint).replace(/^(hand|(?:thumb|index|middle|ring|little)_0[123])_/,'palm_')
          const key=perBody?joint:name
          let patch=patches.get(key)
          if(!patch){
            patch={joint,name,at:new Vector3(),normal:0,loads:{}}
            patches.set(key,patch)
          }
          patch.loads[joint]=(patch.loads[joint]||0)+normal
          patch.normal+=normal
          patch.at.addScaledVector(xyz(c.pos),normal)
        }
      }
      c.delete()
    }
    list.delete()
    const sites=[...patches.values()]
    const total=sites.reduce((sum,c)=>sum+c.normal,0)
    for(const c of sites){
      c.at.divideScalar(c.normal)
      c.weight=c.normal/total
    }
    return sites
  }
  function snapshot(){
    const angles={},pos=d.qpos
    axes.forEach(({id,axis},k)=>{
      if(axis==='counter'||id.startsWith('scapula'))return
      const key=id.startsWith('spine_')?'spine':id.startsWith('neck_')?'neck':id
      angles[key]??={}
      angles[key][axis]=(angles[key][axis]||0)+radToDeg(pos[k+7])
    })
    // Use simulated transformations for the physical bodies. Skinning-only
    // helper bones follow their actual parent rotations.
    const s=rig.solve(angles),quats=d.xquat,points=d.xpos
    s.world.root=s.q.root=readQ(quats,4*byId.pelvis)
    const offset=xyz(points,3*byId.pelvis).sub(vec(rig.joints.pelvis.position).applyQuaternion(s.q.root))
    for(const j of rig.meta.joints){
      const {name:id,parent,ease}=j
      if(!parent)continue
      if(id.startsWith('clavicle')){
        // Preserve the skin rig's collarbone follow instead of treating
        // this massless visual helper as a welded part of the thorax.
        s.world[id]=s.world[parent].clone().multiply(s.q[id])
        s.p[id]=xyz(points,3*byId[id]).sub(offset)
      }else if(ease){
        s.q[id].identity().slerp(s.q[ease.of],ease.share)
        s.world[id]=s.world[parent].clone().multiply(s.q[id])
        s.p[id]=s.point(parent,vec(j.position).sub(vec(rig.joints[parent].position)).toArray())
      }else{
        s.world[id]=readQ(quats,4*byId[id])
        s.q[id]=s.world[parent].clone().invert().multiply(s.world[id])
        s.p[id]=xyz(points,3*byId[id]).sub(offset)
      }
    }
    const sites=contacts()
    for(const c of sites)c.at.sub(offset)
    s.near=sites
    s.floor=-offset.y
    s.feet=['l','r'].map(side=>['heel','ball'].map(k=>{
      const a=rig.meta.anchors[k+'_'+side]
      return s.point(a.joint,a.offset)
    }))
    const rows=drive.muscles.slice().sort((a,b)=>b.value-a.value)
    const analysis={dynamic:true,rows,sites,assistMoment,assistJoint,unserved,weight:(kg+2*load)*options.gravity,
      total:sites.reduce((n,c)=>n+c.normal,0),time:d.time}
    return {angles,state:s,position:offset,analysis}
  }
  function configure(updates){
    if(('policy' in updates&&updates.policy!==options.policy)||updates.active===false)drive.resetPrediction()
    Object.assign(options,updates)
    options.weight=(kg+2*load)*options.gravity
    const opt=m.opt
    opt.gravity.set([0,-options.gravity,0])
    opt.delete()
    const friction=m.geom_friction
    for(let i=0;i<friction.length;i+=3)friction[i]=options.friction
  }
  let elapsed=0
  function advance(seconds,afterStep){
    elapsed+=Math.min(.06,seconds)
    while(elapsed+1e-10>=timestep){
      step()
      elapsed-=timestep
      afterStep?.()
    }
    return snapshot()
  }
  return {aim,configure,options,advance,snapshot,step,directEnvironment,
    get ready(){
      if(stride||referenceQ.angleTo(desiredQ)>.05||this.velocity.length()>.32)return false
      for(let j=6;j<m.nv;j++)if(Math.abs(target[j]-reference[j])>.04)return false
      return true
    },
    get ankleSpacing(){
      const across=xyz(d.xpos,3*byId.foot_l).sub(xyz(d.xpos,3*byId.foot_r))
      return across.applyQuaternion(readQ(d.xquat,4*byId.pelvis).invert()).x
    },
    get hipHeight(){return d.xpos[3*byId.pelvis+1]},
    get balancedOnLeft(){
      const left=contacts().find(c=>c.name==='foot_l')
      return left?.weight>.95&&left.normal>.7*(kg+2*load)*options.gravity
    },
    get feetLoaded(){
      const sites=contacts()
      const minimum=.06*(kg+2*load)*options.gravity
      return ['foot_l','foot_r'].every(name=>sites.some(c=>c.name===name&&c.normal>minimum))
    },
    get supported(){return d.qfrc_constraint[1]>.05},
    get time(){return d.time},
    get center(){return xyz(d.subtree_com,3)},
    get velocity(){return xyz(d.qvel)},
    dispose(){force.delete();d.delete();m.delete()}}
}
