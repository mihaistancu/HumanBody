import {BufferGeometry, BufferAttribute} from 'three'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'

// The full rig reserves extra palette cells for patches over deeper muscles.
// We show the deep geometry itself, so these triangles should always follow the
// covering structure. Rejoin duplicated patch borders before subdivision or
// each side of the border will shrink independently and leave a slit.
export function joinPatches(source,meta){
  const cells=meta.palette.cells
  const owners=new Map(meta.structures.map(s=>[s.id,s.cell]))
  const patches=new Map(meta.patches.filter(p=>p.variants.includes('full'))
    .map(p=>[p.cell,owners.get(p.covering)]))
  const uv=source.getAttribute('uv').clone()
  let changed=false
  for(let i=0;i<uv.count;i++){
    const owner=patches.get(Math.floor(uv.getX(i)*cells))
    if(owner===undefined)continue
    uv.setX(i,(owner+.5)/cells)
    changed=true
  }
  if(!changed)return source
  const surface=new BufferGeometry().setIndex(source.index)
  for(const key of ['position','skinWeight','skinIndex'])surface.setAttribute(key,source.getAttribute(key))
  surface.setAttribute('uv',uv)
  // UV, bone indices and weights must match. Normals are rebuilt after refinement.
  return mergeVertices(surface,1e-8)
}

// One Loop subdivision step. The rig has separate indexed surfaces for each
// anatomical structure. Never weld coincident positions across those boundaries.
export function refine(source) {
  const {position,uv,skinIndex,skinWeight}=source.attributes
  const triangles=source.index.array, count=position.count
  const faces=new Uint32Array(4*triangles.length)
  const edges=new Map(), first=[], second=[], opposite=[], other=[]
  const neighbors=Array.from({length:count},()=>[])
  function midpoint(a,b,c){
    if(b<a){const t=a;a=b;b=t}
    const key=a*count+b
    let index=edges.get(key)
    if(index===undefined){
      index=first.length
      edges.set(key,index)
      first.push(a);second.push(b);opposite.push(c);other.push(-1)
      neighbors[a].push(b);neighbors[b].push(a)
    }else other[index]=c
    return count+index
  }
  for(let i=0;i<triangles.length;i+=3){
    const a=triangles[i],b=triangles[i+1],c=triangles[i+2]
    const ab=midpoint(a,b,c),bc=midpoint(b,c,a),ca=midpoint(c,a,b)
    faces.set([a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca],i*4)
  }
  const n=count+edges.size
  const points=new Float32Array(3*n),coords=new Float32Array(2*n)
  const bones=new Uint16Array(4*n),weights=new Float32Array(4*n)
  const influence=new Float64Array(256),used=[]
  function add(i,j,f){
    for(let k=0;k<3;k++)points[3*i+k]+=position.getComponent(j,k)*f
    coords[2*i]+=uv.getX(j)*f
    coords[2*i+1]+=uv.getY(j)*f
    for(let k=0;k<4;k++){
      const weight=skinWeight.getComponent(j,k)
      if(!weight)continue
      const bone=skinIndex.getComponent(j,k)
      if(!influence[bone])used.push(bone)
      influence[bone]+=weight*f
    }
  }
  for(let i=0;i<n;i++){
    if(i<count){
      const ring=neighbors[i],degree=ring.length
      const beta=degree===3 ? 3/16 : .375/Math.max(1,degree)
      add(i,i,1-beta*degree)
      for(const j of ring)add(i,j,beta)
    }else{
      const k=i-count, f=other[k]===-1 ? .5 : .375
      add(i,first[k],f);add(i,second[k],f)
      if(other[k]!==-1){
        add(i,opposite[k],.125);add(i,other[k],.125)
      }
    }
    if(used.length>4)used.sort((a,b)=>influence[b]-influence[a])
    let sum=0
    for(let k=0;k<Math.min(4,used.length);k++){
      bones[4*i+k]=used[k]
      weights[4*i+k]=influence[used[k]]
      sum+=influence[used[k]]
    }
    for(let k=0;k<4;k++)weights[4*i+k]/=sum
    for(const id of used)influence[id]=0
    used.length=0
  }
  const geometry=new BufferGeometry()
  geometry.setIndex(new BufferAttribute(faces,1))
  geometry.setAttribute('position',new BufferAttribute(points,3))
  geometry.setAttribute('uv',new BufferAttribute(coords,2))
  geometry.setAttribute('skinWeight',new BufferAttribute(weights,4))
  geometry.setAttribute('skinIndex',new BufferAttribute(bones,4))
  geometry.computeVertexNormals()
  return geometry
}
