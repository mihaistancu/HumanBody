// Measure directions in world space so shoulder motion cannot hide behind
// a constant wrist angle. Use distal bone origins as finger landmarks.
export function warriorAlignment({data:d,byId,axes}){
  const h=byId.head*9,initial=d.xmat.slice(h,h+9),q=d.qpos.slice()
  const pick=pattern=>axes.flatMap((a,i)=>pattern.test(a.name)?[i+7]:[])
  const joints=pick(/^neck_/)
  const neck=pick(/^neck_.*side_bend/),digits=pick(/^(index|middle|ring|little)_/)
  const arms=['l','r'].map(side=>7+axes.findIndex(a=>a.name==='upper_arm_'+side+'_rotation'))
  const wrists=['l','r'].map(side=>({
    w:byId['hand_'+side]*3,f:byId['middle_03_'+side]*3,sign:side==='l'?1:-1
  }))
  const deg=180/Math.PI
  return ()=>{
    let dot=0
    for(let i=0;i<9;i++)dot+=initial[i]*d.xmat[h+i]
    const head=deg*Math.acos(Math.max(-1,Math.min(1,(dot-1)/2)))
    const hands=wrists.map(({w,f,sign})=>{
      const x=d.xpos
      return deg*Math.atan2(Math.hypot(x[f+1]-x[w+1],x[f+2]-x[w+2]),sign*(x[f]-x[w]))
    })
    const bend=deg*Math.max(...neck.map(j=>Math.abs(d.qpos[j])))
    const curl=deg*Math.max(...digits.map(j=>Math.abs(d.qpos[j]-q[j])))
    const joint=deg*Math.max(...joints.map(j=>Math.abs(d.qpos[j]-q[j])))
    // qfrc_constraint also includes arm/head contacts. Only count actual
    // mjCNSTR_LIMIT_JOINT rows. One free root precedes the scalar hinges.
    let limit=0
    const types=d.efc_type,ids=d.efc_id,forces=d.efc_force
    for(let i=0;i<d.nefc;i++)if(types[i]===3&&joints.includes(ids[i]+6))
      limit=Math.max(limit,Math.abs(forces[i]))
    const rotation=arms.map(j=>deg*(d.qpos[j]-q[j]))
    return {head,hands,bend,curl,joint,limit,rotation}
  }
}
