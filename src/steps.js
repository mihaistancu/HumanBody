import {Vector3,MathUtils} from 'three'
import {grounded} from './balance.js'
import {massDistribution} from './mechanics.js'
import {plant} from './plant.js'
import {clearPath,collision} from './collision.js'

const {clamp,lerp}=MathUtils
const smooth=(t,a=0,b=1)=>MathUtils.smoothstep(t,a,b)
const flat=p=>new Vector3(p.x,0,p.z)
const horizontal=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const height=(s,i)=>s.landmarks[i].center.y-s.landmarks[i].r-s.floor
const at=(s,i)=>s.landmarks[i].center.clone().setY(height(s,i))
const identifiers=s=>s.landmarks.map((_,i)=>i)
function pair(s,id){
  return identifiers(s).filter(i=>s.landmarks[i].joint===id)
}
function group(s,id){
  return pair(s,id).sort((a,b)=>height(s,a)-height(s,b))
}
function frameTasks(base){
  return {base,goals:new Map(),support:new Set(),clearance:new Map()}
}

// Choose one stance leg. Its forefoot or heel is the same material point
// throughout the transfer. First unload the other leg, then lift, swing,
// land and accept weight. Traverse the same phases backwards to set down
// a free leg after a standing balance.
function stride(rig,start,end,kg,load){
  const a=start.state,b=end.state
  const feet=['foot_l','foot_r']
  if([a,b].some(s=>s.near.some(x=>!feet.includes(x.joint))))return
  const down=(s,id)=>height(s,group(s,id)[0])<.021
  const stance=feet.filter(id=>down(a,id)&&down(b,id)).sort((l,r)=>{
    const score=id=>a.world[id].angleTo(b.world[id])-.02*((start.angles['shin_'+id.at(-1)]?.flexion||0)+(end.angles['shin_'+id.at(-1)]?.flexion||0))
    return score(l)-score(r)
  })[0]
  if(!stance)return
  const free=feet.find(id=>id!==stance)
  const [heel,ball]=pair(a,stance)
  const pivot=Math.max(height(a,heel),height(b,heel))<.021?heel:ball
  if(Math.max(height(a,pivot),height(b,pivot))>.025)return
  const other=pivot===heel?ball:heel
  const [back,front]=pair(a,free)
  const offset=flat(at(a,pivot).sub(at(b,pivot)))
  const target=i=>at(b,i).add(offset)
  const source=i=>at(a,i)
  const takeoff=down(a,free),land=down(b,free)
  const length=Math.max(...[back,front].map(i=>horizontal(source(i),target(i))))
  const step=takeoff!==land||(land&&length>.003)
  const lift=takeoff?.33:0,drop=land?.67:1
  const center=(s,shift)=>flat(massDistribution(rig,s,kg,load).com).add(shift)
  const c0=center(a,new Vector3()),c1=center(b,offset)
  return t=>{
    const tasks=frameTasks(pivot),{goals,support,clearance}=tasks
    const u=smooth(t,lift,drop)
    const time=step?smooth(t,lift+.06,drop-.06):t
    const fixed=source(pivot).lerp(target(pivot),time)
    goals.set(pivot,fixed)
    support.add(pivot)
    const roll=source(other).lerp(target(other),time)
    // Let a loaded foot roll about the chosen pivot during a long reach.
    goals.set(other,roll)
    if(roll.y<.018)support.add(other)
    const f=step?smooth(t,lift+.07,drop-.07):t
    const width=horizontal(source(back).lerp(target(back),f),fixed)
    const reach=step&&takeoff&&land?smooth(width,.45,1.40)*smooth(t,0,.32)*(1-smooth(t,.68,1)):0
    tasks.bend=reach
    tasks.stance=stance.at(-1)
    const rollOff=smooth(reach,.16,.6)
    roll.weight=lerp(.08,.00002,rollOff)
    roll.vertical=lerp(.2,.002,rollOff)
    if(reach>.4){
      roll.y+=.045*rollOff
      support.delete(other)
    }
    if(takeoff&&land){
      const h=step?(.048+Math.min(.075,length*.11))*Math.sin(Math.PI*clamp((t-lift)/(drop-lift),0,1))**2:0
      for(const i of [back,front]){
        const v=source(i).lerp(target(i),f)
        v.y+=h
        v.weight=h>.01?.25:1
        if(i===front){
          v.weight=lerp(v.weight,.00001,rollOff)
          v.vertical=lerp(1,.0001,rollOff)
          v.y+=.04*rollOff
        }
        goals.set(i,v)
        if(h<1e-6&&v.y<.018)support.add(i)
      }
    }else if(takeoff||land){
      const phase=takeoff?u:1-u
      const hold=1-smooth(phase,0,.26)
      for(const i of [back,front]){
        if(hold>0){
          const v=takeoff?source(i):target(i)
          v.y+=.10*smooth(phase,0,.23)
          v.weight=v.vertical=hold
          goals.set(i,v)
        }else clearance.set(i,.07*Math.min(1,phase*4,(1-phase)*6))
      }
    }
    if(step){
      const mid=fixed.clone().lerp(roll,(1-rollOff)*.45)
      tasks.com=mid.lerp(c0,1-smooth(t,0,lift||.24)).lerp(c1,smooth(t,land?drop:.76,1))
    }
    return tasks
  }
}

function placeFrame(rig,f,tasks,kg,load,endpoint){
  const guess={...f.angles}
  if(tasks.bend&&!tasks.seeded){
    tasks.seeded=true
    const s=tasks.stance
    const n=tasks.bend
    function bend(id,axis,target){
      guess[id]={...guess[id],[axis]:lerp(guess[id]?.[axis]||0,target,n)}
    }
    bend('shin_'+s,'flexion',128)
    bend('thigh_'+s,'flexion',76)
    bend('thigh_'+s,'abduction',40)
    bend('thigh_'+s,'rotation',42)
    bend('foot_'+s,'dorsiflexion',33)
    const r=s==='l'?'r':'l'
    bend('thigh_'+r,'abduction',62)
    bend('shin_'+r,'flexion',2)
    bend('spine','flexion',23)
    bend('spine','side_bend',s==='l'?35:-35)
    bend('root','side_bend',s==='l'?10:-10)
  }
  const angles=endpoint?f.angles:plant(rig,guess,tasks,kg,load)
  const result=grounded(rig,angles||f.angles,kg,load)
  const {state}=result
  const goal=tasks.goals.get(tasks.base)
  const delta=goal.clone().sub(at(state,tasks.base))
  const x=delta.x,z=delta.z
  const locks=[]
  for(const i of tasks.support){
    const p=tasks.goals.get(i)
    const error=p.x==null?0:horizontal(at(state,i).add(delta),p)
    locks.push({i,error})
  }
  return {...f,angles:result.angles,x,z,locks,state,support:result.support,lean:result.lean,tasks}
}

export function footholds(rig,frames,kg,load,between){
  const start=grounded(rig,frames[0].angles,kg,load),end=grounded(rig,frames.at(-1).angles,kg,load)
  if(start.state.near.filter(s=>s.name.startsWith('palm')).length===2&&start.state.near.some(s=>s.name.startsWith('foot'))&&
     end.state.near.every(s=>s.name.startsWith('palm'))&&end.state.p.pelvis.y-end.state.floor>.85){
    return press(rig,start,end,kg,load,between)
  }
  const allFours=end.state.near.filter(s=>s.name.startsWith('palm')).length===2&&end.state.near.filter(s=>s.name.startsWith('foot')).length===2
  if(start.state.near.length===2&&start.state.near.every(s=>s.name.startsWith('foot'))&&allFours){
    const path=assisted(rig,start,end,kg,load,between,true)
    if(path)return path
  }
  const walk=stride(rig,start,end,kg,load)
  if(frames.length<2)return frames
  if(!walk||frames.some(f=>f.cut)||frames.some(f=>f.angles.root?.flexion>65))return floorRoute(rig,frames,kg,load,between)
  const wide=({state:s})=>Math.abs(s.feet[0][0].x-s.feet[1][0].x)>.72
  const span=s=>s.state.feet[0][0].clone().sub(s.state.feet[1][0])
  if((wide(start)||wide(end))&&horizontal(span(start),span(end))>.025){
    const path=assisted(rig,start,end,kg,load,between)
    if(path)return path
  }
  const total=frames.at(-1).time
  if(!total)return frames
  const points=[]
  for(let i=0;i<frames.length;i++){
    const f=frames[i],t=f.time/total
    points.push(placeFrame(rig,f,walk(t),kg,load,!i||i===frames.length-1))
  }
  return refine(rig,points,kg,load,between)
}

function refine(rig,points,kg,load,between){
  for(const width of [3,1]){
    points=points.map((p,i)=>{
      if(!i||i===points.length-1||p.cut||points[i+1].cut)return p
      const left=points[Math.max(0,i-width)],right=points[Math.min(i+width,points.length-1)]
      const angles=between(left,right).sample(.5)
      const guess=between(p,{angles,state:rig.solve(angles)}).sample(.72)
      const candidate=placeFrame(rig,{angles:guess,time:p.time},p.tasks,kg,load)
      if(collision(candidate.state))return p
      if(candidate.locks.some(l=>l.error>.006)&&!p.locks.some(l=>l.error>.006))return p
      return candidate
    })
  }
  return finish(rig,points,between,kg,load)
}

// A stance can roll from the heel to the ball or from the fingers onto
// the palm. At least one material point must stay planted during the roll.
function pivots(a,b){
  const best=new Map()
  for(const [i,{joint}] of a.state.landmarks.entries()){
    if(!/^(foot|hand)_/.test(joint)||height(a.state,i)>.021||height(b.state,i)>.021)continue
    const u=world(a,i),v=world(b,i)
    const error=horizontal(u,v)
    if(!best.has(joint)||best.get(joint).error>error)best.set(joint,{i,u,v,error})
  }
  return [...best.values()]
}
function world(f,i){
  return at(f.state,i).add(new Vector3(f.x,0,f.z))
}
function center(f){
  return f.state.p.pelvis.clone().add(new Vector3(f.x,-f.state.floor,f.z))
}

// Re-project long chords before playback. Even two balanced keyframes
// can have an unsupported midpoint, especially at hand-off to the seat.
function middle(rig,a,b,arc,locks,kg,load){
  const angles=arc.sample(.5),time=(a.time+b.time)/2
  const x=(a.x+b.x)/2,z=(a.z+b.z)/2
  const raw={...grounded(rig,angles,kg,load),x,z,time}
  const indices=locks.map(l=>l.i)
  const tasks=frameTasks(indices[0])
  for(const i of identifiers(a.state)){
    const u=world(a,i),v=world(b,i)
    if(indices.includes(i)||Math.min(u.y,v.y)<=.021&&Math.max(u.y,v.y)<.06&&horizontal(u,v)<.008){
      tasks.base??=i
      tasks.goals.set(i,u.lerp(v,.5))
      if(u.y<=.021)tasks.support.add(i)
    }else if(Math.max(u.y,v.y)<.05){
      tasks.goals.set(i,{y:(u.y+v.y)/2})
    }
  }
  if(tasks.base===undefined||!tasks.support.size)return raw
  const com=f=>massDistribution(rig,f.state,kg,load).com.add(new Vector3(f.x,0,f.z))
  tasks.com=com(a).lerp(com(b),.5)
  if(raw.lean<.0001)tasks.com=undefined
  return placeFrame(rig,{angles,time},tasks,kg,load)
}

function finish(rig,points,between,kg,load){
  let time=0
  const out=[]
  function append(f,cut,dt){
    time+=dt
    const {angles,x,z}=f
    const anchors=[]
    // Store low material points in world coordinates. Reevaluate the
    // pivot after the final balance correction on every displayed frame.
    for(const [i,s] of f.state.landmarks.entries()){
      if(height(f.state,i)>.03)continue
      const p=world(f,i)
      anchors.push({i,x:p.x,z:p.z,h:p.y,limb:/^(hand|foot)_/.test(s.joint)})
    }
    out.push({angles,x,z,time,cut,anchors,kg,load})
  }
  function visit(a,b,depth=0){
    const arc=between(a,b)
    const locks=pivots(a,b)
    const travel=center(a).distanceTo(center(b))
    const slip=locks.some(l=>l.error>.006)
    if(!b.cut&&!slip&&depth<5&&(arc.span>4||travel>.04)){
      const mid=middle(rig,a,b,arc,locks,kg,load)
      if(center(mid).distanceTo(center(a).lerp(center(b),.5))<.055&&
         !collision(mid.state)&&between(a,mid).span<arc.span+3&&between(mid,b).span<arc.span+3){
        visit(a,mid,depth+1)
        visit(mid,b,depth+1)
        return
      }
    }
    const cut=b.cut||slip||travel>.20||arc.span>42||!clearPath(rig,arc.sample,Math.max(1,Math.ceil(arc.limb/2)))
    append(b,cut,cut?540:Math.max(b.time-a.time,arc.span*1000/85,travel*1000/.83))
  }
  append(points[0],false,0)
  for(let i=1;i<points.length;i++)visit(points[i-1],points[i])
  return out
}

// For a stance wider than a controlled single-leg reach, lower the
// torso, set the hands down and step one foot at a time between them.
function assisted(rig,start,end,kg,load,between,back=false){
  const a=start.state,b=end.state
  const legs=['foot_l','foot_r'].map(id=>pair(a,id))
  if(legs.some(ids=>[a,b].some(s=>Math.min(...ids.map(i=>height(s,i)))>.021)))return
  const center=s=>flat(at(s,legs[0][0]).lerp(at(s,legs[1][0]),.5))
  const origin=center(a),shift=origin.clone().sub(center(b))
  const hands=['hand_l','hand_r'].map(id=>pair(a,id))
  if(back){
    const [l,r]=hands
    shift.copy(origin).sub(flat(at(b,l[0]).lerp(at(b,r[0]),.5)))
    shift.z+=.48
  }
  const reach={root:{flexion:78},spine:{flexion:27},neck:{flexion:-22}}
  for(const s of ['l','r']){
    reach['upper_arm_'+s]={flexion:95,abduction:15,rotation:-30}
    reach['radius_'+s]={supination:-146}
    reach['hand_'+s]={flexion:-85}
    reach['thigh_'+s]={flexion:122,abduction:16,rotation:6}
    reach['shin_'+s]={flexion:106,rotation:-20}
    reach['foot_'+s]={dorsiflexion:34}
  }
  const prep={angles:reach,state:rig.solve(reach)}
  const enter=between(start,prep),exit=between(end,prep)
  const points=[]
  for(let n=0;n<=100;n++){
    const t=n/100
    const u=smooth(t,0,.32)-smooth(t,.68,1)
    const tasks=frameTasks(back&&t>.32?hands[0][0]:legs[t<.5?1:0][1])
    const {support,goals}=tasks
    const angles=t<=.5?enter.sample(u):exit.sample(u)
    for(const [j,ids] of legs.entries()){
      const l=.35+.16*j
      const step=smooth(t,l+.025,l+.115)
      const h=.1*Math.sin(Math.PI*clamp((t-l)/.14,0,1))**2
      for(const i of ids){
        const pos=at(a,i).lerp(at(b,i).add(shift),step)
        pos.y+=h
        const rise=(1-smooth(Math.abs(pos.x-origin.x),.1,.48))*smooth(u,.52,.9)*(back?1-step:1)
        if(i===ids[0]&&rise>.05){
          pos.y+=.10*rise
          pos.weight=lerp(1,.00001,smooth(rise,.10,.55))
        }
        goals.set(i,pos)
        if(pos.y<.021&&h<1e-6)support.add(i)
      }
      const s=j===0?'l':'r'
      if(back){
        const d=smooth(t,l,l+.14)
        const leg=between(prep,end).sample(d)
        if(t>=l)for(const part of ['thigh_','shin_','foot_','toes_'])angles[part+s]=leg[part+s]||{}
        const heel=goals.get(ids[0])
        if(d>0&&d<1){
          heel.y+=.075*Math.sin(Math.PI*d)
          heel.weight=.001
          heel.vertical=.15
        }
        continue
      }
      const width=Math.abs(goals.get(ids[0]).x-origin.x)
      const spread=smooth(width,.09,.63)*u
      const thigh=angles['thigh_'+s],shin=angles['shin_'+s]
      thigh.abduction=lerp(thigh.abduction,42,spread)
      thigh.flexion-=42*spread
      shin.flexion-=95*spread
      angles['foot_'+s].inversion=(angles['foot_'+s].inversion||0)+28*spread
    }
    const contact=smooth(t,.16,.29)-(back?0:smooth(t,.71,.84))
    const pressure=smooth(t,.29,.345)-smooth(t,.655,.71)
    const off=smooth(t,.31,.36)-2*smooth(t,.47,.54)+smooth(t,.64,.69)
    const feet=new Vector3()
    for(const [j,[heel,ball]] of legs.entries()){
      const ratio=(1+(j?1:-1)*off)*.5
      feet.addScaledVector(goals.get(heel).clone().lerp(goals.get(ball),.92),ratio)
    }
    const palms=new Vector3()
    for(const [j,[palm,finger]] of hands.entries()){
      if(contact>0){
        const goal=back?at(b,palm).add(shift):origin.clone().add(new Vector3(j?-.33:.33,0,.4))
        goal.y+=.33*(1-contact)
        goal.weight=goal.vertical=contact**5
        palms.addScaledVector(goal,.5)
        goals.set(palm,goal)
        const tip=back?goal.clone().add(at(b,finger).sub(at(b,palm))):goal.clone().add(new Vector3(j?-.014:.014,.005,.114))
        tip.weight=.06*goal.weight
        tip.vertical=goal.vertical*.25
        goals.set(finger,tip)
        if(contact===1)support.add(palm)
      }
    }
    const rest=t<.5?massDistribution(rig,a,kg,load).com:massDistribution(rig,b,kg,load).com.add(shift)
    const balance=feet.lerp(palms,.63)
    balance.x=lerp(balance.x,0,.61)
    tasks.com=rest.lerp(feet.clone().set(origin.x,0,origin.z+lerp(.138,.075,smooth(Math.abs(goals.get(legs[0][0]).x-origin.x),.25,.5))),u).lerp(balance,pressure)
    if(back){
      const ready=origin.clone().add(new Vector3(0,0,.135))
      tasks.com=massDistribution(rig,a,kg,load).com.lerp(ready,smooth(t,0,.29)).lerp(balance,smooth(t,.29,.35)).lerp(massDistribution(rig,b,kg,load).com.add(shift),smooth(t,.65,1))
    }
    const f={time:t*5000,angles:n===0?start.angles:n===100?end.angles:angles}
    points.push(placeFrame(rig,f,tasks,kg,load,!n||n===100))
  }
  return refine(rig,points,kg,load,between)
}
// Lay out contact intervals in floor coordinates. Use one material point
// (heel, ball, palm, knee, etc.) per support. The center of pressure may
// travel around that pivot without dragging the model along with it.
function floorRoute(rig,frames,kg,load,between){
  const states=frames.map(f=>grounded(rig,f.angles,kg,load).state)
  const last=frames.length-1
  const tracks=[]
  const a=states[0],b=states[last]
  const ids=new Set(a.landmarks.map(s=>s.joint))
  const members=states.map(()=>[])
  for(const id of ids){
    const indices=pair(a,id)
    let active
    for(const [j,s] of states.entries()){
      const h=Math.min(...indices.map(i=>height(s,i)))
      if(h>.024)continue
      if(!/^(foot|hand)/.test(id)&&!s.near.some(v=>v.joint===id)&&h>.001)continue
      if(!active||j-active.end>3||frames[j].cut){
        active={start:j,id,indices}
        tracks.push(active)
      }
      active.end=j
    }
  }
  for(const c of tracks){
    const cost=i=>{
      if(c.id.startsWith('hand')&&a.landmarks[i].name.startsWith('palm')&&
        ((!c.start&&height(a,i)<.02)||(c.end===last&&height(b,i)<.02)))return -1
      let value=0
      for(let j=c.start;j<=c.end;j++)value+=height(states[j],i)
      return value
    }
    c.i=c.indices.slice().sort((i,j)=>cost(i)-cost(j))[0]
    for(let j=c.start;j<=c.end;j++)members[j].push(c)
  }
  // Estimate the separation between consecutive footfalls from the rough
  // path. Refit the pelvis and limbs to the fixed anchors below.
  const offsets=[new Vector3()]
  for(let j=1;j<=last;j++){
    const prev=states[j-1],s=states[j]
    const common=members[j].filter(c=>c.start<j)
    const delta=new Vector3()
    for(const c of common)delta.add(at(prev,c.i).sub(at(s,c.i)))
    if(!common.length)delta.subVectors(prev.p.pelvis,s.p.pelvis)
    offsets.push(offsets[j-1].clone().add(flat(delta).divideScalar(common.length||1)))
  }
  const full=tracks.filter(c=>!c.start&&c.end===last)
  const primary=full.find(c=>c.id.startsWith('hand'))||full[0]
  if(primary)offsets[last]=flat(at(a,primary.i).sub(at(b,primary.i)))
  for(const c of tracks){
    const {start,end,i}=c
    const loc=j=>at(states[j],i).add(offsets[j])
    const anchor=new Vector3()
    for(let j=start;j<=end;j++)anchor.add(loc(j))
    anchor.divideScalar(end-start+1)
    c.point=!start?loc(0):end===last?loc(last):anchor
    if(!start&&end===last&&horizontal(c.point,loc(last))>.002){
      c.to=loc(last)
      const foot=c.id.startsWith('foot')
      const when=foot?(c.id.endsWith('l')?.37:.64):.15
      c.mid=Math.round(last*when)
      c.radius=Math.max(2,Math.round(last*(foot?.128:.115)))
    }
  }
  const points=[]
  for(const [j,state] of states.entries()){
    const tasks=frameTasks(),{support,goals,clearance}=tasks
    const contacts=members[j].sort((a,b)=>(b.end-b.start)-(a.end-a.start))
    const primaryContact=primary||contacts[0]
    for(const c of contacts){
      const {i,point,to}=c
      const phase=to?clamp(.5+(j-c.mid)/(2*c.radius),0,1):0
      const swinging=phase>0&&phase<1&&contacts.some(other=>other!==c&&(!other.to||Math.abs(j-other.mid)>=other.radius))
      const pos=point.clone()
      if(to)pos.lerp(to,smooth(phase,.24,.76))
      const rise=swinging?.115*Math.sin(Math.PI*phase)**2:0
      pos.y=Math.min(.016,height(state,i))+rise
      const fixed=/^(foot|hand)/.test(c.id)||c===primaryContact
      goals.set(i,fixed?pos:{y:pos.y})
      if(!swinging){
        support.add(i)
        if(fixed&&(tasks.base===undefined||c===primary))tasks.base=i
      }
      for(const k of c.indices)if(k!==i){
        const h=height(state,k)
        clearance.set(k,Math.max(rise,Math.min(.045,h)))
        if(c.id.startsWith('foot')&&h<.04){
          const first=states[c.start],end=states[c.end]
          const sole=pos.clone().add(at(first,k).sub(at(first,i)).lerp(at(end,k).sub(at(end,i)),to?smooth(phase,.24,.76):(j-c.start)/Math.max(1,c.end-c.start)))
          if(sole.y<.03&&sole.y>=0){
            goals.set(k,sole)
            if(!swinging&&sole.y<.018)support.add(k)
          }
        }
        if(c.id.startsWith('hand')&&height(state,k)<.05){
          const yaw=(s)=>at(s,k).sub(at(s,i))
          const tip=pos.clone().add(yaw(states[c.start]).lerp(yaw(states[c.end]),to?smooth(phase,.24,.76):(j-c.start)/Math.max(1,c.end-c.start)))
          tip.y=Math.max(tip.y,rise)
          tip.weight=.06
          tip.vertical=.3
          goals.set(k,tip)
        }
      }
    }
    if(tasks.base===undefined){
      const i=contacts[0].i
      goals.set(i,contacts[0].point)
      support.add(i)
      tasks.base=i
    }
    // Clear the ground before traveling to or from a new anchor.
    for(const c of tracks){
      const d=Math.max(c.start-j,j-c.end)
      if(d<1||d>6||goals.has(c.i)||!/^(foot|hand)/.test(c.id))continue
      const pos=c.point.clone()
      pos.y=.065*smooth(d,0,5)
      pos.weight=pos.vertical=(1-smooth(d,0,7))**3
      goals.set(c.i,pos)
      for(const k of c.indices)clearance.set(k,pos.y)
    }
    for(const [i,s] of state.landmarks.entries()){
      if(!goals.has(i)&&!clearance.has(i)&&/^(hand|foot)/.test(s.joint))clearance.set(i,.04)
    }
    const f=frames[j]
    points.push(placeFrame(rig,f,tasks,kg,load,!j||j===last))
  }
  return refine(rig,points,kg,load,between)
}
// Move the shoulders over the wrists before lifting the second foot.
// The first leg provides a counterweight as the hips rise.
function press(rig,start,end,kg,load,between){
  const a=start.state,b=end.state
  const hands=['hand_l','hand_r'].map(id=>pair(a,id))
  const feet=['foot_l','foot_r'].map(id=>pair(a,id))
  const base=hands[0][0]
  const origin=flat(at(a,base).sub(at(b,base)))
  const target=i=>at(b,i).add(origin)
  const arc=between(start,end)
  const points=[]
  for(let n=0;n<=84;n++){
    const t=n/84
    const tasks=frameTasks(base),{support,goals,clearance}=tasks
    const u=smooth(t,.14,.95),angles=arc.sample(u)
    for(const [j,ids] of hands.entries()){
      const phase=j?clamp(t/.21,0,1):0
      const lift=.085*Math.sin(Math.PI*phase)**2
      for(const i of ids){
        const p=at(a,i).lerp(target(i),j?smooth(phase,.2,.8):u)
        p.y+=lift
        goals.set(i,p)
        if(lift<.001)support.add(i)
      }
    }
    for(const [j,[heel,ball]] of feet.entries()){
      const h=smooth(t,j?.49:.22,j?.64:.40)
      if(h<1){
        const p=at(a,ball)
        p.y+=h*.18
        p.weight=p.vertical=(1-h)**2
        goals.set(ball,p)
        if(h<.02)support.add(ball)
      }
      clearance.set(heel,.055+h*.15)
      clearance.set(ball,h*.18)
      const s=j?'r':'l'
      angles['thigh_'+s].flexion=100*(1-smooth(t,j?.5:.2,j?.95:.64))
      angles['shin_'+s]={flexion:(j?52:18)*(smooth(t,.2,.43)-smooth(t,.46,.74))}
    }
    const mid=target(hands[0][0]).lerp(target(hands[1][0]),.5)
    const com=massDistribution(rig,a,kg,load).com
    com.x+=.145*(smooth(t,0,.045)-smooth(t,.17,.24))
    tasks.com=com.lerp(mid,smooth(t,.18,.50)).lerp(massDistribution(rig,b,kg,load).com.add(origin),smooth(t,.72,1))
    const f={time:t*4150,angles:n===0?start.angles:n===84?end.angles:angles}
    points.push(placeFrame(rig,f,tasks,kg,load,!n||n===84))
  }
  return refine(rig,points,kg,load,between)
}

// Crossed-leg hand balances can lower directly onto the seat. Release
// the arms sideways to make room for the shins, then settle the hands.
export function sitDown(rig,from,to,between){
  const {kg,load}=to
  const start=grounded(rig,from.angles,kg,load),end=grounded(rig,to.angles,kg,load)
  const a=start.state,b=end.state
  const open=pose=>{
    const angles={...pose}
    for(const s of ['l','r']){
      angles['upper_arm_'+s]={abduction:79,rotation:-14}
      angles['radius_'+s]={supination:-80}
    }
    return {angles,state:rig.solve(angles)}
  }
  const first=open({...start.angles,shin_l:{...start.angles.shin_l,flexion:91}})
  const second=open(end.angles)
  const enter=between(start,first),move=between(first,second),exit=between(second,end)
  const seat=a.landmarks.findIndex(s=>s.name==='seat')
  const hands=['hand_l','hand_r'].map(id=>pair(a,id))
  const points=[]
  for(let n=0;n<=90;n++){
    const t=n/90
    const u=smooth(t,0,.4)
    const angles=t<.4?enter.sample(u):t<.73?move.sample(smooth(t,.4,.73)):exit.sample(smooth(t,.73,1))
    const tasks=frameTasks(t<.155?hands[0][0]:seat)
    const {support,goals,clearance}=tasks
    const rest=at(a,seat)
    rest.y*=1-smooth(t,0,.145)
    goals.set(seat,rest)
    if(t>=.145)support.add(seat)
    const release=smooth(t,.16,.245)
    for(const ids of hands){
      for(const i of ids){
        if(release<1){
          const v=at(a,i)
          v.y+=.19*release
          v.weight=v.vertical=(1-release)**3
          goals.set(i,v)
          if(!release)support.add(i)
        }
        clearance.set(i,.08*release)
      }
    }
    for(const [i,s] of a.landmarks.entries())if(s.name.startsWith('foot'))clearance.set(i,.04)
    tasks.com=massDistribution(rig,a,kg,load).com.lerp(rest,smooth(t,.14,.21))
    const f={time:t*3800,angles:n===0?start.angles:n===90?end.angles:angles}
    points.push(placeFrame(rig,f,tasks,kg,load,!n||n===90))
  }
  return refine(rig,points,kg,load,between)
}

// Replace an interval that could not hold its contacts. Work in the
// coordinate system of the longest-lived support, then carry any change
// of landing position into the rest of the route.
export function transferSteps(rig,first,last,between,guide,clear=false){
  const {kg,load}=first
  const pose=f=>({...f,...grounded(rig,f.angles,kg,load)})
  const a={...pose(first),time:0},b=pose(last)
  const arc=between(a,b)
  const groups=new Map()
  for(const [i,s] of a.state.landmarks.entries()){
    if(!groups.has(s.joint))groups.set(s.joint,[])
    groups.get(s.joint).push(i)
  }
  const low=(s,i)=>height(s,i)<.021
  const shared=pivots(a,b)
  for(const [i,{joint}] of a.state.landmarks.entries()){
    if(/^(foot|hand)_/.test(joint)||!low(a.state,i)||!low(b.state,i))continue
    shared.push({i,error:horizontal(world(a,i),world(b,i))})
  }
  shared.sort((u,v)=>u.error-v.error)
  const base=shared[0]?.i
  if(base!==undefined){
    const shift=world(a,base).sub(world(b,base))
    b.x+=shift.x
    b.z+=shift.z
  }
  const start=i=>world(a,i),end=i=>world(b,i)
  const fixed=[],swings=[],liftOff=[],land=[]
  for(const [id,ids] of groups){
    const isLimb=/^(foot|hand)_/.test(id)
    const best=ids.find(i=>i===base)??ids.filter(i=>low(a.state,i)&&low(b.state,i))
      .sort((i,j)=>horizontal(start(i),end(i))-horizontal(start(j),end(j)))[0]
    if(best!==undefined&&(best===base||horizontal(start(best),end(best))<.003)){
      fixed.push(best)
      if(isLimb)for(const i of ids)if(i!==best&&low(a.state,i)&&low(b.state,i)&&horizontal(start(i),end(i))<.003)fixed.push(i)
    }else if(isLimb){
      const onA=ids.filter(i=>low(a.state,i)),onB=ids.filter(i=>low(b.state,i))
      if(onA.length&&onB.length)swings.push(ids)
      else if(onA.length)liftOff.push(ids)
      else if(onB.length)land.push(ids)
    }
  }
  const com=f=>massDistribution(rig,f.state,kg,load).com.add(new Vector3(f.x,0,f.z))
  const ca=com(a),cb=com(b)
  const steps=Math.max(6,swings.length*16,Math.ceil(arc.span/3),Math.ceil(center(a).distanceTo(center(b))/.024))
  const points=[a]
  for(let n=1;n<steps;n++){
    const t=n/steps
    const angles=guide?guide.sample(t):arc.sample(t)
    const tasks=frameTasks(base),{goals,support,clearance}=tasks
    tasks.margin=.003
    for(const i of fixed){
      goals.set(i,start(i).lerp(end(i),t))
      support.add(i)
    }
    function step(ids,phase,up,down){
      const h=.085*Math.sin(Math.PI*phase)**2
      const u=smooth(phase,.22,.78)
      for(const i of ids){
        const p=start(i).lerp(end(i),u)
        p.y+=h
        const held=(up&&phase<=.5&&low(a.state,i))||(down&&phase>.5&&low(b.state,i))
        if(held||up&&down){
          p.weight=p.vertical=held&&h<.02?1:.08
          goals.set(i,p)
          if(held&&h<.001){
            support.add(i)
            tasks.base??=i
          }
        }
        clearance.set(i,h)
      }
    }
    swings.forEach((ids,k)=>step(ids,clamp(t*swings.length-k,0,1),true,true))
    for(const ids of liftOff)if(t<.5)step(ids,t,true,false)
    for(const ids of land)if(t>=.5)step(ids,t,false,true)
    const f={angles,time:t*steps*35}
    if(tasks.base===undefined){
      const raw=grounded(rig,angles,kg,load)
      const i=raw.state.landmarks.findIndex((s,i)=>height(raw.state,i)<.001)
      tasks.base=i
      const v=at(raw.state,i).add(new Vector3(lerp(a.x,b.x,t),0,lerp(a.z,b.z,t)))
      goals.set(i,v)
      support.add(i)
    }
    if(clear){
      for(const [id,ids] of groups){
        if(!/^(foot|hand)_/.test(id))continue
        for(const i of ids)if(!goals.has(i)){
          const h=lerp(start(i).y,end(i).y,t)+.065*Math.sin(Math.PI*t)
          clearance.set(i,Math.min(.065,h))
        }
      }
    }else if(!swings.length&&fixed.length)tasks.com=ca.clone().lerp(cb,t)
    points.push(placeFrame(rig,f,tasks,kg,load))
  }
  points.push({...b,time:steps*35,cut:false})
  return finish(rig,points,between,kg,load)
}

// The balance solver allows a small height tolerance when sharing load.
// Remove it under two planted, open palms while the feet roll over the
// toes. Keep each contact's horizontal location and any raised foot.
function levelPalms(rig,f,kg,load){
  const s=f.state
  const palms=identifiers(s).filter(i=>s.landmarks[i].name.startsWith('palm')&&
    s.landmarks[i].r===0&&height(s,i)<.021)
  if(palms.length!==2||!palms.some(i=>height(s,i)>.001))return f
  const tasks=frameTasks(palms[0])
  for(const [i,{joint}] of s.landmarks.entries()){
    if(!/^(hand|foot)_/.test(joint)||height(s,i)>.021)continue
    const point=world(f,i)
    if(joint.startsWith('hand'))point.y=0
    tasks.goals.set(i,point)
    tasks.support.add(i)
  }
  const next=placeFrame(rig,f,tasks,kg,load)
  return !collision(next.state)&&next.locks.every(l=>l.error<.001)?next:f
}

// When a new support takes weight, interpolating two balanced orientations
// can make the body tip suddenly to the next face of the contact hull.
// Project the middle of that rotation onto the common supporting patch.
export function settle(rig,frames,between){
  if(!frames||frames.length<2)return frames
  const {kg,load}=frames[0]
  const pose=f=>({...f,...grounded(rig,f.angles,kg,load)})
  const out=[frames[0]]
  let time=0
  function visit(a,b,depth){
    const arc=between(a,b)
    const travel=center(a).distanceTo(center(b))
    const dt=Math.max(b.time-a.time,arc.span*1000/85,travel*1000/.83)
    if(depth<6&&(arc.span>4||travel>.035)){
      const sample=arc.sample(.5)
      const tipping=[.5,.25,.75].some(t=>grounded(rig,arc.sample(t),kg,load).lean>.001)
      const locks=pivots(a,b)
      const tasks=frameTasks(locks[0]?.i)
      const ids=locks.map(x=>x.i)
      for(const i of identifiers(a.state)){
        const u=world(a,i),v=world(b,i)
        const limb=/^(hand|foot)_/.test(a.state.landmarks[i].joint)
        if(ids.includes(i)||!limb&&Math.max(u.y,v.y)<=.021&&horizontal(u,v)<.04){
          tasks.base??=i
          const point=u.lerp(v,.5)
          if(tipping&&!limb)point.y=Math.min(point.y,.006)
          tasks.goals.set(i,limb||tasks.base===i?point:{y:point.y})
          tasks.support.add(i)
        }else if(limb&&horizontal(u,v)>.006){
          tasks.clearance.set(i,Math.min(.04,.5*(u.y+v.y)+.018))
        }
      }
      if(tasks.base!==undefined&&(tipping||arc.span>8||travel>.06)){
        let m=placeFrame(rig,{angles:sample,time:(a.time+b.time)/2},tasks,kg,load)
        const valid=(u,v)=>{
          const sub=between(u,v)
          return sub.span<(tipping?Math.max(14,arc.span*2.5):arc.span*.98)&&pivots(u,v).every(p=>p.error<.006)&&
            clearPath(rig,sub.sample,Math.max(1,Math.ceil(sub.limb/2)))
        }
        if(tipping){
          // Lower the new contact before loading it. Hold the mass center
          // over the original supports until both sets can take weight.
          const both=new Set([...a.support.weights,...b.support.weights].map(([s])=>s.i))
          const shared=f=>f.support.weights.reduce((w,[s,t])=>w+(tasks.support.has(s.i)?t:0),0)
          const stay=shared(a)>shared(b)?a:b
          const mass=massDistribution(rig,stay.state,kg,load).com
          tasks.com=mass.add(new Vector3(stay.x,0,stay.z))
          for(const i of both)if(!tasks.goals.has(i)){
            const end=height(a.state,i)<height(b.state,i)?a:b
            const v=world(end,i)
            v.y=Math.min(.01,v.y)
            tasks.goals.set(i,/^(hand|foot)_/.test(end.state.landmarks[i].joint)?v:{y:v.y})
          }
          const alt=placeFrame(rig,{angles:sample,time:m.time},tasks,kg,load)
          if(!alt.lean&&valid(a,alt)&&valid(alt,b))
            m=alt
        }
        if(!collision(m.state)&&valid(a,m)&&valid(m,b)){
          visit(a,m,depth+1)
          visit(m,b,depth+1)
          return
        }
      }
    }
    time+=dt
    const anchors=[]
    for(const [i,s] of b.state.landmarks.entries()){
      if(height(b.state,i)>.03)continue
      const p=world(b,i)
      anchors.push({i,x:p.x,z:p.z,h:p.y,limb:/^(hand|foot)_/.test(s.joint)})
    }
    out.push({angles:b.angles,x:b.x,z:b.z,time,anchors,kg,load})
  }
  let a=pose(frames[0])
  for(const f of frames.slice(1)){
    const b=f===frames.at(-1)?pose(f):levelPalms(rig,pose(f),kg,load)
    visit(a,b,0)
    a=b
  }
  return out
}
