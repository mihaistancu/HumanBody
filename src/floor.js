import {Vector3} from 'three'

// Cache the extreme vertices on each bone in 26 directions. Evaluate their
// original skin weights at runtime, including around bent wrists and toes.
// This is independent of which tissue layers the user temporarily hides.
export function surfaceHeight(meta,geometries){
  const directions=[]
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)
    if(x||y||z)directions.push([x,y,z])
  const joints=meta.joints
  const samples=[]
  for(const geometry of geometries){
    const {position,skinWeight,skinIndex}=geometry.attributes
    const count=directions.length
    const far=new Float32Array(count*joints.length).fill(-Infinity)
    const indices=new Int32Array(far.length).fill(-1)
    for(let i=0;i<position.count;i++){
      const base=skinIndex.getX(i)*count
      const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
      for(let j=0;j<count;j++){
        const d=directions[j],v=d[0]*x+d[1]*y+d[2]*z
        if(v>far[base+j]){far[base+j]=v;indices[base+j]=i}
      }
    }
    for(const i of new Set(indices)){
      if(i<0)continue
      const influences=[]
      for(let k=0;k<4;k++){
        const weight=skinWeight.getComponent(i,k)
        if(!weight)continue
        const joint=skinIndex.getComponent(i,k),rest=joints[joint].position
        influences.push({joint,weight,offset:new Vector3(position.getX(i)-rest[0],position.getY(i)-rest[1],position.getZ(i)-rest[2])})
      }
      samples.push(influences)
    }
  }
  const axes=joints.map(()=>new Vector3()),inverse=joints.map(()=>0)
  return ({world,p})=>{
    for(const [i,{name}] of joints.entries()){
      const {x,y,z,w}=world[name]
      axes[i].set(2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w))
      inverse[i]=p[name].y
    }
    let lowest=Infinity
    for(const influences of samples){
      let y=0
      for(const {joint,weight,offset} of influences)y+=weight*(inverse[joint]+axes[joint].dot(offset))
      lowest=Math.min(lowest,y)
    }
    return lowest
  }
}

// Playback supplies absolute positions from the contact planner. Manual
// edits use the strongest existing pivot, independent of frame rate.
export function placement(){
  let last,location=new Vector3()
  return (state,lowest,moving,position)=>{
    if(position)location.copy(position)
    else if(moving&&last){
      const {joint,local,at}=last
      const now=local.clone().applyQuaternion(state.world[joint]).add(state.p[joint])
      location.add(at.clone().sub(now))
    }else if(!moving)location.set(-state.p.pelvis.x,0,-state.p.pelvis.z)
    location.y=-lowest
    const site=state.near.reduce((a,b)=>a.weight>=b.weight?a:b)
    const {joint,at}=site
    last={joint,at:at.clone(),local:at.clone().sub(state.p[joint]).applyQuaternion(state.world[joint].clone().invert())}
    return location.clone()
  }
}
