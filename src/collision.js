// Overlapping spheres in the rig's local frames (measurements in mm).
// Separate rows span the palm, toes and chest so turning a hand or foot
// changes its contact surface even if the wrist or ankle stays put.
export function bodyParts({point}){
  const parts=[]
  function part(id,side='',joint=id){
    const balls=[]
    const suffix=side?'_'+side:''
    parts.push({id,side,balls})
    return (x,y,z,r,frame=joint)=>{
      const center=point(frame+suffix,[(side==='r'?-x:x)/1000,y/1000,z/1000])
      balls.push({center,r:r/1000,joint:frame+suffix})
    }
  }
  const head=part('head')
  head(0,68,0,96)
  head(0,99,53,52)
  head(0,15,51,65)
  const neck=part('neck','','neck_01')
  neck(0,16,0,60)
  neck(0,12,0,54,'neck_02')
  const trunk=part('torso')
  const seat=part('pelvis')
  for(const x of [-1,1]){
    seat(x*65,-20,42,90)
    seat(x*77,-33,8,72)
    seat(x*53,43,56,86)
    trunk(x*43,30,30,87,'spine_01')
    trunk(x*38,36,14,87,'spine_02')
    trunk(x*45,39,14,93,'spine_03')
    trunk(x*49,34,32,104,'spine_04')
    trunk(x*48,0,47,105,'spine_05')
    trunk(x*54,64,32,83,'spine_05')
    trunk(x*67,-33,105,73,'spine_05')
    trunk(x*58,-41,-3,66,'spine_05')
    trunk(x*64,22,44,80,'spine_03')
    trunk(x*61,-12,-1,66,'spine_03')
    trunk(x*47,-28,-36,65,'spine_03')
  }
  for(const s of ['l','r']){
    const leg=part('thigh',s)
    leg(0,-54,-4,77)
    leg(-3,-128,0,80)
    leg(-5,-204,2,78)
    leg(-8,-272,0,71)
    leg(-10,-335,0,59)
    leg(-12,-391,3,55)
    leg(17,-234,20,61)
    leg(19,-191,31,57)
    const calf=part('shin',s)
    calf(0,0,2,54)
    calf(0,-63,-9,53)
    calf(0,-126,-18,59)
    calf(-1,-184,-17,49)
    calf(-2,-243,-11,42)
    calf(-1,-296,-9,42)
    calf(-2,-342,-7,38)
    calf(-4,-385,-4,30)
    const foot=part('foot',s)
    foot(0,-22,-13,40)
    foot(-9,-42,-23,30)
    foot(12,-29,22,41)
    foot(28,-38,55,39)
    for(const x of [-24,0,24]){
      foot(46+x,-49,88,28)
      foot(x,-1,8,22,'toes')
      foot(x+3,0,x===24?28:36,20,'toes')
      if(x<24)foot(x+4,0,x===0?49:55,17,'toes')
    }
    const arm=part('arm',s,'upper_arm')
    arm(3,-23,0,55)
    arm(15,-89,-2,49)
    arm(27,-150,-4,45)
    arm(37,-202,-8,40)
    arm(45,-245,-10,36)
    const forearm=part('forearm',s)
    forearm(0,0,0,37)
    forearm(9,-52,8,42)
    forearm(18,-104,17,40)
    forearm(26,-152,29,33)
    forearm(32,-197,41,33)
    forearm(37,-232,50,32)
    const hand=part('hand',s)
    hand(0,-9,3,24)
    hand(32,-21,13,22)
    hand(42,-30,18,20)
    hand(59,-55,31,16)
    hand(68,-73,45,15)
    hand(6,-143,72,13)
    hand(28,-151,76,13)
    hand(55,-135,63,13)
    hand(55,-115,39,16)
    hand(-17,-125,52,13)
    for(const x of [-16,9,34]){
      hand(x,-48,13,22)
      hand(x+1,-79,21,19)
      hand(x+5,-109,34,19)
      hand(x+8,-130,49,14)
      if(x>=0)hand(x+12,-147,62,16)
    }
  }
  return parts
}

// Neighbouring segments share tissue at a joint. Trim that end of the
// contact test, keeping the distal portions free to hit the parent.
function pair(a,b){
  if(a.id==='head'&&b.id==='neck'||a.id==='neck'&&b.id==='torso'||a.id==='torso'&&b.id==='pelvis')return
  if(a.side&&a.side===b.side){
    if(a.id==='thigh'&&b.id==='shin')return [a.balls.slice(0,3),b.balls.slice(4)]
    if(a.id==='shin'&&b.id==='foot')return [a.balls.slice(0,6),b.balls.slice(4)]
    if(a.id==='arm'&&b.id==='forearm')return [a.balls.slice(0,2),b.balls.slice(4)]
    if(a.id==='forearm'&&b.id==='hand')return [a.balls.slice(0,4),b.balls.slice(2)]
  }
  if(a.id==='pelvis'&&b.id==='thigh')return [a.balls,b.balls.slice(3,6)]
  if(a.id==='torso'&&b.id==='arm')return [a.balls,b.balls.slice(2)]
  if(a.id==='torso'&&b.id==='thigh')return [a.balls,b.balls.slice(2)]
  return [a.balls,b.balls]
}

function label(part){
  const side=part.side==='l'?'left ':part.side==='r'?'right ':''
  return side+(part.id==='arm'?'upper arm':part.id)
}

// Closest approach of two moving spheres. Use relative velocity to catch
// contact even when the start and end of an edit are both clear.
function intersects(u,v){
  const r=u.r+v.r
  let x=u.center.x-v.center.x,y=u.center.y-v.center.y,z=u.center.z-v.center.z
  if(u.delta){
    const dx=u.delta.x-v.delta.x,dy=u.delta.y-v.delta.y,dz=u.delta.z-v.delta.z
    const speed2=dx*dx+dy*dy+dz*dz
    if(speed2>1e-16){
      const t=Math.max(0,Math.min(1,(x*dx+y*dy+z*dz)/speed2))
      x-=t*dx;y-=t*dy;z-=t*dz
    }
  }
  return x*x+y*y+z*z<r*r
}

function firstContact(parts,previous){
  for(let i=0;i<parts.length;i++){
    const a=parts[i]
    if(previous)a.balls.forEach((u,k)=>{
      u.delta=u.center.clone().sub(previous[i].balls[k].center)
    })
    for(let j=0;j<i;j++){
      const b=parts[j]
      const clouds=pair(b,a)
      if(!clouds)continue
      for(const u of clouds[0])for(const v of clouds[1]){
        if(intersects(u,v))return [label(b),label(a)]
      }
    }
  }
}

// Use the nearest pair of surfaces on each limb for the posture solver.
export function constraints(state){
  const parts=bodyParts(state),rows=[]
  for(let i=0;i<parts.length;i++)for(let j=0;j<i;j++){
    const clouds=pair(parts[j],parts[i])
    if(!clouds)continue
    let best=.005,row
    for(const a of clouds[0])for(const b of clouds[1]){
      const r=a.r+b.r,d=a.center.distanceToSquared(b.center)
      if(d>=(r+best)**2)continue
      best=Math.sqrt(d)-r
      row={a,b,normal:a.center.clone().sub(b.center).normalize(),gap:best}
    }
    if(row)rows.push(row)
  }
  return rows
}

export function collision(state){
  return firstContact(bodyParts(state))
}

// Single-axis edits use short arcs, then sweep each contact volume along
// each chord. Return the last clear whole degree without mutating history.
export function limitEdit(rig,angles,joint,axis,target){
  const local={...angles[joint]}
  const candidate={...angles,[joint]:local}
  let value=local[axis]??0
  const direction=Math.sign(target-value)
  let previous=bodyParts(rig.solve(angles))
  while(value!==target){
    local[axis]=Math.abs(target-value)<=2?target:value+direction*2
    const next=bodyParts(rig.solve(candidate))
    const hit=firstContact(next,previous)
    if(hit){
      if(Math.abs(local[axis]-value)>1){
        local[axis]=value+direction
        if(!firstContact(bodyParts(rig.solve(candidate)),previous))value=local[axis]
      }
      return {value,hit}
    }
    value=local[axis]
    previous=next
  }
  return {value}
}

// Test a continuous series of short chords with the same swept volumes
// used by manual edits. Test in pelvis space to ignore whole-body rotation.
export function clearPath(rig,anglesAt,steps){
  let previous
  for(let i=0;i<=steps;i++){
    const parts=bodyParts(rig.solve({...anglesAt(i/steps),root:undefined}))
    if(firstContact(parts,previous))return false
    previous=parts
  }
  return true
}
