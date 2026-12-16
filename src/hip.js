import {Vector3,Triangle,MathUtils} from 'three'

// Find the attachment patch on the subdivided muscle and the closest
// triangle on its own bone. Carry the patch with that triangle, tapering
// back to the original skinning over the surrounding 18 mm.
export function fitHipAttachments(muscles,bones,meta){
  const joints=new Map(meta.joints.map((j,i)=>[j.name,i]))
  const structures=new Map(meta.structures.map(s=>[s.cell,s]))
  const field=(g,i)=>structures.get(Math.floor(g.attributes.uv.getX(i)*meta.palette.cells))
  const triangles=new Map()
  const idx=bones.index.array
  for(let i=0;i<idx.length;i+=3){
    const id=field(bones,idx[i])?.id
    if(!/^(hip_bone|femur)_/.test(id))continue
    if(!triangles.has(id))triangles.set(id,[])
    triangles.get(id).push(i)
  }
  const {position,skinWeight,skinIndex}=muscles.attributes
  const patches=new Map()
  for(let i=0;i<position.count;i++){
    const s=field(muscles,i)
    if(!/^(gluteus_maximus|biceps_femoris_long|semitendinosus|semimembranosus)_/.test(s?.id))continue
    if(!patches.has(s))patches.set(s,[])
    patches.get(s).push(i)
  }
  const point=i=>new Vector3().fromBufferAttribute(position,i)
  const tri=new Triangle(),q=new Vector3()
  for(const [s,vertices] of patches)for(const {joint,offset} of s.attachments){
    if(joint!=='pelvis'&&!joint.startsWith('thigh_'))continue
    const name=(joint==='pelvis'?'hip_bone_':'femur_')+s.id.at(-1)
    const goal=new Vector3(...meta.joints[joints.get(joint)].position).add(new Vector3(...offset))
    let origin,dist=.009
    for(const i of vertices){
      const p=point(i),d=p.distanceTo(goal)
      if(d<dist){dist=d;origin=p}
    }
    if(!origin)continue
    let shift
    dist=.008
    for(const k of triangles.get(name)){
      tri.setFromAttributeAndIndices(bones.attributes.position,idx[k],idx[k+1],idx[k+2])
      tri.closestPointToPoint(origin,q)
      const d=q.distanceTo(origin)
      if(d>=dist)continue
      dist=d
      shift=q.clone().sub(origin)
    }
    if(!shift)continue
    const j=joints.get(joint)
    for(const i of vertices){
      const p=point(i),t=1-MathUtils.smoothstep(p.distanceTo(origin),.002,.018)
      if(!t)continue
      p.addScaledVector(shift,t)
      position.setXYZ(i,p.x,p.y,p.z)
      const weights=new Map([[j,t]])
      for(let k=0;k<4;k++){
        const bone=skinIndex.getComponent(i,k)
        weights.set(bone,(weights.get(bone)||0)+(1-t)*skinWeight.getComponent(i,k))
      }
      const top=[...weights].sort((a,b)=>b[1]-a[1]).slice(0,4)
      const total=top.reduce((sum,v)=>sum+v[1],0)
      for(let k=0;k<4;k++){
        skinIndex.setComponent(i,k,top[k]?.[0]??0)
        skinWeight.setComponent(i,k,(top[k]?.[1]??0)/total)
      }
    }
  }
  muscles.computeVertexNormals()
}
