import {bodyParts} from './collision.js'
import {vec} from './pose.js'
import {Vector3} from 'three'

export const timestep=1/300

// Signed tetrahedron volumes in the reference mesh. Reject surfaces with
// a large net area vector (open patches give origin-dependent volumes).
export function muscleVolumes(meta,geometry){
  const {position,uv}=geometry.attributes,triangles=geometry.index.array
  const cells=new Map(),a=new Vector3(),b=new Vector3(),c=new Vector3()
  for(let i=0;i<triangles.length;i+=3){
    const cell=Math.floor(uv.getX(triangles[i])*meta.palette.cells)
    a.fromBufferAttribute(position,triangles[i])
    b.fromBufferAttribute(position,triangles[i+1])
    c.fromBufferAttribute(position,triangles[i+2])
    if(!cells.has(cell))cells.set(cell,{origin:a.clone(),normal:new Vector3(),area:0,volume:0})
    const part=cells.get(cell)
    const normal=b.sub(a).cross(c.sub(a))
    part.volume+=normal.dot(a.sub(part.origin))/6
    part.normal.add(normal)
    part.area+=normal.length()/2
  }
  const volumes={}
  for(const st of meta.structures){
    const part=cells.get(st.cell)
    if(part&&part.normal.length()<.001*part.area)volumes[st.id]=Math.abs(part.volume)
  }
  return volumes
}


// One convex ground collider per segment, from the same refined surface
// as the renderer. The reference mesh is sampled once, never repositioned.
export function contactHulls(meta,geometries){
  const directions=[]
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++)
    if(x||y||z)directions.push([x,y,z])
  const extreme=meta.joints.map(()=>directions.map(()=>({d:-Infinity})))
  for(const g of geometries){
    const {position,skinWeight,skinIndex}=g.attributes
    for(let i=0;i<position.count;i++){
      if(skinWeight.getX(i)<.52)continue
      const j=skinIndex.getX(i)
      const x=position.getX(i),y=position.getY(i),z=position.getZ(i)
      for(let k=0;k<directions.length;k++){
        const a=directions[k],d=x*a[0]+y*a[1]+z*a[2],v=extreme[j][k]
        if(d>v.d){v.d=d;v.point=[x,y,z]}
      }
    }
  }
  const hulls={}
  meta.joints.forEach(({name,position,ease},j)=>{
    if(ease||name==='root'||name.startsWith('clavicle'))return
    const points=extreme[j].filter(v=>v.point).map(v=>vec(v.point).sub(vec(position)).toArray().join(' '))
    const unique=[...new Set(points)]
    if(unique.length>=6)hulls[name]=unique
  })
  return hulls
}

// Approximate stiffness, damping, maximum joint moment and reflected
// inertia in SI units. The first two determine the response to a goal.
function drive(id){
  if(id.startsWith('spine'))return [5200,110,220,.065]
  if(id.startsWith('neck'))return [400,13,44,.014]
  if(id.startsWith('thigh'))return [1950,90,280,.14]
  if(id.startsWith('shin'))return [1450,62,220,.08]
  if(id.startsWith('foot'))return [780,29,150,.04]
  if(id.startsWith('arch_'))return [0,3,0,.004]
  if(id.startsWith('hallux_'))return [55,1.52,14,.00228]
  if(id.startsWith('toes'))return [140,4,36,.006]
  if(id.startsWith('upper_arm'))return [480,24,90,.037]
  if(id.startsWith('forearm'))return [305,13,74,.022]
  if(id.startsWith('scapula'))return [900,24,135,.04]
  if(id.startsWith('hand')||id.startsWith('radius'))return [125,4,27,.008]
  return [12,.38,3,.001]
}

const adjacent=new Set(['head neck','neck torso','torso pelvis','pelvis thigh','torso arm','thigh shin','shin foot','arm forearm','forearm hand'])
function adjacentParts(a,b){
  return a===b||((!a.side||!b.side||a.side===b.side)&&
    (adjacent.has(a.id+' '+b.id)||adjacent.has(b.id+' '+a.id)))
}

export function physicalModel(rig,hulls,kg=70,load=0,friction=.9){
  const {meta,joints}=rig
  const rest=rig.solve({})
  const axes=[],paths=[],shapes={},sites={},assets=[]
  const parts=bodyParts(rest)
  const torsoBit=4<<parts.findIndex(p=>p.id==='torso')
  const add=(id,s)=>shapes[id]=(shapes[id]||'')+s
  const partName={}
  for(const [i,part] of parts.entries()){
    // MuJoCo checks both mask directions. Let the thigh decide which
    // of its spheres contact the torso, keeping the other pairs unchanged.
    const mask=parts.reduce((m,b,k)=>adjacentParts(part,b)||
      (part.id==='torso'&&b.id==='thigh')?m:m|(4<<k),0)
    for(const [index,{joint,center,r}] of part.balls.entries()){
      // Match the manual collision test at the hip crease. Proximal thigh
      // spheres share tissue with the trunk. Keep their other contacts.
      const proximal=part.id==='thigh'&&index<2
      const affinity=proximal?mask&~torsoBit:mask
      const offset=center.clone().sub(rest.p[joint]).toArray()
      partName[joint]=part.id+(part.side?'_'+part.side:'')
      const ground=!hulls[joint]&&!Object.keys(hulls).length
      add(joint,`<geom type="sphere" size="${r*.97}" pos="${offset.join(' ')}" contype="${4<<i}" conaffinity="${affinity+(ground?1:0)}"/>`)
    }
  }
  for(const [id,points] of Object.entries(hulls)){
    assets.push(`<mesh name="${id}" vertex="${points.join(' ')}"/>`)
    add(id,`<geom type="mesh" mesh="${id}" contype="0" conaffinity="1"/>`)
  }

  // Route tensile actuators through the rig's measured attachment and via
  // sites. Each actuator's Jacobian changes when the bones move.
  // Approximate the patellar turn with a frictionless tendon guide.
  // Non-colliding, massless, and used only with fits made on this geometry.
  if(meta.kneeWrap)for(const side of ['r','l']){
    const thigh='thigh_'+side,knee='shin_'+side
    const center=vec(joints[knee].position).sub(vec(joints[thigh].position))
    add(thigh,`<geom name="patella_${side}" type="cylinder" size=".032 .04" quat="1 0 1 0" pos="${center.toArray().join(' ')}" mass="0" contype="0" conaffinity="0"/>`)
    sites[thigh]=`<site name="anterior_${side}" pos="${center.x} ${center.y} ${center.z+.06}" size=".001"/>`
  }
  for(const st of meta.structures){
    let points=st.attachments
    const wrap=meta.kneeWrap&&st.layer==='muscles'&&st.group==='quads'
    const side=st.id.at(-1)
    const close=wrap&&meta.kneeWrap==='close'
    if(wrap){
      const thigh='thigh_'+side,knee='shin_'+side
      const center=vec(joints[knee].position).sub(vec(joints[thigh].position))
      const firstShin=points.findIndex(p=>p.joint===knee)
      if(firstShin<2||points[firstShin-1].joint!==thigh)throw Error('Missing knee path for '+st.id)
      // Near-tangent sites keep the tendon on the front arc at deep
      // flexion. Retain the original path for previously fitted holds.
      const turn=close?[
        {joint:thigh,offset:[center.x,center.y+.006,center.z+.0322]},
        {joint:knee,offset:[0,-.006,.0322]}
      ]:[{joint:thigh,offset:[center.x,center.y+.09,center.z+.034]}]
      points=[...points.slice(0,firstShin-1),...turn,
        {joint:knee,offset:[0,-.045,.032]}]
    }
    if(st.layer!=='muscles'||!points||points.length<2||points.some(p=>!joints[p.joint]||joints[p.joint].ease))continue
    if(new Set(points.map(p=>p.joint)).size<2)continue
    const refs=points.map(({joint,offset},i)=>{
      const name='s'+paths.length+'_'+i
      sites[joint]=(sites[joint]||'')+`<site name="${name}" pos="${offset.join(' ')}" size=".001"/>`
      const guide=wrap&&i===points.length-(close?2:1)?`<geom geom="patella_${side}" sidesite="anterior_${side}"/>`:''
      return guide+`<site site="${name}"/>`
    })
    paths.push({st,refs:refs.join('')})
  }
  const mass=new Map(meta.masses.map(m=>[m.joint,{kg:m.share*kg,offset:m.offset}]))
  for(const [id,src,share] of [
    ['spine_01','pelvis',.12],['spine_02','spine_03',.28],['spine_04','spine_05',.25],
    ['neck_01','head',.045],['neck_02','head',.05],
    ...['l','r'].flatMap(s=>[['scapula_'+s,'spine_05',.025],['radius_'+s,'forearm_'+s,.18],
      ['toes_'+s,'foot_'+s,.16],...['index','middle','ring','little','thumb'].map(f=>[f+'_01_'+s,'hand_'+s,.047])])
  ]){
    const parent=mass.get(src),amount=parent.kg*share
    parent.kg-=amount
    mass.set(id,{kg:amount,offset:[0,0,0]})
  }
  for(const side of ['r','l']){
    for(const [name,source,share,offset] of [
      ['arch_','foot_',.37,[.012*(side==='l'?1:-1),-.017,.03]],
      ['hallux_','toes_',.38,[.009*(side==='l'?1:-1),0,.017]]
    ]){
      if(!joints[name+side])continue
      const parent=mass.get(source+side)
      const kg=parent.kg*share
      const arm=vec(joints[name+side].position).sub(vec(joints[source+side].position)).add(vec(offset))
      parent.offset=vec(parent.offset).addScaledVector(arm,-share).multiplyScalar(1/(1-share)).toArray()
      parent.kg-=kg
      mass.set(name+side,{kg,offset})
      partName[name+side]='foot_'+side
    }
  }
  const bodies=meta.joints.filter(j=>!j.ease&&j.name!=='root')
  function body({name:id,parent,position,dof,limits}){
    const pos=vec(position).sub(vec(joints[parent].position)).toArray().join(' ')
    const [kp,kd,max,armature]=drive(id)
    let xml=`<body name="${id}" pos="${pos}">`
    const shoulder=id.startsWith('upper_arm')
    function hinge(axis,v,range,special=false){
      const name=id+'_'+axis
      axes.push({id,axis,name,kp: special?1200:kp,kd,max,range})
      const split=id.startsWith('toes_')&&joints['hallux_'+id.at(-1)]
      const spring=id.startsWith('arch_')?joints[id].stiffness:id.startsWith('hallux_')?5:split?8:0
      return `<joint name="${name}" axis="${v.join(' ')}" range="${range.join(' ')}" stiffness="${spring}" damping="${split?kd*.62:kd}" armature="${split?armature*.62:armature}"/>`
    }
    if(shoulder){
      xml=`<body name="base_${id}" pos="${pos}"><inertial mass=".001" pos="0 0 0" diaginertia=".00001 .00001 .00001"/>`
      xml+=hinge('counter',joints[parent].dof.upward,[-60,10],true)+hinge('horizontal',dof.horizontal,limits.horizontal.limit)
      xml+=`<body name="${id}">`
    }
    if(id==='pelvis')xml+='<freejoint/>'
    else if(mass.has(id)&&id!=='head'){
      for(const [axis,v] of Object.entries(dof)){
        if(shoulder&&axis==='horizontal'||id.startsWith('scapula')&&axis!=='upward'||id.includes('_01_')&&axis!=='flexion')continue
        xml+=hinge(axis,v,limits[axis].limit)
      }
    }
    if(mass.has(id)){
      const segment=mass.get(id),extra=id.startsWith('hand_')?load:0
      const weight=segment.kg+extra-(shoulder ? .001 : 0)
      const offset=vec(segment.offset)
      if(extra)offset.lerp(vec(meta.anchors['palm_'+id.at(-1)].offset),extra/weight)
      const length=({thigh:.42,shin:.4,upper:.27,forearm:.24,foot:.20,hand:.14,spine:.24,pelvis:.23,head:.20})[id.split('_')[0]]||.08
      const inertia=weight*length*length/11
      xml+=`<inertial mass="${weight}" pos="${offset.toArray().join(' ')}" diaginertia="${inertia} ${inertia*.57} ${inertia}"/>`
    }
    xml+=(shapes[id]||'')+(sites[id]||'')
    for(const child of bodies)if(child.parent===id)xml+=body(child)
    return xml+'</body>'+(shoulder?'</body>':'')
  }
  const xml=`<mujoco>
    <compiler angle="degree" autolimits="true" inertiafromgeom="false"/>
    <option timestep="${timestep}" gravity="0 -9.81 0" integrator="implicitfast" cone="elliptic" iterations="18" tolerance="1e-8" impratio="5"/>
    <default><geom friction="${friction} .004 .0001" solref=".012 1" solimp=".94 .99 .003" condim="3"/></default>
    <asset>${assets.join('')}</asset>
    <worldbody><geom name="floor" type="plane" size="0 0 .1" zaxis="0 1 0" contype="1" conaffinity="0"/>${body(joints.pelvis)}</worldbody>
    <tendon>${paths.map(({st,refs})=>`<spatial name="${st.id}">${refs}</spatial>`).join('')}</tendon>
    <actuator>${paths.map(({st})=>`<motor tendon="${st.id}" gear="-1"/>`).join('')}</actuator>
  </mujoco>`
  return {xml,axes,paths,partName}
}
