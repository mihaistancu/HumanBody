import {Vector3,Quaternion,Euler,MathUtils} from 'three'
import {supportLoads} from './contact.js'
import {massDistribution} from './mechanics.js'

const up=new Vector3(0,1,0)
const slack=.021 // compliance of the approximate surface landmarks, in metres

// Project the center of mass onto the convex hull of the lowest contact
// patches. One point, an edge or a triangle suffices on a horizontal floor.
export function pressure(points,normal){
  let depth=-Infinity
  for(const p of points)depth=Math.max(depth,p.v.dot(normal)+p.r)
  const low=[]
  for(const p of points){
    const d=p.v.dot(normal)
    if(d+p.r>=depth-slack){
      const offset=p.v.clone().addScaledVector(normal,-d)
      low.push({...p,offset})
    }
  }
  let best=Infinity,weights
  const keep=(error,parts)=>{
    if(error<best){best=error;weights=parts}
  }
  for(const [i,a] of low.entries()){
    const x=a.offset
    keep(x.lengthSq(),[[a,1]])
    for(let j=0;j<i;j++){
      const b=low[j],u=b.offset.clone().sub(x)
      const t=-x.dot(u)/u.lengthSq()
      if(t>0&&t<1)keep(x.clone().addScaledVector(u,t).lengthSq(),[[a,1-t],[b,t]])
      for(let k=0;k<j;k++){
        const c=low[k],v=c.offset.clone().sub(x)
        const cross=new Vector3().crossVectors(u,v).dot(normal)
        if(Math.abs(cross)<1e-10)continue
        const s=new Vector3().crossVectors(v,x).dot(normal)/cross
        const q=new Vector3().crossVectors(x,u).dot(normal)/cross
        if(s>=0&&q>=0&&s+q<=1)return {error:0,weights:[[a,1-s-q],[b,s],[c,q]]}
      }
    }
  }
  return {error:Math.sqrt(best),weights}
}

// A rigid change of lean preserves every joint and self-collision clearance.
// Construct upright directions from a single pivot, a shared edge or a
// supporting plane. Offsets account for round knees, hips and other joints.
function supportingNormal(points){
  let best=-2,normal
  function test(n){
    if(n.y<=best||n.lengthSq()<.99)return
    if(pressure(points,n).error<.044){best=n.y;normal=n.clone()}
  }
  for(const [i,a] of points.entries()){
    test(a.v.clone().normalize())
    for(let j=0;j<i;j++){
      const b=points[j],u=b.v.clone().sub(a.v)
      const l=u.length()
      if(l<1e-7)continue
      u.divideScalar(l)
      const x=(a.r-b.r)/l
      if(Math.abs(x)>1)continue
      const r=Math.sqrt(1-x*x)
      const pivot=a.v.clone().projectOnPlane(u).setLength(r).addScaledVector(u,x)
      test(pivot)
      test(up.clone().projectOnPlane(u).setLength(r).addScaledVector(u,x))
      for(let k=0;k<j;k++){
        const c=points[k],v=c.v.clone().sub(a.v),along=v.dot(u)
        v.addScaledVector(u,-along)
        const length=v.length()
        if(length<1e-7)continue
        const y=(a.r-c.r-x*along)/length
        if(Math.abs(y)>r)continue
        v.divideScalar(length)
        const z=Math.sqrt(r*r-y*y)
        const w=new Vector3().crossVectors(u,v)
        const base=u.clone().multiplyScalar(x).addScaledVector(v,y)
        if(base.y+Math.abs(w.y*z)<=best)continue
        test(base.clone().addScaledVector(w,z))
        test(base.addScaledVector(w,-z))
      }
    }
  }
  return normal
}

export function balance(rig,angles,kg=70,load=0){
  let state=rig.solve(angles)
  const {com}=massDistribution(rig,state,kg,load)
  const points=state.landmarks.map((site,i)=>({...site,i,v:com.clone().sub(site.center)}))
  const initial=pressure(points,up)
  let n=up
  if(initial.error>.044)n=supportingNormal(points)
  if(!n)return null
  if(n!==up){
    const root=new Quaternion().setFromUnitVectors(n,up).multiply(state.q.root)
    const e=new Euler().setFromQuaternion(root,'XZY'),deg=MathUtils.radToDeg
    angles={...angles,root:{flexion:deg(e.x),rotation:deg(e.y),side_bend:-deg(e.z)}}
    state=rig.solve(angles)
  }
  const support=n===up?initial:pressure(points,n)
  return {angles,state,support,lean:Math.acos(Math.min(1,n.y))}
}

// Share pressure over the whole contact patch. A triangle alone can put
// nearly all the weight on one heel even in a symmetric standing pose.
// Solve minimum squared pressure subject to the two moment constraints,
// dropping contacts that would need a downward (tensile) floor reaction.
function reactions(state,com,support){
  const floor=Math.min(...state.landmarks.map(s=>s.center.y-s.r))
  const low=state.landmarks.filter(s=>s.center.y-s.r-floor<=slack+1e-8)
  const target=new Vector3()
  for(const [s,w] of support.weights)target.addScaledVector(state.landmarks[s.i].center,w)
  // A flat palm and its fingertips form a single pressure patch. Start
  // with the palm center, keeping the fingertips available if the load
  // cannot balance there (for example during a forward weight shift).
  const palms=new Set(low.filter(s=>s.name.startsWith('palm')&&s.r===0).map(s=>s.joint))
  const patch=low.filter(s=>!s.name.startsWith('fingers')||!palms.has(s.joint))
  let retry=patch.length!==low.length
  let active=patch,weights=support.weights.map(([s,w])=>[state.landmarks[s.i],w])
  while(active.length){
    const mean=new Vector3()
    for(const s of active)mean.add(s.center)
    mean.divideScalar(active.length)
    let xx=1e-10,zz=1e-10,xz=0
    for(const s of active){
      const x=s.center.x-mean.x,z=s.center.z-mean.z
      xx+=x*x;zz+=z*z;xz+=x*z
    }
    const det=xx*zz-xz*xz
    const u=((target.x-mean.x)*zz-(target.z-mean.z)*xz)/det
    const v=((target.z-mean.z)*xx-(target.x-mean.x)*xz)/det
    const trial=active.map(s=>[s,1/active.length+u*(s.center.x-mean.x)+v*(s.center.z-mean.z)])
    const [remove,worst]=trial.reduce((a,b)=>a[1]<b[1]?a:b)
    if(worst>=0){
      const check=new Vector3()
      for(const [s,w] of trial)check.addScaledVector(s.center,w)
      if(Math.hypot(check.x-target.x,check.z-target.z)<1e-6){
        weights=trial
        break
      }
      if(!retry)break
      active=low
      retry=false
      continue
    }
    active=active.filter(s=>s!==remove)
  }
  const center=new Vector3(),groups=new Map()
  for(const [s,w] of weights){
    if(w<1e-9)continue
    center.addScaledVector(s.center,w)
    let g=groups.get(s.joint)
    if(!g){
      g={name:s.name,joint:s.joint,at:new Vector3(),weight:0}
      groups.set(s.joint,g)
    }
    g.at.addScaledVector(s.center,w)
    g.weight+=w
    if(s.name.startsWith('palm'))g.name=s.name
  }
  // The remaining offset is inside the finite pressure patch.
  const shift=com.clone().sub(center)
  const sites=[...groups.values()]
  for(const g of sites)g.at.divideScalar(g.weight).add(shift).setY(floor)
  state.floor=floor
  state.near=sites
  state.bearing=sites
  return sites
}

export function grounded(rig,angles,kg,load){
  const b=balance(rig,angles,kg,load)
  if(!b)return null
  const {state}=b
  const {com,masses,total}=massDistribution(rig,state,kg,load)
  const low=state.near
  const sites=reactions(state,com,b.support)
  // Prefer broad, distributed support for a reclining trunk. Local support
  // under the resting limbs avoids requiring a sustained leg lift at rest.
  if(low.some(s=>s.name==='chest')&&low.some(s=>s.name==='seat'||s.name==='waist')){
    const result=supportLoads(low,masses,total,com,state.floor)
    if(!result.unbalanced&&result.contacts.every((c,i)=>Math.hypot(c.x-low[i].at.x,c.z-low[i].at.z)<=.044)){
      state.near=state.bearing=low.map((s,i)=>({...s,weight:result.weights[i],at:result.contacts[i]})).filter(s=>s.weight>0)
    }
  }
  // With two flat soles, prefer pressure near the midfoot before rolling
  // out to an edge. Both heel and forefoot must be near the ground.
  if(sites.length===2&&sites.every(s=>s.name.startsWith('foot_'))&&
     state.feet.flat().every(v=>v.y-state.floor<slack)){
    const [l,r]=state.feet.map(([a,b])=>a.clone().lerp(b,.43).setY(state.floor))
    const span=l.clone().sub(r),delta=com.clone().setY(state.floor).sub(r)
    const left=MathUtils.clamp(delta.dot(span)/(span.lengthSq()||1),0,1)
    const shift=delta.addScaledVector(span,-left)
    if(shift.length()<=.044){
      sites[0].at=l.add(shift)
      sites[1].at=r.add(shift)
      sites[0].weight=left
      sites[1].weight=1-left
    }
  }
  return b
}
