import {footSkin} from './foot-skin.js'
import {activationDisplay} from './activation.js'
import {fitHipAttachments} from './hip.js'
import {surfaceHeight,placement} from './floor.js'
import {joinPatches,refine} from './smooth.js'
import {fitRibMuscles} from './ribs.js'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {vec,marker,clamp} from './pose.js'

const palette=[[205,201,194],[255,156,76],[255,76,30],[230,45,19],[191,32,28],[136,15,34]]
export function heat(value){
  const n=clamp(value,0,1)*(palette.length-1),i=Math.min(Math.floor(n),palette.length-2)
  return palette[i].map((c,k)=>Math.round(c+(n-i)*(palette[i+1][k]-c)))
}
export const views={Front:[0,.095,1],Back:[0,.095,-1],Left:[1,.095,0],Right:[-1,.095,0],'Three-quarter':[.74,.17,1],Profile:[1,.14,.22],Elevated:[1,1.35,.2],Top:[0,1,.001]}

export async function makeView(rig,onChange){
  const host=document.querySelector('#view')
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
  host.append(renderer.domElement)
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.02,30)
  const controls=new OrbitControls(camera,renderer.domElement)
  controls.minDistance=.36
  controls.maxDistance=15
  controls.zoomToCursor=true
  controls.zoomSpeed=.8
  const gltf=await new GLTFLoader().loadAsync('./rig/human-muscle-rig.glb')
  scene.add(gltf.scene)
  const {meta}=rig
  const bones={},meshes={}
  const {width,height,cells,rows,cellPixels}=meta.palette
  const pixels=new Uint8Array(width*height*4)
  const texture=new T.DataTexture(pixels,width,height)
  texture.colorSpace=T.SRGBColorSpace
  texture.magFilter=texture.minFilter=T.LinearFilter
  // The inactive surface is blended exactly once, even when many layers
  // overlap. Drawing nearest depth first avoids a stack of opaque-looking shells.
  const veil=texture.clone()
  veil.source=new T.Source({data:new Uint8Array(pixels.length),width,height})
  const surfaces=[],solid=new Set()
  let index=0
  gltf.scene.traverse(obj=>{
    if(obj.isBone)bones[obj.name]=obj
    if(!obj.isSkinnedMesh)return
    const layer=meta.layers[index++].id
    obj.frustumCulled=false
    if(layer!=='shell')obj.geometry=refine(joinPatches(obj.geometry,meta))
    obj.material=new T.MeshStandardMaterial({map:texture,roughness:.65,alphaTest:.5})
    if(layer==='muscles'){
      // Vary coverage in the depth-writing pass too. A fixed subpixel
      // pattern lets deeper active tissue emerge without a depth-test pop.
      obj.material.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`
          float coverage = diffuseColor.a * diffuseColor.a;
          float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (coverage <= noise) discard;
        `)
      }
    }
    meshes[layer]=obj
    obj.visible=layer!=='shell'
  })
  meshes.muscles.geometry=fitRibMuscles(meshes.muscles.geometry,meshes.bones.geometry,meta)
  fitHipAttachments(meshes.muscles.geometry,meshes.bones.geometry,meta)
  for(const id of ['muscles','connective']){
    const mesh=meshes[id]
    const depth=mesh.clone(),skin=mesh.clone()
    // Draw the nearest connective sheet before the muscle veil, so
    // tendons behind a translucent muscle remain visible.
    depth.renderOrder=id==='connective'?8:10
    skin.renderOrder=depth.renderOrder+1
    depth.material=new T.MeshBasicMaterial({colorWrite:false,transparent:true,depthWrite:true,blending:T.NoBlending})
    skin.material=new T.MeshStandardMaterial({map:veil,roughness:.65,transparent:true,depthWrite:false,depthFunc:T.EqualDepth})
    mesh.parent.add(depth,skin)
    surfaces.push({id,depth,skin})
  }
  const lowest=surfaceHeight(meta,['bones','muscles','connective'].map(id=>meshes[id].geometry))
  const place=placement()
  let offset=new T.Vector3()
  const sun=(color,intensity,x,y,z)=>{
    const light=new T.DirectionalLight(color,intensity)
    light.position.set(x,y,z)
    scene.add(light)
  }
  scene.add(new T.HemisphereLight(0xfffcf8,0xfff0e2,1.15))
  sun(0xfff9f4,2.1,3,5,4)
  sun(0xe4eeff,.62,-3,1,2)
  sun(0xfff4e3,2,-2,3,-4)

  const ground=new T.Group()
  scene.add(ground)
  const grid=new T.GridHelper(6,48,0xb6b9be,0xb6b9be)
  grid.material.transparent=true
  grid.material.opacity=.33
  grid.material.depthWrite=false
  grid.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 localPos;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nlocalPos=position;')
    shader.fragmentShader='varying vec3 localPos;\n'+shader.fragmentShader.replace('#include <opaque_fragment>','#include <opaque_fragment>\ngl_FragColor.a *= 1.0-smoothstep(0.35,1.8,length(localPos.xz));')
  }
  ground.add(grid)
  const shadowCanvas=document.createElement('canvas')
  shadowCanvas.width=shadowCanvas.height=128
  const ctx=shadowCanvas.getContext('2d')
  const gradient=ctx.createRadialGradient(64,64,0,64,64,64)
  for(const [offset,a] of [[0,.96],[.3,.65],[.63,.19],[1,0]])gradient.addColorStop(offset,'rgba(49,37,29,'+a+')')
  ctx.fillStyle=gradient
  ctx.fillRect(0,0,128,128)
  const shadowMap=new T.CanvasTexture(shadowCanvas)
  function shadow(w,h,opacity){
    const plane=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:shadowMap,transparent:true,opacity,depthWrite:false,side:T.DoubleSide}))
    plane.rotation.x=-Math.PI/2
    ground.add(plane)
    return plane
  }
  const ambient=shadow(1.95,.68,.16)
  const contacts=Array.from({length:18},()=>shadow(.22,.37,.45))
  let current,estimate,baseDistance,frame,step
  const layers={muscles:true,bones:true,connective:true,heat:true,grid:true,fade:true,opacity:38,threshold:5}
  const display=activationDisplay()
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let highlight=[],dirty=false
  function paint(ids=[]){
    highlight=ids
    dirty=true
    draw()
  }
  function updatePalette(now){
    const ids=highlight
    dirty=display.update(estimate.rows,layers.threshold/100,now,reduced.matches)
    const opacity=(ids.length?Math.min(layers.opacity,22):layers.opacity)/100
    ground.visible=layers.grid
    for(const k of ['muscles','bones','connective'])meshes[k].visible=layers[k]
    const fading=layers.fade||ids.length>0
    for(const {id,depth,skin} of surfaces){
      depth.visible=skin.visible=!!(fading&&layers[id])
      skin.material.opacity=id==='connective'?Math.sqrt(opacity):1
    }
    solid.clear()
    const data=veil.image.data
    for(const st of meta.structures){
      const high=ids.includes(st.id)
      let rgb=st.layer==='bones'?[243,234,217]:st.layer==='connective'?[237,229,215]:[205,201,194]
      const m=display.muscles.get(st.id)
      if(layers.heat&&m?.level)rgb=heat(m.level)
      if(high)rgb=[255,102,24]
      const strength=ids.length?Number(high):(m?.strength??0)
      const alpha=!fading||st.layer==='bones'?1:strength
      if(alpha>=.5)solid.add(st.cell)
      const floor=st.layer==='bones' ? .63 : .48+(fading ? .16*strength : 0)
      // Combined opacity = coverage + (1 - coverage) * veilAlpha.
      // With coverage = alpha² this yields a linear fade from the user's
      // inactive opacity to full opacity, with less visible stippling.
      const veilAlpha=st.layer==='muscles'?1-(1-opacity)/(1+alpha):1
      for(let y=0;y<rows;y++){
        const f=floor+(1-floor)*y/(rows-1)
        for(let x=0;x<cellPixels;x++){
          const i=4*(y*width+cellPixels*st.cell+x)
          pixels[i]=rgb[0]*f; pixels[i+1]=rgb[1]*f; pixels[i+2]=rgb[2]*f
          pixels[i+3]=Math.round(255*alpha)
          if(fading){
            data[i]=pixels[i]; data[i+1]=pixels[i+1]; data[i+2]=pixels[i+2]
            data[i+3]=Math.round(255*veilAlpha)
          }
        }
      }
    }
    if(fading)veil.needsUpdate=true
    texture.needsUpdate=true
  }
  let updateFeet
  function apply(state,analysis,moving,position){
    if(state.q.arch_l||state.q.hallux_l)updateFeet??=footSkin(meta,bones,meshes,surfaces)
    updateFeet?.(state)
    current=state
    estimate=analysis
    for(const [id,q] of Object.entries(state.q))bones[id].quaternion.copy(q)
    const origin=state.p.pelvis
    offset=analysis.dynamic?position.clone():place(state,lowest(state),moving,position)
    bones.root.position.copy(offset)
    // Keep the grid at y=0 and recenter by whole squares only.
    ground.position.set(Math.round((origin.x+offset.x)*8)/8,0,Math.round((origin.z+offset.z)*8)/8)
    const dx=offset.x-ground.position.x,dz=offset.z-ground.position.z
    const extent=new T.Box3().setFromPoints(state.near.map(site=>site.at))
    const center=extent.getCenter(new T.Vector3())
    const size=extent.getSize(new T.Vector3())
    ambient.visible=state.near.length>0
    ambient.position.set(center.x+dx,.002,center.z+dz)
    ambient.scale.set(Math.max(.45,(size.x+.65)/1.95),Math.max(1,(size.z+.53)/.68),1)
    contacts.forEach((plane,i)=>{
      const site=state.near[i]
      plane.visible=!!site
      if(!site)return
      const {at,name}=site
      plane.position.set(at.x+dx,.002,at.z+dz)
      const foot=name.startsWith('foot')
      const [heel,ball]=state.feet[name.endsWith('_l')?0:1]
      plane.rotation.order='YXZ'
      plane.rotation.y=foot?Math.atan2(ball.x-heel.x,ball.z-heel.z):0
      const palm=name.startsWith('palm')
      if(palm){
        const toward=state.p['middle_03_'+name.at(-1)].clone().sub(at)
        plane.rotation.y=Math.atan2(toward.x,toward.z)
        plane.position.x+=toward.x*.33
        plane.position.z+=toward.z*.33
      }
      plane.scale.set(palm?.83:1,foot?1:palm?.78:.6,1)
      plane.material.opacity=(palm ? .72 : foot ? .62 : .35)*Math.exp(-18*(at.y-state.floor))
    })
    paint(analysis.dynamic?highlight:[])
  }
  // Advance pose, heat map, controls and markers in the same display frame.
  function nextFrame(callback){
    step=callback
    if(step)draw()
  }
  function draw(){
    if(frame||!current)return
    frame=requestAnimationFrame(now=>{
      const advance=step
      step=null
      advance?.(now)
      frame=null
      if(dirty)updatePalette(now)
      renderer.render(scene,camera)
      const w=host.clientWidth,h=host.clientHeight
      function project(id){
        const v=current.p[marker(id)].clone().add(offset).project(camera)
        return [(v.x+1)*w/2,(1-v.y)*h/2,Math.abs(v.z)<=1]
      }
      const dir=camera.position.clone().sub(controls.target).normalize()
      const name=Object.keys(views).find(k=>dir.dot(vec(views[k]).normalize())>.9999)
      onChange(project,Math.round(100*baseDistance/controls.getDistance()),name||'Custom')
      if(step||dirty)draw()
    })
  }
  function framing(dir,poses=[{state:current,position:offset}]){
    // Frame the projected joints, including feet, fingertips and the skull
    // in the actual viewing direction (especially for inverted poses).
    const right=vec([0,1,0]).cross(dir).normalize()
    const up=dir.clone().cross(right)
    const points=[]
    for(const {state,position} of poses){
      const add=(v,r)=>points.push([v.clone().add(position),r])
      for(const [id,v] of Object.entries(state.p)){
        if(id!=='root')add(v,id==='head' ? .095 : .035)
      }
      add(state.point('head',[0,.065,.012]),.10)
      for(const pair of state.feet)for(const v of pair)add(v,.044)
    }
    const midpoint=axis=>{
      const values=points.map(([v,r])=>[v.dot(axis)-r,v.dot(axis)+r])
      return (Math.min(...values.map(a=>a[0]))+Math.max(...values.map(a=>a[1])))/2
    }
    const focus=right.clone().multiplyScalar(midpoint(right)).addScaledVector(up,midpoint(up)).addScaledVector(dir,midpoint(dir))
    const h=host.clientHeight,w=host.clientWidth
    const vertical=Math.max(h-174,h*.65)/h
    const horizontal=Math.max(w-100,w*.81)/w
    const tan=Math.tan(camera.fov*Math.PI/360)
    let distance=0
    for(const [v,r] of points){
      const relative=v.clone().sub(focus)
      const width=(Math.abs(relative.dot(right))+r)/(camera.aspect*horizontal)
      const height=(Math.abs(relative.dot(up))+r)/vertical
      distance=Math.max(distance,relative.dot(dir)+Math.max(height,width)/tan)
    }
    return {focus,distance}
  }
  function positionCamera(dir,focus,distance,base=distance){
    baseDistance=base
    controls.target.copy(focus)
    camera.position.copy(focus).addScaledVector(dir,distance)
    controls.update()
    draw()
  }
  function fit(direction,alsoInclude){
    if(!current)return
    const dir=(direction?vec(views[direction]):camera.position.clone().sub(controls.target)).normalize()
    const poses=[{state:current,position:offset}]
    if(alsoInclude)poses.push({state:alsoInclude,position:initialPosition(alsoInclude)})
    const {focus,distance}=framing(dir,poses)
    positionCamera(dir,focus,distance)
  }
  // The route is relative to the starting floor position. Pose changes
  // never move the camera, including after a manual orbit, zoom or pan.
  function routeOrigin(){
    const base=offset.clone()
    return ({x=0,z=0})=>new T.Vector3(base.x+x,0,base.z+z)
  }
  function resize(){
    const w=host.clientWidth,h=host.clientHeight
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(2.5,Math.max(1.5,window.devicePixelRatio)))
    renderer.setSize(w,h)
    draw()
  }
  function zoom(factor){
    const distance=factor?controls.getDistance()*factor:baseDistance
    camera.position.sub(controls.target).setLength(distance).add(controls.target)
    controls.update()
  }
  function pan(flag){
    controls.mouseButtons.LEFT=flag?T.MOUSE.PAN:T.MOUSE.ROTATE
    controls.touches.ONE=flag?T.TOUCH.PAN:T.TOUCH.ROTATE
  }
  const raycaster=new T.Raycaster()
  function pick(x,y){
    const box=host.getBoundingClientRect()
    raycaster.setFromCamera({x:2*(x-box.left)/box.width-1,y:1-2*(y-box.top)/box.height},camera)
    for(const obj of Object.values(meshes)){
      if(!obj.visible)continue
      obj.boundingSphere=new T.Sphere(current.p.pelvis.clone().add(offset),3)
    }
    const hits=raycaster.intersectObjects(Object.values(meshes).filter(o=>o.visible),false)
    const firstSolid=hits.find(h=>solid.has(Math.floor(h.uv.x*cells)))
    const hit=firstSolid||hits[0]
    return hit&&meta.structures.find(s=>s.cell===Math.floor(hit.uv.x*cells))
  }
  controls.addEventListener('change',draw)
  resize()
  new ResizeObserver(resize).observe(host)
  const geometry=['bones','muscles','connective'].map(id=>meshes[id].geometry)
  const initialPosition=s=>new T.Vector3(-s.p.pelvis.x,-lowest(s),-s.p.pelvis.z)
  return {apply,fit,routeOrigin,nextFrame,zoom,pan,draw,paint,layers,pick,geometry,initialPosition}
}
