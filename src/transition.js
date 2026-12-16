import {Euler,Quaternion,MathUtils} from 'three'
import {poses,clamp} from './pose.js'
import {clearPath} from './collision.js'

// A few binds need a short release before opening out. These are angular
// offsets from the endpoint in degrees. The reverse route enters the bind.
const releases={
  'Dancer':{shin_r:{flexion:-15}},
  'Standing Figure Four':{thigh_r:{abduction:-15}},
  'Easy Pose':{shin_l:{flexion:15}},
  'Lotus':{shin_l:{flexion:-15}},
  'Half Lotus':{shin_r:{flexion:-15}},
  'Revolved Head to Knee':{thigh_l:{abduction:15},thigh_r:{abduction:15}},
  'Cow Face':{upper_arm_l:{abduction:15},upper_arm_r:{abduction:15},thigh_r:{flexion:-15}},
  'Bharadvaja’s Twist':{forearm_l:{flexion:15},forearm_r:{flexion:15},shin_r:{flexion:-60}},
  'Marichi I':{thigh_l:{flexion:-15},thigh_r:{flexion:-15}},
  'Crow':{thigh_l:{abduction:15},thigh_r:{abduction:15}},
  'Scale':{shin_l:{flexion:-30}},
  'Firefly':{upper_arm_l:{flexion:60},upper_arm_r:{flexion:60}},
  'Eight-Angle':{thigh_l:{abduction:15},thigh_r:{abduction:15}},
  'Bow':{shin_l:{flexion:-15},shin_r:{flexion:-15}}
}

function offset(rig,pose,edits){
  const out={...pose}
  for(const [joint,values] of Object.entries(edits)){
    out[joint]={...pose[joint]}
    for(const [axis,delta] of Object.entries(values)){
      out[joint][axis]=clamp((pose[joint]?.[axis]||0)+delta,...rig.ranges(joint)[axis])
    }
  }
  return out
}

// Keep each joint within its editable limits. Omitted axes are at rest.
// Root orientation is handled separately, independent of limb waypoints.
function segment(a,b,control){
  const joints=[]
  let span=0
  for(const id of Object.keys({...a,...b,...control})){
    if(id==='root')continue
    const axes=[]
    for(const axis of Object.keys({...a[id],...b[id],...control?.[id]})){
      const start=a[id]?.[axis]||0,delta=(b[id]?.[axis]||0)-start
      // Optional quadratic Bézier control for a continuous curved reach.
      const bend=control?2*((control[id]?.[axis]||0)-start)-delta:0
      span=Math.max(span,Math.abs(delta)+Math.abs(bend))
      axes.push({axis,start,delta,bend})
    }
    joints.push({id,axes})
  }
  function at(t){
    const pose={}
    for(const {id,axes} of joints){
      const joint=pose[id]={}
      for(const {axis,start,delta,bend} of axes)joint[axis]=start+t*(delta+(1-t)*bend)
    }
    return pose
  }
  return {span,at}
}
function safe(rig,leg){
  return clearPath(rig,leg.at,Math.max(1,Math.ceil(leg.span/2)))
}

const openArms={upper_arm_l:{abduction:22},upper_arm_r:{abduction:22}}
const openHips={thigh_l:{abduction:15},thigh_r:{abduction:15}}
function exitPose(rig,pose,name){
  // If the endpoint is edited or saved, verify the release from its actual
  // angles. Reuse known release movements when no named hint is available.
  const options=[releases[name],null,openArms,openHips,...Object.values(releases)]
  for(const edits of new Set(options)){
    if(edits===undefined)continue
    const via=edits?offset(rig,pose,edits):pose
    if(edits&&!safe(rig,segment(pose,via)))continue
    if(safe(rig,segment(via,poses.Star)))return via
  }
}

function route(rig,from,to){
  const a=from.angles,b=to.angles
  const direct=segment(a,b)
  if(safe(rig,direct))return [direct]
  // Move the arms apart around the middle of a reach when that suffices.
  const middle=offset(rig,direct.at(.5),openArms)
  const reach=segment(a,b,middle)
  if(safe(rig,reach))return [reach]

  const start=exitPose(rig,a,from.name),end=exitPose(rig,b,to.name)
  if(!start||!end)return null
  const path=[]
  if(start!==a)path.push(segment(a,start))
  const across=segment(start,end)
  if((start!==a||end!==b)&&safe(rig,across))path.push(across)
  else{
    // Round the corner when possible, keeping only as much of the open
    // stance as needed. The two straight segments were verified above.
    const curve=segment(start,end,poses.Star)
    if(safe(rig,curve))path.push(curve)
    else path.push(segment(start,poses.Star),segment(poses.Star,end))
  }
  if(end!==b)path.push(segment(end,b))
  return path.filter(leg=>leg.span>0)
}

const ease=t=>t*t*(3-2*t)
function orientation({flexion=0,rotation=0,side_bend=0}={}){
  return new Quaternion().setFromEuler(new Euler(
    MathUtils.degToRad(flexion),MathUtils.degToRad(rotation),-MathUtils.degToRad(side_bend),'XZY'))
}

export function transition(rig,from,to){
  const legs=route(rig,from,to)
  if(!legs)return null
  const start=orientation(from.angles.root),end=orientation(to.angles.root)
  const turn=MathUtils.radToDeg(start.angleTo(end))
  const total=legs.reduce((s,leg)=>s+Math.max(24,leg.span),0)
  const duration=clamp(850+Math.max(total,turn)*7,950,3600)
  function sample(t){
    if(t<=0)return from.angles
    if(t>=1)return to.angles
    let time=t*total
    for(const leg of legs){
      const length=Math.max(24,leg.span)
      if(time<=length){
        const angles=leg.at(ease(time/length))
        const q=start.clone().slerp(end,ease(t))
        const e=new Euler().setFromQuaternion(q,'XZY')
        angles.root={flexion:MathUtils.radToDeg(e.x),rotation:MathUtils.radToDeg(e.y),side_bend:-MathUtils.radToDeg(e.z)}
        return angles
      }
      time-=length
    }
    return to.angles
  }
  return {duration,sample}
}
