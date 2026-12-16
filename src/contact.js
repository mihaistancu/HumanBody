import {Vector3,MathUtils} from 'three'

// Surface landmarks on the posed rig. Round joints use an approximate radius
// so the contact point stays below the joint when the body is inverted.
export function supportPoints(p,point,anchor,feet,pose){
  const sites=[]
  function add(name,joint,v,r=0){
    const at=v.clone()
    at.y-=r
    sites.push({name,joint,at,center:v,r})
  }
  for(const [i,s] of ['l','r'].entries()){
    const [heel,ball]=feet[i]
    const center=heel.clone().lerp(ball,.43)
    center.y=Math.min(heel.y,ball.y)
    if(Math.abs(heel.y-ball.y)>.045)center.copy(heel.y<ball.y?heel:ball)
    add('foot_'+s,'foot_'+s,center)
    add('knee_'+s,'shin_'+s,p['shin_'+s],.049)
    add('elbow_'+s,'forearm_'+s,p['forearm_'+s],.031)
    add('shoulder_'+s,'upper_arm_'+s,p['upper_arm_'+s],.052)
    // When the fingers extend the palm anchor already lies on the
    // contact surface. Only the curled rest hand needs extra clearance.
    const open=MathUtils.smoothstep(-(pose['middle_01_'+s]?.flexion||0),0,6)
    add('palm_'+s,'hand_'+s,anchor('flat_palm_'+s),.012*(1-open))
    add('fingers_'+s,'hand_'+s,p['middle_03_'+s],.012)
    add('hip_'+s,'pelvis',p['thigh_'+s],.066)
  }
  add('seat','pelvis',point('pelvis',[0,-.045,.04]),.09)
  add('waist','spine_02',point('spine_02',[0,0,.027]),.09)
  add('chest','spine_05',point('spine_05',[0,-.062,.026]),.108)
  add('head','head',point('head',[0,.065,.012]),.099)
  const floor=Math.min(...sites.map(c=>c.at.y))
  // A palm and its fingertips form one pressure patch when the hand lies flat.
  const onHands=sites.filter(c=>c.name.startsWith('palm')&&c.at.y-floor<.015).length===2
  const near=sites.filter(c=>c.at.y-floor<(onHands&&c.name==='seat' ? .04 : .06)).filter(c=>{
    if(!c.name.startsWith('fingers'))return true
    return !sites.some(s=>s.joint===c.joint&&s.name.startsWith('palm')&&s.at.y-floor<.045)
  })
  // Keep the heel and forefoot as separate potential pivots for motion.
  const landmarks=sites.filter(s=>!s.name.startsWith('foot_'))
  for(const [i,s] of ['l','r'].entries())for(const center of feet[i])
    landmarks.push({name:'foot_'+s,joint:'foot_'+s,center,r:0})
  return {floor,near,landmarks}
}

// Start by supporting each mass near its horizontal projection. Project the
// weights onto the simplex after each step towards whole-body moment balance.
export function supportLoads(sites,masses,total,com,floor){
  // A horizontal trunk can rest over a broad area. Place a support directly
  // under the mass center of each low segment, including the resting limbs.
  const torso=sites.some(s=>s.name==='chest')
  const lying=torso&&sites.some(s=>s.name==='seat'||s.name==='waist')
  if(lying){
    for(const m of masses.slice(0,16)){
      if(m.at.y-floor<.145)sites.push({joint:m.joint,name:m.joint,at:m.at.clone().setY(floor)})
    }
  }
  const points=sites.map(({at})=>at.clone().setY(floor))
  const weights=points.map(()=>0)
  const center=com.clone().setY(floor)
  for(const m of masses){
    const distances=points.map((p,i)=>{
      const site=sites[i]
      const own=site.joint===m.joint
      const limb=site.name.match(/^(elbow|palm|fingers)/)
      const prior=own ? 5 : torso&&limb ? .04 : 1
      return prior/((lying ? .002 : .012)+(m.at.x-p.x)**2+(m.at.z-p.z)**2)**2
    })
    const sum=distances.reduce((a,b)=>a+b)
    distances.forEach((v,i)=>weights[i]+=m.kg/total*v/sum)
  }
  const mean=points.reduce((c,p)=>c.add(p),new Vector3()).divideScalar(points.length)
  const offsets=points.map(p=>p.clone().sub(mean))
  const step=1/Math.max(1e-6,offsets.reduce((sum,p)=>sum+p.lengthSq(),0))
  const error=center.clone()
  for(let iter=0;iter<=100;iter++){
    error.copy(center)
    points.forEach((p,i)=>error.addScaledVector(p,-weights[i]))
    if(iter===100||error.lengthSq()<1e-12)break
    offsets.forEach((p,i)=>weights[i]+=step*p.dot(error))
    let sum=-1,threshold=0
    const sorted=weights.slice().sort((a,b)=>b-a)
    for(let i=0;i<sorted.length;i++){
      sum+=sorted[i]
      if(sorted[i]>sum/(i+1))threshold=sum/(i+1)
    }
    weights.forEach((v,i)=>weights[i]=Math.max(0,v-threshold))
  }
  const unbalanced=error.length()>.08
  error.clampLength(0,.08)
  return {unbalanced,contacts:points.map(p=>p.add(error)),weights}
}
