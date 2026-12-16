import {Vector3,Quaternion,MathUtils} from 'three'
import {massDistribution} from './mechanics.js'
import {constraints,collision} from './collision.js'
import {pressure} from './balance.js'

const {clamp,degToRad,radToDeg}=MathUtils
const up=new Vector3(0,1,0)
const basis=[new Vector3(1,0,0),up,new Vector3(0,0,1)]
const sides=['l','r']
const axes=['x','y','z']
const chains=['thigh','shin','foot','upper_arm','forearm','radius','hand'].flatMap(id=>sides.map(s=>id+'_'+s))

// Build spatial rotation axes once per iteration. A contact, a collision
// normal and the mass center all use the same point velocity Jacobian.
function variables(rig,angles,state){
  const list=[]
  for(const id of ['root','spine',...chains]){
    const joint=id==='spine'?'spine_03':id
    const j=rig.joints[joint],origin=state.p[joint]
    const parent=id.startsWith('upper_arm')?rig.joints[j.parent].parent:j.parent
    const q=state.world[parent]?.clone()||new Quaternion()
    for(const [axis,d] of Object.entries(j.dof)){
      const dir=new Vector3(...d).normalize()
      const a=angles[id]?.[axis]||0
      const vector=dir.clone().applyQuaternion(q)
      q.multiply(new Quaternion().setFromAxisAngle(dir,degToRad(a)))
      const [lo,hi]=j.limits?.[axis]?.limit||[-360,360]
      const n=id==='spine'?rig.meta.chains.spine.length:1
      const weight=id==='root'?(axis==='rotation'?.05:.32):id==='spine'?.45:axis==='rotation'?.42:1
      list.push({id,joint,axis,origin,vector,weight,lo:degToRad(lo*n-a),hi:degToRad(hi*n-a)})
    }
  }
  return list
}

// Damped least squares in constraint space. Stop pushing on saturated
// joints and redistribute their share to the remaining degrees of freedom.
function solve(rows,vars,damping){
  const size=rows.length
  const rhs=rows.map(r=>r.error)
  const changes=[]
  for(let pass=0;pass<4;pass++){
    const m=rows.map((r,i)=>{
      const row=new Float64Array(size+1)
      for(let j=0;j<=i;j++){
        let v=i===j?damping/r.weight:0
        for(let k=0;k<vars.length;k++)v+=vars[k].weight*r.col[k]*rows[j].col[k]
        row[j]=v
      }
      row[size]=rhs[i]
      return row
    })
    for(let i=0;i<size;i++){
      const row=m[i]
      for(let j=0;j<i;j++)row[size]-=row[j]*m[j][size]
      for(let j=i+1;j<size;j++){
        const f=m[j][i]/row[i]
        for(let k=j;k<size;k++)m[k][j]-=f*m[k][i]
        m[j][i]=f
      }
    }
    for(let i=size-1;i>=0;i--){
      m[i][size]/=m[i][i]
      for(let j=i+1;j<size;j++)m[i][size]-=m[j][i]*m[j][size]
    }
    let clipped=false
    for(const [k,v] of vars.entries()){
      if(!v.weight)continue
      let x=0
      for(let j=0;j<size;j++)x+=rows[j].col[k]*m[j][size]
      x*=v.weight
      const change=changes[k]=clamp(x,v.lo,v.hi)
      if(change!==x){
        v.weight=0
        clipped=true
        for(let j=0;j<size;j++)rhs[j]-=change*rows[j].col[k]
      }
    }
    if(!clipped)break
  }
  const scale=Math.min(1,.21/Math.max(...changes.map(Math.abs)))
  return changes.map(v=>v*scale)
}

function corrections(rig,angles,state,tasks,kg,load){
  const vars=variables(rig,angles,state),rows=[]
  const {masses,total,com}=massDistribution(rig,state,kg,load)
  const sites=state.landmarks
  const base=sites[tasks.base]
  const height=v=>v.center.y-v.r
  const ref=tasks.goals.get(tasks.base)
  const cache=new Map()
  function velocity(site){
    if(cache.has(site))return cache.get(site)
    const result=vars.map(({joint,vector,origin})=>{
      const arm=new Vector3()
      if(site===com){
        for(const m of masses)if(rig.joints[m.joint].path.includes(joint)){
          arm.addScaledVector(m.at,m.kg/total).addScaledVector(origin,-m.kg/total)
        }
      }else if(rig.joints[site.joint].path.includes(joint))arm.subVectors(site.center,origin)
      return arm.crossVectors(vector,arm)
    })
    cache.set(site,result)
    return result
  }
  function row(a,b,normal,error,weight=1){
    const u=velocity(a),v=velocity(b)
    rows.push({error,weight,col:u.map((x,k)=>normal.dot(x)-normal.dot(v[k]))})
  }
  for(const [i,goal] of tasks.goals){
    const a=sites[i]
    if(a===base)continue
    for(const [k,axis] of axes.entries()){
      if(goal[axis]==null)continue
      const delta=k===1?height(a)-height(base):a.center[axis]-base.center[axis]
      row(a,base,basis[k],goal[axis]-ref[axis]-delta,k===1?goal.vertical??1:goal.weight??1)
    }
  }
  // Prevent another limb from becoming a lower, unintended support.
  for(const [i,s] of sites.entries()){
    if(tasks.goals.has(i))continue
    const gap=height(s)-height(base)
    const min=tasks.clearance.get(i)??0
    if(gap<min)row(s,base,up,min-gap)
  }
  let target=tasks.com
  if(!target){
    const low=sites.filter((_,i)=>tasks.support.has(i)).map(s=>({...s,v:com.clone().sub(s.center)}))
    // Use all intended supports, even before the height constraints converge.
    for(const s of low)s.v.y=-s.r
    const projected=pressure(low,up)
    if(projected.error>.019){
      target=com.clone().sub(base.center).add(ref)
      for(const [s,w] of projected.weights)target.addScaledVector(s.offset,-w*(1-.018/projected.error))
    }
  }
  if(target)for(const k of [0,2]){
    const axis=axes[k]
    row(com,base,basis[k],target[axis]-ref[axis]-com[axis]+base.center[axis],.5)
  }
  for(const {a,b,normal,gap} of constraints(state)){
    const margin=tasks.margin??.0005
    if(gap<margin)row(a,b,normal,margin-gap,3)
  }
  if(rows.every(r=>Math.abs(r.error)<.00025))return
  const changes=solve(rows,vars,.0007)
  const out={...angles}
  for(const [k,{id,axis}] of vars.entries()){
    if(!changes[k])continue
    if(out[id]===angles[id])out[id]={...angles[id]}
    out[id][axis]=(angles[id]?.[axis]||0)+radToDeg(changes[k])
  }
  return out
}

export function plant(rig,angles,tasks,kg,load){
  let state=rig.solve(angles),safe
  for(let i=0;i<14;i++){
    const next=corrections(rig,angles,state,tasks,kg,load)
    if(!next)break
    if(!collision(state))safe=angles
    angles=next
    state=rig.solve(angles)
  }
  return collision(state)?safe:angles
}
