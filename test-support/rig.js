import {BufferGeometry,BufferAttribute} from 'three'

export async function loadRig(){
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
