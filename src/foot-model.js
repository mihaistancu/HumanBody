import {upperPaths} from './upper-paths.js'
import {createRig,vec} from './pose.js'

// Coordinates in the asset's neutral frame, in metres. The midfoot axis
// crosses the raised part of the arch. The hallux pivot lies on the
// existing oblique toe line. Both are reduced-order approximations.
export function footRegion(id,local){
  const sign=id.endsWith('_l')?1:-1
  const [x,,z]=local
  return id.startsWith('foot_')?.47*sign*x+.88*z-.047:
    -.83*sign*x+.55*z-.012
}
export const archStiffness=480
export function splitFeet(rig,hulls,{arch=true,hallux=true,pad=0,stiffness=archStiffness,bilateral=false,deepNeck=false,fingerPaths=false,segmentBack=false,kneeWrap=false}={}){
  if(!Number.isFinite(pad)||pad<0||pad>.005)throw Error('Invalid toe pad thickness')
  if(arch&&(!Number.isFinite(stiffness)||stiffness<=0))throw Error('Invalid arch stiffness')
  if(!arch&&!hallux)return {rig,hulls}
  const meta=structuredClone(rig.meta),parts={...hulls}
  if(kneeWrap)meta.kneeWrap=kneeWrap
  for(const s of ['r','l']){
    const foot='foot_'+s,toes='toes_'+s,mid='arch_'+s,big='hallux_'+s
    const base=meta.joints.find(j=>j.name===foot),toe=meta.joints.find(j=>j.name===toes)
    const sign=s==='l'?1:-1
    const offset=[.021*sign,-.028,.042]
    const axis=toe.dof.extension
    const pivot=axis.map(v=>v*.025*sign)
    function add(name,parent,origin,delta,direction,limit){
      const joint={name,parent,position:vec(origin.position).add(vec(delta)).toArray(),
        dof:{extension:direction},limits:{extension:{limit}}}
      meta.joints.splice(meta.joints.indexOf(toe),0,joint)
      // Partition the original convex contact samples in the rest frame.
      const here=[],there=[]
      for(const row of hulls[origin.name]){
        const v=row.split(' ').map(Number)
        if(footRegion(origin.name,v)>0)there.push(vec(v).sub(vec(delta)).toArray().join(' '))
        else here.push(row)
      }
      if(Math.min(here.length,there.length)<4)throw Error('Insufficient foot contact samples')
      parts[origin.name]=here
      if(name===big&&pad>0){
        const lower=there.map(row=>row.split(' ').map(Number)).filter(v=>v[1]<-.006)
        for(const [x,y,z] of lower)there.push([x,y-pad,z].join(' '))
      }
      parts[name]=there
    }
    if(arch){
      add(mid,foot,base,offset,[-.88,0,.47*sign],[-9,12])
      meta.joints.find(j=>j.name===mid).stiffness=stiffness
      toe.parent=mid
    }
    if(hallux)add(big,toe.parent,toe,pivot,axis,[-28,65])
    for(const st of meta.structures)for(const p of st.attachments??[]){
      if(arch&&p.joint===foot&&footRegion(foot,p.offset)>0){
        p.joint=mid;p.offset=vec(p.offset).sub(vec(offset)).toArray()
      }
      if(hallux&&p.joint===toes&&/hallucis/i.test(st.names.en)){
        p.joint=big;p.offset=vec(p.offset).sub(vec(pivot)).toArray()
      }
    }
  }
  // The mesh samples on the two sides can differ. Use the same
  // convex envelope of the original and reflected samples bilaterally.
  if(bilateral){
    const reflect=row=>{
      const [x,y,z]=row.split(' ').map(Number)
      return [-x,y,z].join(' ')
    }
    const original={...parts}
    for(const [id,rows] of Object.entries(original)){
      const opposite=id.replace(/_([lr])$/,(_,s)=>s==='l'?'_r':'_l')
      if(original[opposite])parts[id]=[...new Set([...rows,...original[opposite].map(reflect)])]
    }
  }
  if(deepNeck||fingerPaths||segmentBack)upperPaths(meta,{deepNeck,fingerPaths,segmentBack})
  return {rig:createRig(meta),hulls:parts}
}

// Keep old feedback channels aligned after insertion of new joint axes.
// The arch is spring-supported. Both toe groups share the original toe
// feedback budget but sense their own angle and have separate tendons.
export function footNetwork(net,axes,toeDrive=0){
  if(!axes||axes.length===net.units.length)return net
  let old=0
  const units=axes.map(({id})=>{
    if(id.startsWith('arch_'))return [0,0,0,0,0,0,[],[]]
    const big=id.startsWith('hallux_')
    const unit=net.units[big?old:old++]
    if(!big&&!(id.startsWith('toes_')&&axes.some(a=>a.id==='hallux_'+id.at(-1))))return unit
    const share=big?.38:.62
    const gains=unit.slice(0,6).map(v=>v*share)
    if(id==='hallux_l')gains[0]-=toeDrive
    return [...gains,[],[]]
  })
  if(old!==net.units.length||!net.resolveSupport)throw Error('Incompatible foot controller')
  return {...net,units}
}
