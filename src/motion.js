import {approach,sharedSupport,waypoints} from './approaches.js'
import {footholds,sitDown,transferSteps,settle} from './steps.js'
import {poses,catalog} from './pose.js'
import {transfers} from './library.js'
import {Euler,MathUtils} from 'three'
import {balance,grounded} from './balance.js'
import {fit} from './transfer.js'
import {transition} from './transition.js'
import {clearPath,collision} from './collision.js'

function between(a,b){
  const axes=[]
  const start=a.state.q.root,end=b.state.q.root
  let span=MathUtils.radToDeg(start.angleTo(end)),limb=0
  for(const id of Object.keys({...a.angles,...b.angles})){
    if(id==='root')continue
    for(const axis of Object.keys({...a.angles[id],...b.angles[id]})){
      const v=a.angles[id]?.[axis]||0,delta=(b.angles[id]?.[axis]||0)-v
      limb=Math.max(limb,Math.abs(delta))
      if(v||delta)axes.push([id,axis,v,delta])
    }
  }
  span=Math.max(span,limb)
  function sample(t){
    const angles={}
    for(const [id,axis,v,delta] of axes){
      angles[id]??={}
      angles[id][axis]=v+delta*t
    }
    const e=new Euler().setFromQuaternion(start.clone().slerp(end,t),'XZY'),deg=MathUtils.radToDeg
    angles.root={flexion:deg(e.x),rotation:deg(e.y),side_bend:-deg(e.z)}
    return angles
  }
  return {span,limb,sample}
}

export function motionPath(rig,from,to){
  const {kg=70,load=0}=to
  const path=transition(rig,from,to)
  if(!path)return null
  const adjust=(a,bridge)=>{
    const result=fit(rig,a,kg,load,bridge)
    return result&&balance(rig,result,kg,load)
  }
  const knots=[]
  const steps=Math.ceil(path.duration/90)
  for(let i=0;i<=steps;i++){
    const a=path.sample(i/steps)
    knots.push(!i||i===steps?balance(rig,a,kg,load):adjust(a))
  }
  if(knots.some(k=>!k))return null
  const spans=[]
  function connect(a,b,depth=0){
    const arc=between(a,b)
    const valid=clearPath(rig,arc.sample,Math.max(1,Math.ceil(arc.limb/2)))
    if(depth<7&&(arc.span>3||!valid)){
      let m=adjust(arc.sample(.5))
      if(arc.span>7||!valid){
        const alt=adjust(arc.sample(.5),true)
        const cost=v=>!v?Infinity:Math.max(between(a,v).span,between(v,b).span)
        if(cost(alt)<cost(m))m=alt
        const share=new Map()
        for(const [s,t] of [...a.support.weights,...b.support.weights])share.set(s.i,(share.get(s.i)||0)+t*.5)
        const shift=adjust(arc.sample(.5),share)
        if(cost(shift)<cost(m))m=shift
      }
      if((!m||Math.max(between(a,m).span,between(m,b).span)>=arc.span*.96)&&(!valid||arc.span>9)&&depth<5){
        // Try asymmetric timing. A support switch often happens before
        // or after the angular midpoint, especially in a crossed-leg bind.
        const cost=v=>!v?Infinity:Math.max(between(a,v).span,between(v,b).span)
        for(const t of [.28,.72]){
          const x=arc.sample(t)
          const weights=new Map()
          for(const [end,share] of [[a,1-t],[b,t]])for(const [s,w] of end.support.weights)
            weights.set(s.i,(weights.get(s.i)||0)+share*w)
          for(const next of [adjust(x),adjust(x,weights),adjust(x,true)])if(cost(next)<cost(m))m=next
          if(cost(m)<arc.span*.92)break
        }
      }
      if(m&&Math.max(between(a,m).span,between(m,b).span)<arc.span*.96){
        connect(a,m,depth+1)
        connect(m,b,depth+1)
        return
      }
    }
    let cut=!valid
    if(valid&&arc.span>6){
      for(let j=1;j<10;j++){
        const frame=balance(rig,arc.sample(j/10),kg,load)
        if(!frame||frame.lean>.07){cut=true;break}
      }
    }
    spans.push({...arc,a,b,valid,cut})
  }
  for(let i=1;i<knots.length;i++)connect(knots[i-1],knots[i])
  return spans
}

// Neighboring stances share contacts. Cross between families through a
// low squat, a forward fold or a supported floor position as appropriate.
const entry={
  'Bound Angle':'Head to Knee','Revolved Head to Knee':'Half Boat',
  'Fire Log':'Half Boat','Marichi I':'Half Boat','Half Lotus':'Easy Pose',
  'Side Plank':'Bridge','Shoulder-Pressing Pose':'Staff','Wild Thing':'Staff',
  'Crocodile':'Bow','Bow':'Cobra','Knees to Chest':'Corpse',
  'Supported Headstand':'Feathered Peacock','Feathered Peacock':'Scorpion',
  'Scorpion':'Handstand'
}
function approaches(name){
  if(name==='Hero'||name==='Pigeon')return ['Thunderbolt',...approaches('Thunderbolt')]
  if(name==='Easy Pose')return ['unfold','open','squat']
  if(name==='Cow Face')return ['reach','unbind','open','squat']
  if(entry[name])return [entry[name],...approaches(entry[name])]
  if(name==='Eight-Angle'||name==='Half Boat')return ['open','squat']
  const group=catalog[name]?.group
  if(!group)return []
  if(group==='Standing balances')return ['Mountain']
  if(name==='Lotus')return ['open','squat']
  if(name==='Scale')return ['Squat']
  if(group==='Seated'||['Reverse Tabletop','Upward Plank','Firefly'].includes(name))
    return ['sit','squat']
  if(group==='Reclining & restorative'||['Bridge','One-Legged Bridge','Wheel','Upward Facing Two-Foot Staff','Wild Thing','Supported Shoulderstand','Plow'].includes(name))
    return ['Bridge','Staff','sit','squat']
  if(group==='Kneeling & all fours')return ['Tabletop','Downward-Facing Dog','Forward fold']
  if(group==='Inversions')return ['Downward-Facing Dog','Forward fold']
  if(group==='Backbends & prone')return ['Four-Limbed Staff','Plank','Downward-Facing Dog','Forward fold']
  if(group==='Planks & arm balances')return ['Downward-Facing Dog','Forward fold']
  return []
}

function itinerary(from,to){
  const a=approaches(from.name),b=approaches(to.name)
  if(from.name===to.name||!catalog[from.name]||!catalog[to.name])return []
  const left=[...new Set([from.name,...a])],right=[...new Set([to.name,...b])]
  // Arm balances can release the legs while sitting on the floor.
  if(from.name==='Scale'&&b.includes('squat'))left.splice(1,1,'Staff','sit','squat')
  if(to.name==='Scale'&&a.includes('squat'))right.splice(1,1,'Staff','sit','squat')
  const common=left.find(id=>right.includes(id))
  const via=common?[...left.slice(0,left.indexOf(common)),common,...right.slice(0,right.indexOf(common)).reverse()]
    :[...left,...right.reverse()]
  return via.slice(1,-1).filter((v,i,s)=>v!==from.name&&v!==to.name&&s[i-1]!==v)
}

function quality(spans){
  return spans?spans.reduce((sum,s)=>sum+s.span+(s.cut?2000:0),0):Infinity
}

function candidate(rig,from,to){
  const via=itinerary(from,to)
  const direct=motionPath(rig,from,to)
  let spans=direct
  if(via.length&&(!direct||direct.some(s=>s.cut))){
    const stops=[from,...via.map(name=>({...to,name,angles:poses[name]||transfers[name]})),to]
    const alternate=[]
    for(let i=1;i<stops.length;i++){
      const leg=motionPath(rig,stops[i-1],stops[i])
      if(!leg)break
      alternate.push(...leg)
      if(quality(alternate)>quality(direct))break
      if(i===stops.length-1)spans=alternate
    }
  }
  return spans
}

// A checked route out of neutral can also be followed backwards. This
// gives dissimilar poses a common fallback without interpolating across
// unsupported or colliding intervals. Recompute for the actual load.
function single(rig,from,to){
  const reverse=path=>path?.slice().reverse().map(({a,b,span,cut})=>({a:b,b:a,span,cut}))
  let spans=to.name==='Mountain'&&from.name!=='Mountain'
    ? reverse(candidate(rig,to,{...to,name:from.name,angles:from.angles}))
    : candidate(rig,from,to)
  if((!spans||spans.some(s=>s.cut))&&from.name!=='Mountain'&&to.name!=='Mountain'){
    const neutral={...to,name:'Mountain',angles:poses.Mountain}
    const exit=candidate(rig,neutral,{...neutral,name:from.name,angles:from.angles})
    if(exit&&!exit.some(s=>s.cut)){
      const enter=candidate(rig,neutral,to)
      if(enter&&!enter.some(s=>s.cut)){
        spans=[...reverse(exit),...enter]
      }
    }
  }
  if(!spans)return null
  let time=0
  const frames=[{time,angles:spans[0].a.angles}]
  for(const s of spans){
    const cut=s.cut
    if(s.span<1e-6&&!cut)continue
    time+=cut?540:Math.max(8,1000*s.span/65)
    frames.push({time,angles:s.b.angles,cut})
  }
  return footholds(rig,frames,to.kg,to.load,between)
}

// Use the same time law on the whole route, including the transfer knots.
// The elapsed time parameter is proportional to joint travel between knots.
export function playback(rig,frames){
  const at=f=>({angles:f.angles,state:rig.solve(f.angles)})
  const total=frames.at(-1).time
  let index=-1,arc,pivot
  function sample(t){
    if(t<=0)return frames[0]
    if(t>=1||!total)return frames.at(-1)
    const time=total*(t-Math.sin(2*Math.PI*t)*.08)
    let i=1
    while(frames[i].time<time)i++
    const a=frames[i-1],b=frames[i]
    const fraction=(time-a.time)/(b.time-a.time)
    if(i!==index){
      index=i
      arc=between(at(a),at(b))
      pivot=undefined
      let best=Infinity
      for(const u of a.anchors||[]){
        const v=b.anchors?.find(x=>x.i===u.i)
        if(!v)continue
        const d=Math.hypot(u.x-v.x,u.z-v.z)
        const cost=(u.limb?0:.1)+d+.04*(u.h+v.h)
        if(d<=.006&&cost<best){best=cost;pivot={u,v}}
      }
    }
    const angles=arc.sample(fraction)
    const mix=(u,v)=>MathUtils.lerp(u||0,v||0,fraction)
    if(!pivot)return {angles,x:mix(a.x,b.x),z:mix(a.z,b.z)}
    const {u,v}=pivot
    const frame=grounded(rig,angles,a.kg,a.load)
    const p=frame.state.landmarks[u.i].center
    return {angles:frame.angles,x:mix(u.x,v.x)-p.x,z:mix(u.z,v.z)-p.z}
  }
  return {sample,duration:Math.max(1450,total)}
}

function translate(f,x,z){
  const anchors=f.anchors?.map(p=>({...p,x:p.x+x,z:p.z+z}))
  return {...f,anchors,x:(f.x||0)+x,z:(f.z||0)+z}
}

function connectFrames(a,b){
  if(!a||!b)return null
  const {time,x=0,z=0}=a.at(-1)
  return [...a,...b.slice(1).map(f=>({...translate(f,x,z),time:time+f.time}))]
}

function reverseFrames(path){
  if(!path)return null
  const {time,x=0,z=0}=path.at(-1)
  return path.slice().reverse().map((f,i)=>({...translate(f,-x,-z),time:time-f.time,cut:i?path[path.length-i].cut:false}))
}

// A change of load applies to the whole movement, including reversed
// routes. Only reuse named entry movements for the matching preset.
function route(rig,from,to){
  const first=rig.solve(from.angles),last=rig.solve(to.angles)
  const {kg,load}=to
  const source={...from,kg,load}
  const preset=name=>({name,angles:poses[name],kg,load})
  const standing=s=>s.near.every(v=>v.joint.startsWith('foot'))
  const wide=s=>standing(s)&&Math.abs(s.feet[0][0].x-s.feet[1][0].x)>.72
  const narrow=s=>standing(s)&&s.near.length===2&&Math.abs(s.feet[0][0].z-s.feet[1][0].z)<.18
  const hands=s=>s.near.filter(v=>v.name.startsWith('palm')).length===2
  const canonical=p=>poses[p.name]&&JSON.stringify(p.angles)===JSON.stringify(poses[p.name])
  const is=(p,name)=>p.name===name&&canonical(p)
  const dog='Downward-Facing Dog'
  if(is(source,'Scale')&&is(to,'Lotus'))return sitDown(rig,source,to,between)
  if(is(source,'Lotus')&&is(to,'Scale'))return reverseFrames(sitDown(rig,to,source,between))

  // Solve the outward step once in a consistent direction. A change
  // from a lunge or a balance starts by collecting the feet.
  if(wide(first)&&!wide(last))return reverseFrames(route(rig,to,source))
  if(wide(last)&&!wide(first)&&(!narrow(first)||hands(first))){
    const neutral=preset('Mountain')
    return connectFrames(route(rig,source,neutral),single(rig,neutral,to))
  }
  if(hands(first)&&standing(last))return reverseFrames(route(rig,to,source))
  if(standing(first)&&hands(last)&&!is(to,dog)&&
    (last.near.some(v=>v.name.startsWith('foot'))||is(to,'Handstand'))){
    const hinge=preset(dog)
    return connectFrames(single(rig,source,hinge),single(rig,hinge,to))
  }
  if(is(source,'Handstand')&&hands(last)&&last.near.some(v=>v.name.startsWith('foot')))
    return reverseFrames(single(rig,to,source))
  return single(rig,source,to)
}

// Check the displayed trajectory after the balance and pivot corrections.
// Group failed intervals so that the limb can lift and replant once.
function verified(rig,frames){
  if(!frames||frames.length<2)return frames
  const gap=new Set(),invalid=new Set()
  // Compare against touchdown as well as the last frame. Otherwise many
  // tiny errors can add up to a visible slide during a long hold.
  const planted=new Map()
  let previous
  function check(f,i){
    const {state}=grounded(rig,f.angles,f.kg,f.load)
    if(collision(state))return false
    const current={state,x:f.x||0,z:f.z||0}
    if(previous){
      const sites=new Map()
      for(const [j,{joint,center,r}] of state.landmarks.entries()){
        if(!/^(foot|hand)_/.test(joint))continue
        const old=previous.state.landmarks[j]
        if(center.y-r-state.floor>.021||old.center.y-old.r-previous.state.floor>.021){
          planted.delete(j)
          continue
        }
        const x=old.center.x+previous.x,z=old.center.z+previous.z
        if(!planted.has(j))planted.set(j,{x,z})
        const anchor=planted.get(j)
        const distance=(u,v)=>Math.hypot(center.x+current.x-u,center.z+current.z-v)
        const d=Math.max(distance(x,z),distance(anchor.x,anchor.z))
        sites.set(joint,Math.min(sites.get(joint)??Infinity,d))
        // A rolling foot can release the heel while the ball stays fixed.
        if(d>.006)planted.delete(j)
      }
      if([...sites.values()].some(d=>d>.006))gap.add(i)
    }else planted.clear()
    previous=current
    return true
  }
  check(frames[0],0)
  for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i]
    if(b.cut){gap.add(i);previous=null}
    else{
      const motion=playback(rig,[{...a,time:0},{...b,time:1}])
      const f=motion.sample(.5)
      if(!check({...f,kg:a.kg,load:a.load},i))gap.add(i)
    }
    if(!check(b,i)){
      gap.add(i)
      gap.add(i+1)
      invalid.add(i)
      previous=null
    }
  }
  if(!gap.size)return frames
  if(invalid.has(frames.length-1))return null
  const ranges=[]
  for(const i of gap){
    const last=ranges.at(-1)
    if(last&&frames[i-1].time-frames[last.end].time<900)last.end=i
    else ranges.push({start:i-1,end:i})
  }
  const route=[frames[0]]
  let time=0
  for(let i=1;i<frames.length;i++){
    const range=ranges[0],cut=range?.start===i-1
    if(cut){
      i=range.end
      ranges.shift()
    }
    time+=cut?540:frames[i].time-frames[i-1].time
    route.push({...frames[i],time,cut})
  }
  return route
}


function complete(rig,frames){
  if(!frames?.length)return null
  const result=[frames[0]]
  let dx=0,dz=0
  for(let i=1;i<frames.length;i++){
    const a=result.at(-1),b=translate(frames[i],dx,dz)
    if(!b.cut){
      result.push({...b,time:a.time+b.time-frames[i-1].time})
      continue
    }
    const patch=transferSteps(rig,a,b,between)
    const end=patch.at(-1)
    dx+=end.x-b.x
    dz+=end.z-b.z
    result.push(...patch.slice(1).map(f=>({...f,time:a.time+f.time})))
  }
  return result
}
// A flagged segment is a planning failure only. Never send one to the
// renderer. Each retry replans just the failed part of the movement.
function repair(rig,frames,attempts=3){
  for(let n=0;frames&&n<=attempts;n++){
    frames=verified(rig,frames)
    if(!frames?.some(f=>f.cut))return settle(rig,frames,between)
    if(n===attempts||frames.length>1100)return null
    frames=complete(rig,frames)
  }
  return null
}

function supported(rig,a,b,clear=false){
  const first={...a,x:0,z:0},last={...b,x:0,z:0}
  const path=transferSteps(rig,first,last,between,null,clear)
  if(path.some(f=>f.cut))return null
  return repair(rig,path,0)
}

// Spread the arms to clear the floor before a deep hinge or a split.
// In Half Frog the opposite forearm stays down throughout the reach.
function reachAround(rig,a,b){
  const fold=b.name==='Wide-Legged Forward Bend'
  const frog=b.name==='Half Frog'
  const split=b.name==='Sage Koundinya II'
  const angles={...b.angles}
  for(const s of frog?['l']:['l','r']){
    for(const id of ['upper_arm_','forearm_','radius_','hand_']){
      angles[id+s]=poses[split?'Side Crow':'Star'][id+s]||{}
    }
    if(fold)angles['thigh_'+s]={...angles['thigh_'+s],flexion:5}
  }
  if(fold){
    angles.root={flexion:2,side_bend:0}
    angles.spine={flexion:0,side_bend:0,rotation:0}
  }
  const via={...b,name:'via',angles,x:0,z:0}
  const move=(u,v,clear)=>repair(rig,transferSteps(rig,{...u,x:0,z:0},{...v,x:0,z:0},between,null,clear))
  const first=split?reverseFrames(move(via,a,false)):fold||frog?repair(rig,route(rig,a,via)):move(a,via,true)
  if(!first)return null
  const last=fold||frog||split?move(via,b,!frog):repair(rig,route(rig,via,b))
  return connectFrames(first,last)
}

function enter(rig,a,b){
  // Bring the wrists closer together before threading the leg past the arm.
  if(a.name==='Plank'&&b.name==='Sage Koundinya II'&&a.angles===poses.Plank){
    const narrow={...a,angles:transfers.narrowPlank}
    const path=connectFrames(reverseFrames(enter(rig,narrow,a)),enter(rig,narrow,b))
    if(path)return path
  }
  if(['Wide-Legged Forward Bend','Half Frog','Monkey','Sage Koundinya II'].includes(b.name)){
    const path=reachAround(rig,a,b)
    if(path)return path
  }
  if(['Legs Up the Wall','Eight-Angle','Half Lord of the Fishes','Side Lunge'].includes(b.name)){
    const roll=repair(rig,transferSteps(rig,{...a,x:0,z:0},{...b,x:0,z:0},between,null,true))
    if(roll)return roll
  }
  if(b.name==='Side-Reclining Leg Lift'){
    const roll=repair(rig,route(rig,b,a))
    if(roll)return reverseFrames(roll)
  }
  if(b.name==='Locust'){
    // Sweep the hands out to the sides before reaching back. A straight
    // shoulder swing from forearm support would pass through the floor.
    const arc=between(grounded(rig,a.angles,a.kg,a.load),grounded(rig,b.angles,b.kg,b.load))
    const guide={sample(t){
      const x=arc.sample(t),u=Math.sin(Math.PI*t)**2
      for(const s of ['l','r']){
        const arm=x['upper_arm_'+s]
        arm.abduction=MathUtils.lerp(arm.abduction,50,u)
        arm.flexion*=1-u
      }
      return x
    }}
    const path=repair(rig,transferSteps(rig,{...a,x:0,z:0},{...b,x:0,z:0},between,guide,true))
    if(path)return path
  }
  const shared=sharedSupport.has(b.name)
  if(shared){
    const path=supported(rig,a,b)
    if(path)return path
  }
  const path=repair(rig,route(rig,a,b))
  if(path)return path
  return (!shared&&supported(rig,a,b))||supported(rig,a,b,true)
}

export function plan(rig,from,to){
  const {kg,load}=to
  const source={...from,kg,load}
  const preset=name=>({name,angles:poses[name],kg,load})
  const canonical=p=>poses[p.name]&&JSON.stringify(p.angles)===JSON.stringify(poses[p.name])
  const standard=canonical(source)&&canonical(to)
  const stops=standard?waypoints(from.name,to.name):[]
  const simple=!approach[from.name]&&!approach[to.name]
  const special=['Scale','Lotus'].every(n=>from.name===n||to.name===n)
  if(!standard||special||stops.length===1||simple&&stops.length>2){
    const direct=repair(rig,route(rig,source,to))
    if(direct)return direct
  }
  if(!standard){
    const neutral=preset('Mountain')
    const out=canonical(source)?plan(rig,source,neutral):enter(rig,source,neutral)
    if(!out)return null
    const into=canonical(to)?plan(rig,neutral,to):enter(rig,neutral,to)
    return connectFrames(out,into)
  }
  // Compute an entry once in a consistent direction. Its reversal lifts
  // and lands at the very same points, including on the way out of a bind.
  let path
  for(let i=1;i<stops.length;i++){
    const a=stops[i-1],b=stops[i]
    const backwards=(approach[a]||'Mountain')===b
    const leg=backwards?reverseFrames(enter(rig,preset(b),preset(a))):enter(rig,preset(a),preset(b))
    if(!leg)return null
    path=path?connectFrames(path,leg):leg
  }
  return path||null
}
