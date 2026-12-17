import {Bone,Matrix4,Skeleton,MathUtils} from 'three'
import {vec} from './pose.js'
import {footRegion} from './foot-model.js'

// Extra skinning transforms follow the same joint pivots as the simulator.
// Keep the original attributes for all other modes and for contact sampling.
export function footSkin(meta,bones,meshes,surfaces){
  const rest=Object.fromEntries(meta.joints.map(j=>[j.name,vec(j.position)]))
  const extra=[],geometry=[],targets=[]
  const add=(name,parent,position)=>{
    const bone=new Bone()
    bone.name=name
    bones[name]=bone
    rest[name]=position
    bone.position.copy(position).sub(rest[parent])
    bones[parent].add(bone)
    extra.push(bone)
  }
  for(const s of ['r','l']){
    const sign=s==='l'?1:-1,foot='foot_'+s,toes='toes_'+s,mid='arch_'+s
    const axis=meta.joints.find(j=>j.name===toes).dof.extension
    add(mid,foot,rest[foot].clone().add(vec([.021*sign,-.028,.042])))
    add('hallux_'+s,mid,rest[toes].clone().addScaledVector(vec(axis),.025*sign))
    bones[mid].add(bones[toes])
    bones[toes].position.copy(rest[toes]).sub(rest[mid])
  }
  const skeletons=new Map()
  for(const mesh of Object.values(meshes)){
    const old=mesh.skeleton
    if(!skeletons.has(old)){
      const inverse=extra.map(b=>new Matrix4().makeTranslation(rest[b.name].clone().negate()))
      skeletons.set(old,new Skeleton([...old.bones,...extra],[...old.boneInverses,...inverse]))
    }
    mesh.skeleton=skeletons.get(old)
    const g=mesh.geometry,{position,skinWeight,skinIndex}=g.attributes
    geometry.push({g,skinWeight,skinIndex})
    const mapping=old.bones.map(b=>{
      if(!/^(foot|toes)_/.test(b.name))return null
      const arch=b.name.startsWith('foot')
      const child=bones[(arch?'arch_':'hallux_')+b.name.at(-1)]
      return {id:b.name,arch,index:mesh.skeleton.bones.indexOf(child)}
    })
    for(let i=0;i<position.count;i++){
      const entries=[]
      for(let j=0;j<4;j++){
        const w=skinWeight.getComponent(i,j)
        if(!w)continue
        const index=skinIndex.getComponent(i,j),m=mapping[index]
        if(m){
          const local=vec([position.getX(i),position.getY(i),position.getZ(i)]).sub(rest[m.id])
          const width=m.arch?.021:.004
          const share=MathUtils.smoothstep(footRegion(m.id,local.toArray()),-width,width)
          if(share>0)entries.push({j,w,index,...m,share})
        }
      }
      if(entries.length)targets.push({i,entries,skinIndex,skinWeight,g})
    }
  }
  for(const {id,depth,skin} of surfaces)depth.skeleton=skin.skeleton=meshes[id].skeleton
  let last=''
  return state=>{
    const arch=!!state.q.arch_l,big=!!state.q.hallux_l,key=arch+'-'+big
    if(key===last)return
    last=key
    for(const bone of extra)if(!state.q[bone.name])bone.quaternion.identity()
    for(const {g,skinWeight,skinIndex} of geometry){
      g.setAttribute('skinWeight',arch||big?skinWeight.clone():skinWeight)
      g.setAttribute('skinIndex',arch||big?skinIndex.clone():skinIndex)
    }
    if(!arch&&!big)return
    for(const {i,entries,skinIndex,skinWeight,g} of targets){
      const weights=[]
      for(let j=0;j<4;j++){
        const w=skinWeight.getComponent(i,j),index=skinIndex.getComponent(i,j)
        if(!w)continue
        const m=entries.find(e=>e.j===j)
        const a=m&&(m.arch?arch:big)?m.share:0
        if(a)weights.push([m.index,w*a])
        if(a<1)weights.push([index,w*(1-a)])
      }
      weights.sort((a,b)=>b[1]-a[1])
      const total=weights.slice(0,4).reduce((s,w)=>s+w[1],0)
      for(let j=0;j<4;j++){
        g.attributes.skinIndex.setComponent(i,j,weights[j]?.[0]??0)
        g.attributes.skinWeight.setComponent(i,j,(weights[j]?.[1]??0)/total)
      }
    }
  }
}
