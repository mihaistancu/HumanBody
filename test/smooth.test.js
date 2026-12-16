import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,BufferAttribute,Vector3} from 'three'
import {fitRibMuscles} from '../src/ribs.js'
import {createRig,poses} from '../src/pose.js'
import {refine} from '../src/smooth.js'

test('Smoothing respects distinct surfaces, palette coordinates and normalized skin weights',()=>{
  const source=new BufferGeometry()
  const tetra=[0,0,0, 1,0,0, 0,1,0, 0,0,1]
  source.setAttribute('position',new BufferAttribute(new Float32Array([...tetra,...tetra]),3))
  const faces=[0,1,2, 0,3,1, 0,2,3, 1,3,2]
  source.setIndex([...faces,...faces.map(i=>i+4)])
  const array=f=>Array.from({length:8},(_,i)=>f(i)).flat()
  source.setAttribute('uv',new BufferAttribute(new Float32Array(array(i=>[i<4 ? .1 : .9,i/8])),2))
  source.setAttribute('skinWeight',new BufferAttribute(new Float32Array(array(()=>[1,0,0,0])),4))
  source.setAttribute('skinIndex',new BufferAttribute(new Uint16Array(array(i=>[i,0,0,0])),4))
  const smooth=refine(source)
  assert.equal(smooth.index.count,source.index.count*4)
  const {position,normal,uv,skinWeight,skinIndex}=smooth.attributes
  assert.equal(position.count,20)
  for(let i=0;i<position.count;i++){
    const u=uv.getX(i)
    assert.ok(Math.min(Math.abs(u-.1),Math.abs(u-.9))<1e-6)
    assert.ok(Number.isFinite(normal.getX(i)))
    let sum=0
    for(let k=0;k<4;k++){
      const weight=skinWeight.getComponent(i,k)
      if(weight)assert.equal(skinIndex.getComponent(i,k)<4,u<.5)
      sum+=weight
    }
    assert.ok(Math.abs(sum-1)<1e-6)
  }
})

async function loadRig(){
  const {readFileSync}=await import('node:fs')
  const {joinPatches}=await import('../src/smooth.js')
  const location=new URL('../public/rig/',import.meta.url)
  const meta=JSON.parse(readFileSync(new URL('human-muscle-rig.json',location)))
  const data=readFileSync(new URL('human-muscle-rig.glb',location))
  const end=20+data.readUInt32LE(12)
  const gltf=JSON.parse(data.toString('utf8',20,end))
  function attribute(index){
    const a=gltf.accessors[index],v=gltf.bufferViews[a.bufferView]
    const Type={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
    const size={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type]
    const start=data.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0)
    return new BufferAttribute(new Type(data.buffer,start,size*a.count),size)
  }
  function geometry(id){
    const layer=meta.layers.find(l=>l.id===id)
    const {attributes:a,indices}=gltf.meshes[0].primitives[layer.index]
    const source=new BufferGeometry().setIndex(attribute(indices))
    for(const [key,index] of Object.entries({position:a.POSITION,uv:a.TEXCOORD_0,skinIndex:a.JOINTS_0,skinWeight:a.WEIGHTS_0}))
      source.setAttribute(key,attribute(index))
    return {source,joined:joinPatches(source,meta)}
  }
  return {meta,geometry}
}

test('Full rig patches are colored and joined without changing the triangle count',async()=>{
  const {meta,geometry}=await loadRig()
  const visible=new Set(meta.structures.map(s=>s.cell))
  for(const layer of meta.layers.filter(l=>['muscles','connective'].includes(l.id))){
    const {source,joined}=geometry(layer.id)
    assert.equal(joined.index.count,source.index.count)
    assert.ok(joined.attributes.position.count<source.attributes.position.count)
    const {uv}=joined.attributes
    for(let i=0;i<uv.count;i++)assert.ok(visible.has(Math.floor(uv.getX(i)*meta.palette.cells)))
    const edges=new Set()
    const index=joined.index.array
    for(let i=0;i<index.length;i+=3){
      for(let j=0;j<3;j++){
        const a=index[i+j],b=index[i+(j+1)%3]
        const key=Math.min(a,b)*uv.count+Math.max(a,b)
        if(!edges.delete(key))edges.add(key)
      }
    }
    assert.equal(edges.size,0,layer.id+' has open seams')
  }
})

test('Rib fitting reduces drift in Rope on both sides and preserves muscle volume',async()=>{
  const {meta,geometry}=await loadRig()
  const muscles=refine(geometry('muscles').joined)
  const bones=refine(geometry('bones').joined)
  const fitted=fitRibMuscles(muscles,bones,meta)
  const {world,p}=createRig(meta).solve(poses.Rope)
  const rest=meta.joints.map(j=>new Vector3(...j.position))
  const ids=new Map(meta.structures.map(s=>[s.cell,s.id]))
  const name=(g,i)=>ids.get(Math.floor(g.attributes.uv.getX(i)*meta.palette.cells))
  const point=(g,i)=>new Vector3().fromBufferAttribute(g.attributes.position,i)
  function posedPoint(g,i,v){
    const {skinIndex,skinWeight}=g.attributes
    const posed=new Vector3()
    let total=0
    for(let k=0;k<4;k++){
      const j=skinIndex.getComponent(i,k),w=skinWeight.getComponent(i,k)
      const id=meta.joints[j].name
      posed.addScaledVector(v.clone().sub(rest[j]).applyQuaternion(world[id]).add(p[id]),w)
      total+=w
    }
    assert.ok(Math.abs(total-1)<1e-5)
    return posed
  }
  // Sample the twisting upper back and lower rib attachments, using the
  // closest rib vertex in the rest mesh as the reference for each sample.
  const ribs=[]
  for(let i=0;i<bones.attributes.position.count;i++){
    if(name(bones,i).startsWith('ribs_'))ribs.push({v:point(bones,i),i})
  }
  function measure(g){
    const stats={}
    const f=g.index.array
    for(let k=0;k<f.length;k+=3){
      const id=name(g,f[k])
      if(!/^(external_oblique|erector_spinae)_/.test(id))continue
      const row=stats[id]??={volume:0,error:0,count:0}
      const a=point(g,f[k]),b=point(g,f[k+1]),c=point(g,f[k+2])
      row.volume+=a.dot(b.cross(c))/6
    }
    for(let i=0;i<g.attributes.position.count;i+=5){
      const row=stats[name(g,i)]
      if(!row)continue
      const v=point(g,i)
      if(v.y<1.01||v.y>1.3)continue
      let nearest,d2=.01**2
      for(const rib of ribs){
        if(Math.abs(rib.v.y-v.y)>.01)continue
        const d=rib.v.distanceToSquared(v)
        if(d<d2){d2=d;nearest=rib}
      }
      if(!nearest)continue
      // Compare both sets of bone weights at the same location so rigid
      // rotation of the torso is not counted as relative movement.
      row.error+=posedPoint(g,i,v).distanceToSquared(posedPoint(bones,nearest.i,v))
      row.count++
    }
    return stats
  }
  const before=measure(muscles),after=measure(fitted)
  for(const side of ['l','r'])for(const muscle of ['external_oblique','erector_spinae']){
    const id=muscle+'_'+side,a=before[id],b=after[id]
    assert.ok(a.count>20&&b.count>20)
    assert.ok(Math.abs(b.volume/a.volume-1)<.05,id+' changed volume')
    assert.ok(b.error/b.count<a.error/a.count,id+' drifted from the ribs')
  }
})

test('Tree separates the actual skinned right foot and toes from the left leg',async()=>{
  const {meta,geometry}=await loadRig()
  const {world,p}=createRig(meta).solve(poses.Tree)
  const rest=meta.joints.map(j=>new Vector3(...j.position))
  const foot=[],leg=[]
  for(const layer of ['bones','muscles','connective']){
    const {position,skinWeight,skinIndex}=geometry(layer).joined.attributes
    for(let i=0;i<position.count;i++){
      const id=meta.joints[skinIndex.getX(i)].name
      const group=/^(foot|toes)_r$/.test(id)?foot:/^(thigh|shin).*_l$/.test(id)?leg:null
      if(!group)continue
      const v=new Vector3()
      for(let k=0;k<4;k++){
        const j=skinIndex.getComponent(i,k),name=meta.joints[j].name
        const local=new Vector3().fromBufferAttribute(position,i).sub(rest[j])
        v.addScaledVector(local.applyQuaternion(world[name]).add(p[name]),skinWeight.getComponent(i,k))
      }
      group.push(v)
    }
  }
  assert.ok(foot.length>100&&leg.length>100)
  // The foot must be on the inner side of the leg at every occupied height.
  let gap=Infinity
  for(const v of foot)for(const w of leg){
    if(Math.abs(v.y-w.y)<.005)gap=Math.min(gap,w.x-v.x)
  }
  assert.ok(gap>0&&gap<.035,'foot-to-leg clearance in metres '+gap)
})

test('Scale, Plank and Upward-Facing Dog place both visible palms and fingertips on the floor',async()=>{
  const {surfaceHeight}=await import('../src/floor.js')
  const {grounded}=await import('../src/balance.js')
  const {plan,playback}=await import('../src/motion.js')
  const {meta,geometry}=await loadRig()
  const rig=createRig(meta)
  const layers=['bones','muscles','connective'].map(layer=>refine(geometry(layer).joined))
  const lowest=surfaceHeight(meta,layers)
  const rest=meta.joints.map(j=>new Vector3(...j.position))
  const samples=[]
  for(const mesh of layers){
    const {position,skinWeight,skinIndex}=mesh.attributes
    for(let i=0;i<position.count;i++){
      const name=meta.joints[skinIndex.getX(i)].name
      if(!/^(hand|thumb_03|middle_03|little_03|ring_03|index_03|toes)_/.test(name))continue
      const influences=[]
      for(let k=0;k<4;k++){
        const w=skinWeight.getComponent(i,k)
        if(!w)continue
        const j=skinIndex.getComponent(i,k),id=meta.joints[j].name
        const local=new Vector3().fromBufferAttribute(position,i).sub(rest[j])
        influences.push({local,id,w})
      }
      samples.push({name,influences})
    }
  }
  const v=new Vector3()
  function gaps(state,palmsOnly=false){
    const bottom={},floor=lowest(state)
    for(const {name,influences} of samples){
      if(palmsOnly&&!name.startsWith('hand_'))continue
      let y=0
      for(const {local,id,w} of influences)
        y+=w*(v.copy(local).applyQuaternion(state.world[id]).y+state.p[id].y)
      bottom[name]=Math.min(bottom[name]??Infinity,y-floor)
    }
    return bottom
  }
  const dog='Upward-Facing Dog'
  for(const name of ['Scale','Plank',dog]){
    const {state}=grounded(rig,poses[name])
    const bottom=gaps(state)
    const parts=['hand','index_03','middle_03','ring_03','little_03']
    if(name!=='Scale')parts.push('thumb_03','toes')
    for(const side of ['l','r']){
      assert.ok(state.near.some(s=>s.name==='palm_'+side&&s.weight>.1))
      for(const id of parts){
        const gap=bottom[id+'_'+side]
        assert.ok(gap>=-.002&&gap<(name===dog ? .003 : .006),name+' '+id+' '+side+' floor gap '+gap)
      }
    }
  }
  const pose=name=>({name,angles:poses[name]})
  const path=playback(rig,plan(rig,pose('Plank'),pose(dog)))
  for(let n=0;n<=100;n++){
    const {state}=grounded(rig,path.sample(n/100).angles)
    const bottom=gaps(state,true)
    for(const id of ['hand_l','hand_r'])
      assert.ok(Math.abs(bottom[id])<.006,id+' floor gap '+bottom[id]+' at '+n+'%')
  }
})

test('The gluteal and hamstring attachment patches follow the pelvis and thigh in Standing Split',async()=>{
  const {fitHipAttachments}=await import('../src/hip.js')
  const {meta,geometry}=await loadRig()
  const muscles=refine(geometry('muscles').joined)
  const bones=refine(geometry('bones').joined)
  const {position,uv,skinIndex,skinWeight}=muscles.attributes
  const rest=position.clone()
  fitHipAttachments(muscles,bones,meta)
  const state=createRig(meta).solve(poses['Standing Split'])
  for(const s of meta.structures.filter(s=>['gluteus_maximus','biceps_femoris_long','semimembranosus','semitendinosus'].includes(s.base))){
    const ids=[]
    for(let i=0;i<uv.count;i++)if(Math.floor(uv.getX(i)*meta.palette.cells)===s.cell)ids.push(i)
    for(const {joint,offset} of s.attachments){
      if(joint.startsWith('shin'))continue
      const j=meta.joints.findIndex(b=>b.name===joint)
      const origin=new Vector3(...meta.joints[j].position)
      const target=origin.clone().add(new Vector3(...offset))
      const distance=i=>new Vector3().fromBufferAttribute(rest,i).distanceTo(target)
      const i=ids.reduce((a,b)=>distance(a)<distance(b)?a:b)
      assert.equal(skinIndex.getX(i),j,s.id)
      assert.ok(skinWeight.getX(i)>.999,s.id)
      const local=new Vector3().fromBufferAttribute(position,i).sub(origin)
      const posed=local.applyQuaternion(state.world[joint]).add(state.p[joint])
      assert.ok(posed.distanceTo(state.point(joint,offset))<.009,s.id)
    }
  }
})

test('Camel and Thunderbolt put both visible kneecaps and feet on the floor',async()=>{
  const {grounded}=await import('../src/balance.js')
  const {surfaceHeight}=await import('../src/floor.js')
  const {meta,geometry}=await loadRig()
  const rig=createRig(meta)
  const layers=['bones','muscles','connective'].map(layer=>refine(geometry(layer).joined))
  const lowest=surfaceHeight(meta,layers)
  const {position,uv,skinIndex,skinWeight}=layers[0].attributes
  const rest=meta.joints.map(j=>new Vector3(...j.position))
  const ids=new Map(meta.structures.filter(s=>/^(patella|foot_bones)_[lr]$/.test(s.id)).map(s=>[s.cell,s.id]))
  assert.equal(ids.size,4)
  for(const name of ['Camel','Thunderbolt']){
    const {state}=grounded(rig,poses[name])
    const floor=lowest(state),gaps={}
    for(let i=0;i<position.count;i++){
      const id=ids.get(Math.floor(uv.getX(i)*meta.palette.cells))
      if(!id)continue
      const v=new Vector3()
      for(let k=0;k<4;k++){
        const w=skinWeight.getComponent(i,k)
        if(!w)continue
        const j=skinIndex.getComponent(i,k),joint=meta.joints[j].name
        const local=new Vector3().fromBufferAttribute(position,i).sub(rest[j])
        v.addScaledVector(local.applyQuaternion(state.world[joint]).add(state.p[joint]),w)
      }
      gaps[id]=Math.min(gaps[id]??Infinity,v.y-floor)
    }
    for(const id of ids.values())assert.ok(Math.abs(gaps[id])<.002,name+' '+id+' gap '+gaps[id])
    for(const side of ['l','r'])assert.ok(state.near.some(s=>s.name==='knee_'+side&&s.weight>.1))
  }
})
