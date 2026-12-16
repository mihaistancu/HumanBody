import {supportLoads} from './contact.js'
import {vec,clamp,sides} from './pose.js'

// Group capacities in N m are illustrative peak moments, not subject measurements.
// Each row has a positive and a negative set of actuators for one axis.
const obliques='external_oblique internal_oblique'
const groups={
  shoulderOut:[['Lateral deltoid',29,'deltoid_lateral'],['Anterior deltoid',19,'deltoid_anterior'],['Supraspinatus',13,'supraspinatus']],
  shoulderIn:[['Latissimus dorsi',55,'latissimus_dorsi teres_major'],['Pectoralis major',44,'pectoralis_major_abdominal pectoralis_major_sternocostal']],
  shoulderForward:[['Anterior deltoid',44,'deltoid_anterior'],['Upper chest',30,'pectoralis_major_clavicular coracobrachialis']],
  shoulderBack:[['Posterior deltoid',38,'deltoid_posterior']],
  elbowFlex:[['Biceps brachii',36,'biceps_brachii_long biceps_brachii_short'],['Brachialis',25,'brachialis'],['Brachioradialis',14,'brachioradialis']],
  elbowExtend:[['Triceps brachii',48,'triceps_long triceps_lateral triceps_medial anconeus']],
  wristFlex:[['Wrist flexors',16,'flexor_carpi_radialis flexor_carpi_ulnaris palmaris_longus']],
  wristExtend:[['Wrist extensors',12,'extensor_carpi_radialis_longus extensor_carpi_radialis_brevis extensor_carpi_ulnaris']],
  hipFlex:[['Iliopsoas',100,'iliacus psoas_major']],
  hipExtend:[['Gluteus maximus',162,'gluteus_maximus'],['Hamstrings',85,'biceps_femoris_long semitendinosus semimembranosus']],
  hipOut:[['Gluteus medius',110,'gluteus_medius gluteus_minimus'],['Tensor fasciae latae',40,'tensor_fasciae_latae']],
  hipIn:[['Hip adductors',145,'adductor_longus adductor_brevis adductor_magnus gracilis pectineus']],
  kneeExtend:[['Quadriceps',190,'rectus_femoris vastus_lateralis vastus_medialis vastus_intermedius']],
  kneeFlex:[['Hamstrings',95,'biceps_femoris_long biceps_femoris_short semitendinosus semimembranosus']],
  ankleFlex:[['Tibialis anterior',32,'tibialis_anterior extensor_digitorum_longus']],
  ankleExtend:[['Soleus',89,'soleus'],['Gastrocnemius',65,'gastrocnemius_lateral gastrocnemius_medial']],
  back:[['Erector spinae',175,'erector_spinae deep_spinal_muscles thoracolumbar_fascia']],
  // Share the original 120 N m forward capacity with a symmetric pair.
  // Side bending recruits the ipsilateral obliques and quadratus lumborum.
  abs:[['Rectus abdominis',80,'rectus_abdominis'],['Obliques',40,obliques,'paired']],
  lateral:[['Obliques',50,obliques],['Quadratus lumborum',35,'quadratus_lumborum']],
  neckFlex:[['Neck flexors',25,'sternocleidomastoid scalenes']],
  neckExtend:[['Neck extensors',36,'splenius semispinalis_capitis trapezius_upper']]
}

// Minimize sum(a_i^2) at fixed torque, with 0 <= a_i <= 1.
// Unconstrained a_i is proportional to capacity. Re-solve after saturation.
export function distribute(moment,caps){
  const values=caps.map(()=>0)
  let rest=moment
  while(rest>0){
    const denom=caps.reduce((sum,c,i)=>sum+(values[i]===1?0:c*c),0)
    if(!denom)break
    let fixed=false
    const scale=rest/denom
    caps.forEach((c,i)=>{
      if(values[i]!==1){
        values[i]=Math.min(1,c*scale)
        if(values[i]===1){fixed=true;rest-=c}
      }
    })
    if(!fixed)break
  }
  return values
}

export function massDistribution({meta},{point},kg=70,load=0){
  const masses=meta.masses.map(m=>({joint:m.joint,at:point(m.joint,m.offset),kg:m.share*kg}))
  for(const s of sides)masses.push({joint:'hand_'+s,at:point('hand_'+s,meta.anchors['palm_'+s].offset),kg:load})
  const total=kg+2*load, weight=9.81*total
  const com=masses.reduce((c,m)=>c.addScaledVector(m.at,m.kg/total),vec([0,0,0]))
  return {masses,total,weight,com}
}

export function estimate(rig,state,kg=70,load=0){
  const {p,world,feet,floor}=state
  const {joints}=rig
  const {masses,total,weight,com}=massDistribution(rig,state,kg,load)
  const standing=state.near.every(site=>site.name.startsWith('foot_'))
  let contacts,reactions,unbalanced,left,sites,span
  if(state.bearing){
    sites=state.bearing
    contacts=sites.map(s=>s.at)
    reactions=sites.map(s=>vec([0,s.weight*weight,0]))
    unbalanced=false
    if(standing){
      left=sites.find(s=>s.name==='foot_l')?.weight||0
      span=sites.length===2?contacts[0].clone().sub(contacts[1]):vec([0,0,0])
    }
  }else if(standing){
    sites=sides.map(s=>({joint:'foot_'+s,name:'foot_'+s}))
    const flat=v=>v.clone().setY(floor)
    const centers=feet.map(([heel,ball])=>flat(heel).lerp(flat(ball),.43))
    span=centers[0].clone().sub(centers[1])
    const delta=flat(com).sub(centers[1])
    left=span.lengthSq()<.0001 ? .5 : clamp(delta.dot(span)/span.lengthSq(),0,1)
    const lift=feet.map(pair=>Math.min(...pair.map(v=>v.y))-floor)
    const floating=Math.max(...lift)>.055
    if(floating)left=lift[0]>lift[1]?0:1
    const shift=delta.addScaledVector(span,-left)
    unbalanced=shift.length()>.095
    shift.clampLength(0,.095)
    contacts=centers.map(v=>v.add(shift))
    reactions=[left,1-left].map(f=>vec([0,f*weight,0]))
  }else{
    sites=state.near.slice()
    const support=supportLoads(sites,masses,total,com,floor)
    contacts=support.contacts
    unbalanced=support.unbalanced
    reactions=support.weights.map(f=>vec([0,f*weight,0]))
  }
  const floating=standing&&(left===0||left===1)
  const moment=(joint,at,force)=>at.clone().sub(p[joint]).cross(force)
  function torque(id){
    const t=vec([0,0,0])
    for(const m of masses)if(joints[m.joint].path.split('/').includes(id))
      t.add(moment(id,m.at,vec([0,-9.81*m.kg,0])))
    sites.forEach(({joint},i)=>{
      if(joints[joint].path.split('/').includes(id))t.add(moment(id,contacts[i],reactions[i]))
    })
    return t.negate()
  }

  // The unmeasured, equal and opposite horizontal forces are along the stance.
  // Choose the pair minimizing summed squared lower-limb moments, friction limited.
  if(standing&&sites.length===2){
    const inward=span.clone().normalize().negate()
    let numerator=0,denominator=0
    sides.forEach((s,i)=>{
      for(const prefix of ['thigh_','shin_','foot_']){
        const id=prefix+s, arm=moment(id,contacts[i],inward).multiplyScalar(i?-1:1)
        numerator+=torque(id).dot(arm)
        denominator+=arm.lengthSq()
      }
    })
    const maxShear=.65*Math.min(...reactions.map(v=>v.y))
    const shear=clamp(numerator/(denominator||1),-maxShear,maxShear)
    reactions[0].addScaledVector(inward,shear)
    reactions[1].addScaledVector(inward,-shear)
  }
  // Free spans between hands and feet can also carry friction. Optimize a
  // single shear scale along the lines joining the loaded contact pairs.
  if(!standing&&sites.every(s=>/^(foot|palm|fingers|elbow)_/.test(s.name))){
    const forces=sites.map(()=>vec([0,0,0]))
    sites.forEach((site,i)=>{
      if(!site.name.startsWith('foot_'))return
      sites.forEach((other,j)=>{
        if(other.name.startsWith('foot_'))return
        const share=reactions[i].y*reactions[j].y/weight
        const pull=contacts[j].clone().sub(contacts[i]).normalize().multiplyScalar(share)
        forces[i].add(pull)
        forces[j].sub(pull)
      })
    })
    let numerator=0,denominator=0,limit=Infinity
    forces.forEach((force,i)=>{
      if(force.length()>1e-8)limit=Math.min(limit,.65*reactions[i].y/force.length())
    })
    for(const id of ['spine_01',...sides.flatMap(s=>['thigh_','shin_','upper_arm_','forearm_'].map(j=>j+s))]){
      const arm=vec([0,0,0])
      sites.forEach(({joint},i)=>{
        if(joints[joint].path.split('/').includes(id))arm.add(moment(id,contacts[i],forces[i]))
      })
      numerator+=torque(id).dot(arm)
      denominator+=arm.lengthSq()
    }
    const scale=clamp(numerator/(denominator||1),-limit,limit)
    reactions.forEach((v,i)=>v.addScaledVector(forces[i],scale))
  }
  const results={}, moments={}
  let residual=0
  function record([name,,bases,mode],side,value){
    for(const s of mode==='paired'?sides:[side]){
      const key=name+s
      if(results[key]&&results[key].value>=value)continue
      const ids=bases.split(' ').flatMap(b=>(s?[s]:sides).map(suffix=>b+'_'+suffix))
      results[key]={name,side:s,value,ids}
    }
  }
  function axis(id,side,direction,pos,neg){
    const t=torque(id).dot(direction.normalize())
    const list=groups[t>=0?pos:neg]
    const a=distribute(Math.abs(t),list.map(v=>v[1]))
    const supplied=list.reduce((n,v,i)=>n+a[i]*v[1],0)
    residual=Math.max(residual,Math.abs(t)-supplied)
    moments[id]??=[]
    moments[id].push(t)
    list.forEach((group,i)=>record(group,side,a[i]))
  }
  const local=(id,v)=>vec(v).applyQuaternion(world[id])
  for(const s of sides){
    const sign=s==='l'?1:-1
    const arm='upper_arm_'+s, elbow='forearm_'+s, wrist='hand_'+s, hip='thigh_'+s,knee='shin_'+s,ankle='foot_'+s
    axis(arm,s,local('spine_05',[0,0,sign]),'shoulderOut','shoulderIn')
    axis(arm,s,local('spine_05',[-1,0,0]),'shoulderForward','shoulderBack')
    axis(elbow,s,local(arm,joints[elbow].dof.flexion),'elbowFlex','elbowExtend')
    axis(wrist,s,local('radius_'+s,joints[wrist].dof.flexion),'wristFlex','wristExtend')
    const hinge=local(hip,joints[knee].dof.flexion)
    const up=local('pelvis',[0,1,0])
    const lateral=hinge.clone().projectOnPlane(up).normalize()
    axis(hip,s,lateral.clone(),'hipExtend','hipFlex')
    axis(hip,s,lateral.cross(up).multiplyScalar(sign),'hipOut','hipIn')
    axis(knee,s,hinge,'kneeFlex','kneeExtend')
    axis(ankle,s,local(knee,joints[ankle].dof.dorsiflexion),'ankleFlex','ankleExtend')
  }
  axis('spine_01','',local('pelvis',[1,0,0]),'abs','back')
  axis('spine_01',torque('spine_01').dot(local('pelvis',[0,0,-1]))>0?'l':'r',local('pelvis',[0,0,-1]),'lateral','lateral')
  axis('neck_01','',local('spine_05',[1,0,0]),'neckFlex','neckExtend')
  // Keep antagonists available to the picker when the optimizer returned zero.
  for(const [action,list] of Object.entries(groups)){
    const bilateral=['abs','back','neckFlex','neckExtend'].includes(action)
    for(const group of list)for(const side of bilateral?['']:sides)record(group,side,0)
  }
  const rows=Object.values(results).sort((a,b)=>b.value-a.value)
  return {rows,weight,com,left,sites,reactions,contacts,moments,residual,unbalanced,floating}
}
