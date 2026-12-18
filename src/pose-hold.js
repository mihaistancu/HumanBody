import {muscleFeedback} from './muscle-feedback.js'
import {warriorAlignment} from './warrior-alignment.js'
import {bodyControl,balanceDrive,musclePairs} from './body-control.js'
import {armControl,shoulderReadout} from './arm-control.js'
import {prepareSupport} from './pose-support.js'
import {footNetwork} from './foot-model.js'
import {stance} from './stance.js'
import stand from './stance.json' with {type:'json'}
import hold from './hold-preview.json' with {type:'json'}

// Older saved starts predate the optional neck and finger actuators.
// Only extend known appended paths. Never truncate or reorder muscle commands.
export function restForRig(e,rest){
  if(!rest||rest.drive.length>=e.muscles.length)return rest
  const extra=e.muscles.slice(rest.drive.length)
  if(!extra.every(m=>/^(longus_capitis|extensor_digitorum|flexor_digitorum)/.test(m.ids[0])))return rest
  return {...rest,drive:[...rest.drive,...Array(extra.length).fill(0)]}
}

export function poseControl(sim,e,rest,name,tiltLimit){
  rest=restForRig(e,rest)
  const {data:d,feet,axes}=e
  const at=(i,k)=>d.xpos[feet[i]*3+k]
  const legs=feet.map((_,i)=>at(i,1)<.145)
  const single=legs[1]&&!legs[0]&&sim.hipHeight>.55
  const seed=rest??prepareSupport(sim,e,['Tabletop','Cat','Cow'].includes(name),tiltLimit)
  e.initializeRest(seed)
  const center=sim.center
  const net=footNetwork({...(single?hold:stand),resolveSupport:true,recovery:null},axes)
  if(rest){net.restingDrive=rest.drive;net.outputs=rest.drive.length}
  else if(net.outputs<e.muscles.length){
    // A freshly grounded pose still has a legacy stance policy. Activate
    // the appended paths through recruitment, starting at zero excitation.
    const padded=restForRig(e,{drive:net.offset??Array(net.outputs).fill(0)})
    net.outputs=padded.drive.length
    if(net.offset)net.offset=padded.drive
  }
  // Approximate vertical support for the initial recruitment only. No
  // reaction is applied. Actual contacts come from the physics engine.
  const moments=rest?null:e.supportTorque(seed.sites)
  net.units=net.units.map(([,q,x,z,vx,vz],i)=>{
    const {id}=axes[i]
    const scale=single&&id==='foot_l'?1.8:1
    const torque=rest?0:moments[i+6]
    return [torque-q*d.qpos[i+7]-scale*(x*center.x+z*center.z),q,scale*x,scale*z,scale*vx,scale*vz,[],[]]
  })
  const policy=stance(sim,net,e)
  policy.reset(()=>e.initializeRest(seed))
  return policy
}

export function markerError(e){
  const markers=['head','pelvis',...['thigh','shin','foot','upper_arm','forearm','hand'].flatMap(id=>[id+'_l',id+'_r'])]
  const {data,byId}=e
  const start=data.xpos.slice(),base=3*byId.pelvis
  return ()=>{
    let sum=0,max=0,marker
    for(const id of markers){
      const j=3*byId[id]
      const dist=Math.hypot(...[0,1,2].map(k=>(data.xpos[j+k]-data.xpos[base+k])-(start[j+k]-start[base+k])))
      sum+=dist*dist
      if(dist>max){max=dist;marker=id}
    }
    return {rms:Math.sqrt(sum/markers.length),max,marker}
  }
}

import points from './equilibria.json' with {type:'json'}
import fits from './pose-fits.json' with {type:'json'}

// Distance from projected mass to the convex hull of loaded patch centers.
// A point inside any support triangle has zero distance to the hull.
function supportDistance(sites,c){
  if(!sites.length)return null
  const p=sites.map(({at})=>({x:at.x-c.x,z:at.z-c.z}))
  const cross=(a,b)=>a.x*b.z-a.z*b.x
  let dist=Infinity
  for(const [i,a] of p.entries()){
    dist=Math.min(dist,Math.hypot(a.x,a.z))
    for(let j=0;j<i;j++){
      const b=p[j],x=b.x-a.x,z=b.z-a.z
      const t=-(x*a.x+z*a.z)/(x*x+z*z)
      if(t>0&&t<1)dist=Math.min(dist,Math.hypot(a.x+t*x,a.z+t*z))
      for(let k=0;k<j;k++){
        const d=p[k],u=cross(a,b),v=cross(b,d),w=cross(d,a)
        if((u>0&&v>0&&w>0)||(u<0&&v<0&&w<0))return 0
      }
    }
  }
  return dist
}

export const bodyPoses=new Set(['Tabletop','Cow','Four-Limbed Staff','Reverse Tabletop'])
export const armSettings=name=>name==='Upward Salute'?{reach:300}:null

export const poseSettings=name=>bodyPoses.has(name)?{body:{}}:armSettings(name)

export function poseHold(sim,name,candidate,continuous=false,duration=15,control=poseSettings(name)){
  const e=sim.directEnvironment(),error=markerError(e)
  const rest=candidate??(name==='Mountain'?points.mountain:fits[name])
  const policy=poseControl(sim,e,rest,name)
  if(!rest){
    // Start with the controller's first recruitment already active.
    // Discard the probe step so no movement or impulse carries over.
    const pose=e.data.qpos.slice()
    policy.step()
    const drive=e.actions.slice()
    policy.reset(()=>e.initializeRest({pose,drive}))
  }
  if(control?.body?.mirror){
    const pose=e.data.qpos.slice(),drive=e.actions.slice()
    balanceDrive(drive,musclePairs(e.muscles),1)
    policy.reset(()=>e.initializeRest({pose,drive}))
  }
  if(control?.linear)e.coordinateBody=muscleFeedback(e,rest,control.linear)
  else if(control?.body)e.coordinateBody=bodyControl(e,control.body)
  else if(control)e.coordinateArms=armControl(e,control)
  const alignment=['Warrior II','Star','T-pose','Reverse Warrior','Warrior I'].includes(name)?warriorAlignment(e):null
  let orientation
  const shoulder=['Upward Salute','Reverse Tabletop'].includes(name)?shoulderReadout(e):null
  const initial=sim.center
  let elapsed=0,frames=0,reason='',failure='',peak=0,worst=0,farthest,driftAt=null,air=0,outside=0
  // Horizontal path length over the last five seconds captures repeated
  // sway even when net displacement is near zero.
  const steps=new Float64Array(250)
  let path=0,sway=0
  let previous=initial,speed=0,tail=0,margin=null
  const windows=[]
  let growing=false
  const end=duration*50
  function measure(){
    const {rms,max,marker}=error()
    orientation=alignment?.()
    if(orientation&&control?.fingerPaths&&driftAt===null){
      const {head,bend,hands,curl}=orientation
      const limits=control.acceptedNeck??{head:5,joint:6,limit:.01}
      const aligned=name==='Reverse Warrior'||name==='Warrior I'
        ?head<limits.head&&orientation.joint<limits.joint&&orientation.limit<limits.limit
        :head<5&&bend<5&&Math.max(...hands)<6&&curl<6
      if(!aligned)driftAt=frames/50
    }
    if(max>worst)farthest=marker
    peak=Math.max(peak,rms)
    worst=Math.max(worst,max)
    if(driftAt===null&&!(peak<.05&&worst<.1))driftAt=frames/50
    const c=sim.center
    if(frames){
      const i=(frames-1)%steps.length
      path-=steps[i]
      steps[i]=Math.hypot(c.x-previous.x,c.z-previous.z)
      path+=steps[i]
      sway=50*Math.max(0,path)/Math.min(frames,steps.length)
    }
    speed=.75*speed+.25*c.distanceTo(previous)*50
    previous=c
    if(frames>=end-50)tail=Math.max(tail,speed)
    if(duration>=60&&frames>0&&(continuous||frames<=end)){
      if(continuous&&frames%250===1&&windows.length===12)windows.shift()
      const index=continuous?Math.min(11,Math.floor((frames-1)/250)):Math.floor((frames-1)/250)
      const w=windows[index]??={travel:0,posture:0,speed:0}
      w.travel+=c.distanceTo(initial)/250
      w.posture+=rms/250
      w.speed+=speed/250
      if(frames%250===0&&index>=2){
        const prev=windows[index-1],before=windows[index-2]
        // Persistent growth over three five-second windows, with a
        // deadband for solver noise. Keep checking after an early wobble.
        growing=['travel','posture'].some(k=>w[k]>prev[k]+.001&&prev[k]>before[k]+.001&&w[k]-before[k]>.005)
        w.growing=growing
      }
    }
    const sites=e.contacts().filter(s=>s.normal>1)
    air=sites.length?0:air+1
    margin=supportDistance(sites,c)
    outside=margin!==null&&margin>.09?outside+1:0
    // Allow brief shifts of pressure. Sustained drift outside the contact
    // region or a large loss of height ends the balance trial independently.
    if(air>=6)reason='No contact'
    else if(initial.y-c.y>Math.max(.08,.2*initial.y))reason='Body dropped'
    else if(outside>=15)reason='Outside base'
    else if(frames===end)reason=tail>.02?'Still moving':driftAt!==null?'Settled · drift':growing?'Growing drift':'Held '+duration+' s'
    if(continuous){
      if(reason&&!reason.startsWith('Held ')&&reason!=='Settled · drift'&&!failure)failure=reason+' at '+(frames/50).toFixed(1)+' s'
      reason=''
    }
  }
  measure()
  return {
    equilibrium:true,testing:true,feedback:true,
    get reason(){return reason},
    advance(dt){
      elapsed+=dt
      while(!reason&&elapsed+1e-10>=.02){
        for(let i=0;i<6;i++)policy.step()
        elapsed-=.02
        frames++
        measure()
      }
      const frame=sim.snapshot()
      frame.poseTest={name,duration,orientation,shoulder:shoulder?.(),failure,growing,windows,adjusted:!!candidate,driftAt,margin,speed,sway,seconds:frames/50,peak,worst,farthest,reason,fitted:!!rest}
      return frame
    }
  }
}
