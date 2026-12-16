import {Vector3,Quaternion,Euler,MathUtils} from 'three'
import {massDistribution} from './mechanics.js'
import {collision,constraints} from './collision.js'

const {clamp,degToRad,radToDeg}=MathUtils
// Choose a support set by trading distance to the pressure polygon against
// how far a hand, knee or foot would have to move to touch down.
function target(points,com,bridge){
  const low=points.map(p=>p.center.y-p.r)
  const floor=Math.min(...low)
  const active=low.map((y,i)=>({i,h:y-floor,x:points[i].center.x-com.x,z:points[i].center.z-com.z})).sort((a,b)=>a.h-b.h)
  if(bridge instanceof Map){
    const parts=active.filter(s=>bridge.has(s.i)).map(s=>[s,bridge.get(s.i)])
    const x=parts.reduce((v,[s,w])=>v+w*s.x,0)
    const z=parts.reduce((v,[s,w])=>v+w*s.z,0)
    return {parts,x,z,base:active[0],score:x*x+z*z}
  }
  let score=Infinity,best
  function consider(s,parts,x,z){
    if(s>=score)return
    score=s
    best={parts,x,z,base:active[0]}
  }
  for(let i=0;i<active.length;i++){
    const a=active[i],gap=a.h*a.h*(bridge?.04:1)
    if(gap>score)break
    consider(gap+a.x*a.x+a.z*a.z,[[a,1]],a.x,a.z)
    for(let j=0;j<i;j++){
      const b=active[j],dx=b.x-a.x,dz=b.z-a.z
      const t=-(a.x*dx+a.z*dz)/(dx*dx+dz*dz)
      if(t>0&&t<1){
        const x=a.x+dx*t,z=a.z+dz*t
        consider(gap+x*x+z*z,[[a,1-t],[b,t]],x,z)
      }
      if(gap>=score)continue
      for(let k=0;k<j;k++){
        const c=active[k],vx=c.x-a.x,vz=c.z-a.z,det=dx*vz-dz*vx
        if(Math.abs(det)<1e-8)continue
        const u=(a.z*vx-a.x*vz)/det,v=(dz*a.x-dx*a.z)/det
        if(u>0&&v>0&&u+v<1)consider(gap,[[a,1-u-v],[b,u],[c,v]],0,0)
      }
    }
  }
  return {...best,score}
}

const chains=['thigh','shin','foot','upper_arm','forearm','hand'].flatMap(part=>[part+'_l',part+'_r'])
const axes=[new Vector3(1,0,0),new Vector3(0,0,1)]

// Damped least squares step. Each Jacobian column is the velocity of the
// mass center and the chosen contacts for a unit joint rotation.
function step(rig,angles,state,distribution,goal,barriers){
  const {masses,total}=distribution
  const {parts,base,x,z}=goal
  const sites=state.landmarks
  const vars=[]
  const lift=parts.filter(([s])=>s.i!==base.i)
  const residual=[x,z,...lift.map(([s])=>s.h),...barriers.map(r=>Math.min(0,r.gap-.003))]
  const {p,world}=state
  for(const id of ['root','spine',...chains]){
    const joint=id==='spine'?'spine_03':id
    const origin=p[joint]
    const below=j=>rig.joints[j].path.split('/').includes(joint)
    const arm=new Vector3()
    let moved=0
    for(const [s,w] of parts)if(below(sites[s.i].joint)){
      arm.addScaledVector(sites[s.i].center,w)
      moved+=w
    }
    for(const m of masses)if(below(m.joint)){
      arm.addScaledVector(m.at,-m.kg/total)
      moved-=m.kg/total
    }
    arm.addScaledVector(origin,-moved)
    const levels=lift.map(([s])=>{
      const d=new Vector3()
      for(const [i,sign] of [[s.i,1],[base.i,-1]])if(below(sites[i].joint))
        d.addScaledVector(sites[i].center.clone().sub(origin),sign)
      return d
    })
    const normals=barriers.map(({a,b,normal})=>{
      const g=new Vector3()
      if(below(a.joint))g.add(a.center.clone().sub(origin).cross(normal))
      if(below(b.joint))g.sub(b.center.clone().sub(origin).cross(normal))
      return g
    })
    const limits=id==='root'?null:rig.ranges(id)
    const q=world[rig.joints[joint].parent]?.clone()||new Quaternion()
    for(const [axis,dir] of Object.entries(id==='root'?axes:rig.joints[joint].dof)){
      if(axis==='rotation'||axis==='horizontal'||axis==='deviation')continue
      const vector=id==='root'?dir:new Vector3(...dir).applyQuaternion(q)
      const d=new Vector3().crossVectors(vector,arm)
      const column=[d.x,d.z,...levels.map(l=>vector.z*l.x-vector.x*l.z),...normals.map(n=>n.dot(vector))]
      const weight=id==='root' ? .35 : id==='spine' ? .55 : 1
      vars.push({id,axis,limits,column,weight})
      if(id!=='root')q.multiply(new Quaternion().setFromAxisAngle(new Vector3(...dir),degToRad(angles[id]?.[axis]||0)))
    }
  }
  // Solve the small system (J W Jᵀ + damping) y = -error.
  const matrix=residual.map((v,i)=>[...residual.map((_,j)=>vars.reduce((sum,c)=>sum+c.weight*c.column[i]*c.column[j],i===j ? .001 : 0)),-v])
  for(let i=0;i<matrix.length;i++){
    const row=matrix[i],d=row[i]
    for(let j=i;j<row.length;j++)row[j]/=d
    for(const other of matrix)if(other!==row){
      const f=other[i]
      for(let j=i;j<row.length;j++)other[j]-=f*row[j]
    }
  }
  const out={...angles},rotation=state.q.root.clone()
  for(const {id,axis,limits,column,weight} of vars){
    const delta=clamp(weight*column.reduce((sum,x,i)=>sum+x*matrix[i].at(-1),0),-.22,.22)
    if(id==='root')rotation.premultiply(new Quaternion().setFromAxisAngle(axes[axis],delta))
    else{
      if(out[id]===angles[id])out[id]={...angles[id]}
      out[id][axis]=clamp((angles[id]?.[axis]||0)+radToDeg(delta),...limits[axis])
    }
  }
  const e=new Euler().setFromQuaternion(rotation,'XZY')
  out.root={flexion:radToDeg(e.x),rotation:radToDeg(e.y),side_bend:-radToDeg(e.z)}
  return out
}

export function fit(rig,angles,kg,load,bridge=false){
  let state=rig.solve(angles)
  let valid=collision(state)?null:angles
  for(let i=0;i<(bridge?12:7);i++){
    const distribution=massDistribution(rig,state,kg,load)
    const goal=target(state.landmarks,distribution.com,i<8?bridge:false)
    const barriers=constraints(state)
    if(!barriers.some(b=>b.gap<0))valid=angles
    if(goal.score<.00018&&goal.parts.every(([s])=>s.h<.018)&&valid===angles)break
    const next=step(rig,angles,state,distribution,goal,barriers)
    const moved=rig.solve(next)

    angles=next
    state=moved
  }
  return collision(state)?valid:angles
}
