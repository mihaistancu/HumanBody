import {buildLibrary} from './library.js'
import {supportPoints} from './contact.js'
import { Quaternion, Vector3, MathUtils } from 'three'
export const { clamp, degToRad, radToDeg } = MathUtils
export const vec = a => new Vector3(...a)
export const sides = ['l','r']
const both = fields => Object.fromEntries(Object.entries(fields).flatMap(([k,v])=>sides.map(s=>[k+'_'+s,{...v}])))
const stand = both({radius:{supination:-87}, upper_arm:{abduction:4}})
const arms = both({upper_arm:{abduction:79,rotation:-14}, radius:{supination:-80}})
const original = {
  'Warrior II': {...arms, neck:{rotation:65},
    thigh_l:{flexion:48,abduction:68,rotation:44}, shin_l:{flexion:75,rotation:-17},
    thigh_r:{abduction:51,rotation:-12,flexion:-10},foot_r:{inversion:35,dorsiflexion:14}},
  'Mountain': stand,
  'Chair': {...both({thigh:{flexion:69,abduction:6},shin:{flexion:99,rotation:-20},foot:{dorsiflexion:27},
    upper_arm:{flexion:146,abduction:1},radius:{supination:-90}}),spine:{flexion:28},neck:{flexion:-18}},
  'Star': {...arms,...both({thigh:{abduction:30},foot:{inversion:29}})},
  'Forward fold': {...stand,...both({thigh:{flexion:100},shin:{flexion:11},foot:{dorsiflexion:-4},upper_arm:{flexion:103,abduction:0}}),pelvis:{flexion:85},spine:{flexion:24}},
  'Squat': {...both({thigh:{flexion:79,abduction:12,rotation:12},shin:{flexion:112,rotation:-18},
    foot:{dorsiflexion:32},upper_arm:{flexion:124},radius:{supination:-155}}),spine:{flexion:34},neck:{flexion:-24}},
  'Biceps curl': {...stand,...both({forearm:{flexion:90},radius:{supination:-8}})},
  'T-pose': arms
}
export const {poses,catalog}=buildLibrary(original)
export const jointNames = {neck:'Neck',spine:'Spine',pelvis:'Pelvis'}
for(const [part,label] of Object.entries({upper_arm:'shoulder',forearm:'elbow',hand:'wrist',thigh:'hip',shin:'knee',foot:'ankle'}))
  for(const s of sides) jointNames[part+'_'+s]=(s==='l'?'Left ':'Right ')+label
export const marker = id => ({neck:'neck_02',spine:'spine_03'}[id] || id)

export function createRig(meta){
  const joints=Object.fromEntries(meta.joints.map(j=>[j.name,j]))
  const rest=id=>vec(joints[id].position)
  function ranges(id){
    const chain=meta.chains[id], j=joints[chain?.[0]||id]
    const limits=Object.fromEntries(Object.entries(j.limits).map(([k,v])=>[k,v.limit.map(x=>x*(chain?.length||1))]))
    if(id.startsWith('hand')) limits.supination=[-170,10]
    return limits
  }
  function rotation(id, angles={}){
    const q=new Quaternion()
    for(const [d,axis] of Object.entries(joints[id].dof))
      if(angles[d]) q.multiply(new Quaternion().setFromAxisAngle(vec(axis).normalize(),degToRad(angles[d])))
    return q
  }
  function solve(pose){
    const q={}, p={}, world={}
    for(const j of meta.joints) q[j.name]=rotation(j.name,pose[j.name])
    for(const id of ['neck','spine']){
      const chain=meta.chains[id]
      for(const name of chain)q[name]=rotation(name,Object.fromEntries(Object.entries(pose[id]||{}).map(([k,v])=>[k,v/chain.length])))
    }
    for(const s of sides){
      const a='upper_arm_'+s, b='scapula_'+s, c='clavicle_'+s
      const dir=rest('forearm_'+s).sub(rest(a)).normalize().applyQuaternion(q[a])
      const {from,share,limit}=meta.drivers.shoulder_rhythm
      const rhythm=x=>clamp((radToDeg(x)-from)*share,0,limit)
      q[b]=rotation(b,{upward:clamp(rhythm(Math.acos(clamp(-dir.y,-1,1)))-2*rhythm(Math.asin(-dir.z)),-10,60)})
      q[a].premultiply(q[b].clone().invert())
      const tip=vec(meta.drivers.follow[0].point)
      if(s==='l')tip.x*=-1
      const end=tip.clone().sub(rest(b)).applyQuaternion(q[b]).add(rest(b))
      q[c].setFromUnitVectors(tip.sub(rest(c)).normalize(),end.sub(rest(c)).normalize())
    }
    for(const {name:id,ease,parent} of meta.joints){
      if(ease) q[id].identity().slerp(q[ease.of],ease.share)
      p[id]=parent?rest(id).sub(rest(parent)).applyQuaternion(world[parent]).add(p[parent]):rest(id)
      world[id]=parent?world[parent].clone().multiply(q[id]):q[id]
    }
    function point(joint,offset){return vec(offset).applyQuaternion(world[joint]).add(p[joint])}
    function anchor(name){const {joint,offset}=meta.anchors[name]; return point(joint,offset)}
    const feet=sides.map(s=>{
      // In a deep point the toes carry the forefoot load. Move the pivot
      // along the toe bones continuously, keeping the same contact index.
      const angle=-(pose['foot_'+s]?.dorsiflexion||0)
      const pointed=MathUtils.smoothstep(angle,54,60)
      const forefoot=anchor('ball_'+s)
      const tip=point('toes_'+s,[s==='l'?-.005:.005,-.0044,.06])
      // A tucked toe can also reach the floor first as the foot rolls
      // over it. Blend across the pad instead of flipping pivots.
      const tucked=MathUtils.smoothstep(pose['toes_'+s]?.extension||0,0,6)
      const roll=tucked*MathUtils.smoothstep(angle,0,10)
      forefoot.lerp(tip,Math.max(pointed,roll))
      return [anchor('heel_'+s),forefoot]
    })
    return {p,q,world,point,feet,...supportPoints(p,point,anchor,feet,pose)}
  }
  return {solve,ranges,joints,meta}
}
