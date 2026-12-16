import {BufferGeometry,BufferAttribute,MathUtils} from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {refine} from './smooth.js'

// Each triangle belongs to one palette cell. Split whole structures, so the
// extra subdivision can't introduce a seam where it meets the regular mesh.
function subset(source,indices){
  const geometry=new BufferGeometry()
  const vertices=[...new Set(indices)]
  const map=new Uint32Array(source.attributes.position.count)
  vertices.forEach((v,i)=>map[v]=i)
  geometry.setIndex(indices.map(v=>map[v]))
  for(const [name,attr] of Object.entries(source.attributes)){
    const size=attr.itemSize
    const values=new attr.array.constructor(vertices.length*size)
    vertices.forEach((v,i)=>{
      for(let k=0;k<size;k++)values[i*size+k]=attr.array[v*size+k]
    })
    geometry.setAttribute(name,new BufferAttribute(values,size))
  }
  return geometry
}

// Round narrow ends without flattening the thin muscle sheets. Spread a small
// normal offset across adjacent vertices, then relax the expanded surface.
function roundTips(surface,contact){
  const {position,normal}=surface.attributes
  const indices=surface.index.array
  const points=position.array
  const sums=new Float32Array(points.length)
  const count=new Uint16Array(position.count)
  for(const i of indices)count[i]++
  for(let pass=0;pass<10;pass++){
    if(pass===6){
      surface.computeVertexNormals()
      for(let i=0;i<points.length;i++)points[i]+=normal.array[i]*contact[Math.floor(i/3)]*.0021
    }
    sums.fill(0)
    for(let i=0;i<indices.length;i+=3){
      const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2]
      for(let j=0;j<3;j++){
        sums[a+j]+=points[b+j]+points[c+j]
        sums[b+j]+=points[c+j]+points[a+j]
        sums[c+j]+=points[a+j]+points[b+j]
      }
    }
    for(let i=0;i<points.length;i++){
      const v=Math.floor(i/3)
      points[i]+=.45*contact[v]*(sums[i]/(2*count[v])-points[i])
    }
  }
}

// Fit the slips to the outside of the rib cage in bind space. Carry the nearby
// rib weights along with the contact so the fit survives bending and twisting.
export function fitRibMuscles(muscles,bones,meta){
  const cells=pattern=>new Set(meta.structures.filter(s=>pattern.test(s.id)).map(s=>s.cell))
  const ribs=cells(/^ribs_[lr]$/)
  const wrap=cells(/^(external_oblique|erector_spinae)_[lr]$/)
  const cell=(g,i)=>Math.floor(g.attributes.uv.getX(i)*meta.palette.cells)
  const selected=[],rest=[]
  for(const i of muscles.index.array)(wrap.has(cell(muscles,i))?selected:rest).push(i)
  if(!selected.length)return muscles
  const surface=subset(muscles,selected)
  const {position,skinWeight,skinIndex}=surface.attributes
  // This rig has a long, forked spur on both external obliques. Ease its
  // tip back along the slip before fitting. The centre and radius are in
  // bind-space metres, mirrored across the midline for the opposite side.
  const obliques=cells(/^external_oblique_[lr]$/)
  for(let i=0;i<position.count;i++){
    if(!obliques.has(cell(surface,i)))continue
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
    const distance=Math.hypot(1.6*(Math.abs(x)-.118),y-1.111,1.3*(z-.057))
    const tip=1-MathUtils.smoothstep(distance,0,.032)
    position.setXYZ(i,x+Math.sign(x)*.006*tip,y-.019*tip,z+.009*tip)
  }
  const bone=bones.attributes
  const contacts=new Float32Array(position.count)
  const envelope=new Float32Array(position.count)
  // Index samples by height to limit the neighbourhood search.
  const bands=new Map()
  const reach=.024
  const band=y=>Math.floor(y/reach)
  for(let i=0;i<bone.position.count;i++){
    if(!ribs.has(cell(bones,i)))continue
    const h=band(bone.position.getY(i))
    for(let b=h-1;b<=h+1;b++){
      if(!bands.has(b))bands.set(b,[])
      bands.get(b).push(i)
    }
  }
  const weights=new Float64Array(meta.joints.length)
  const used=[]
  function add(attrs,i,scale){
    for(let k=0;k<4;k++){
      const w=attrs.skinWeight.getComponent(i,k)*scale
      if(!w)continue
      const j=attrs.skinIndex.getComponent(i,k)
      if(!weights[j])used.push(j)
      weights[j]+=w
    }
  }
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
    const samples=bands.get(band(y))
    if(!samples)continue
    // Radial direction around this rig's chest axis (coordinates in metres).
    const radius=Math.hypot(x,z-.115)
    const nx=x/radius,nz=(z-.115)/radius
    let nearest=Infinity,depth=-Infinity,total=0
    for(const j of samples){
      const dy=bone.position.getY(j)-y
      if(Math.abs(dy)>reach)continue
      const dx=bone.position.getX(j)-x,dz=bone.position.getZ(j)-z
      const d2=dx*dx+dy*dy+dz*dz
      if(d2>reach**2)continue
      // Approximate the local outer envelope with overlapping rounded caps.
      const outward=dx*nx+dz*nz
      depth=Math.max(depth,outward-(d2-outward*outward)/.024)
      nearest=Math.min(nearest,d2)
      const w=Math.exp(-d2/(2*.008**2))
      add(bone,j,w)
      total+=w
    }
    if(!total)continue
    const contact=1-MathUtils.smoothstep(Math.sqrt(nearest),.009,.022)
    contacts[i]=contact
    envelope[i]=radius+depth
    for(const j of used)weights[j]*=contact/total
    if(!contact){used.length=0;continue}
    add(surface.attributes,i,1-contact)
    used.sort((a,b)=>weights[b]-weights[a])
    let sum=0
    for(let k=0;k<Math.min(4,used.length);k++)sum+=weights[used[k]]
    for(let k=0;k<4;k++){
      skinIndex.setComponent(i,k,used[k]??0)
      skinWeight.setComponent(i,k,k<used.length?weights[used[k]]/sum:0)
    }
    for(const j of used)weights[j]=0
    used.length=0
  }
  roundTips(surface,contacts)
  for(let i=0;i<position.count;i++){
    if(!contacts[i])continue
    const x=position.getX(i),z=position.getZ(i)-.115
    const radius=Math.hypot(x,z)
    const depth=envelope[i]-radius
    const scale=1+contacts[i]*MathUtils.clamp(.55*depth+.003,0,.008)/radius
    position.setX(i,x*scale)
    position.setZ(i,z*scale+.115)
  }
  return mergeGeometries([subset(muscles,rest),refine(surface)])
}
