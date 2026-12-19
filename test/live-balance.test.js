import test from 'node:test'
import assert from 'node:assert/strict'
import {trainingBody} from '../training/rollout.js'
import {poseHold} from '../src/pose-hold.js'
import starts from '../src/pose-starts.json' with {type:'json'}
import results from '../src/pose-results.json' with {type:'json'}
import {poses} from '../src/pose.js'

test('Each built-in pose has a picker result',()=>{
  assert.deepEqual(Object.keys(results),Object.keys(poses))
})
for(const name of ['Mountain','Chair','Upward Salute']){
  test(name+' continues beyond the library cutoff without assistance',t=>{
    const sim=trainingBody(name,{pad:.001})
    t.after(()=>sim.dispose())
    const session=poseHold(sim,name,starts[name],true,60)
    const f=session.advance(61)
    assert.equal(f.poseTest.seconds,61)
    assert.equal(f.poseTest.windows.length,12)
    assert.equal(f.analysis.assistJoint+f.analysis.assistMoment,0)
    assert.ok(sim.time>60.99&&Number.isFinite(sim.center.y))
    if(name==='Mountain')assert.equal(f.poseTest.driftAt,null)
    if(name==='Upward Salute'){
      assert.equal(f.poseTest.driftAt,null)
      assert.equal(f.poseTest.failure,'')
    }
    if(name==='Chair')assert.ok(f.poseTest.failure)
  })
}

test('Original Reverse Tabletop drifts after the old cutoff before losing height',t=>{
  const name='Reverse Tabletop'
  const sim=trainingBody(name,{pad:.001})
  t.after(()=>sim.dispose())
  const {poseTest:r}=poseHold(sim,name,starts[name],false,60,null).advance(60)
  assert.equal(r.reason,'Body dropped')
  assert.equal(r.windows[2].growing,true)
  assert.ok(r.driftAt>15&&r.driftAt<16)
  assert.ok(r.seconds>17&&r.seconds<19)
})

test('Whole-body feedback keeps both palms loaded past the original collapse',t=>{
  const name='Reverse Tabletop'
  const sim=trainingBody(name,{pad:.001})
  t.after(()=>sim.dispose())
  const session=poseHold(sim,name,starts[name],true,60)
  const {poseTest:r,analysis:a}=session.advance(20)
  assert.equal(r.driftAt,null)
  assert.equal(r.failure,'')
  assert.equal(a.assistJoint+a.assistMoment,0)
  assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
  for(const side of ['l','r'])assert.ok(a.sites.some(x=>x.name==='palm_'+side&&x.normal>50))
})

test('Warrior II starts on both feet and holds the library pose for 90 s',async t=>{
  const {default:library}=await import('../src/verified-holds.json',{with:{type:'json'}})
  const name='Warrior II',entry=library[name]
  const {deepNeck,fingerPaths}=entry.control
  const sim=trainingBody(name,{pad:.001,deepNeck,fingerPaths})
  t.after(()=>sim.dispose())
  const session=poseHold(sim,name,entry.rest,false,90,entry.control)
  const {data,byId}=sim.directEnvironment()
  const origin=data.xpos.slice()
  const peaks={head:0,neck:0,direction:0,finger:0,travel:0}
  for(let i=0;i<=900;i++){
    const {poseTest:r,analysis:a}=session.advance(i?.1:0)
    const {head,bend,hands,curl}=r.orientation
    peaks.head=Math.max(peaks.head,head)
    peaks.neck=Math.max(peaks.neck,bend)
    peaks.direction=Math.max(peaks.direction,...hands)
    peaks.finger=Math.max(peaks.finger,curl)
    assert.equal(r.driftAt,null)
    assert.equal(a.assistJoint+a.assistMoment,0)
    for(const side of ['l','r']){
      assert.ok(a.sites.some(x=>x.name==='foot_'+side&&x.normal>100))
      const j=byId['hand_'+side]*3
      peaks.travel=Math.max(peaks.travel,Math.hypot(...[0,1,2].map(k=>data.xpos[j+k]-origin[j+k])))
    }
  }
  t.diagnostic(JSON.stringify(peaks))
  assert.ok(peaks.head<1&&peaks.neck<2&&peaks.direction<4&&peaks.finger<3)
  assert.ok(peaks.travel<.02)
  assert.equal(session.reason,'Held 90 s')
})

for(const name of ['Star','T-pose'])test(name+' holds for 90 s with balanced foot loads and steady hands',async t=>{
  const {default:library}=await import('../src/verified-holds.json',{with:{type:'json'}})
  const {rest,control}=library[name]
  const sim=trainingBody(name,{pad:.001,...control})
  t.after(()=>sim.dispose())
  const {axes}=sim.directEnvironment()
  for(const [i,a] of axes.entries()){
    const angle=rest.pose[i+7]*180/Math.PI
    assert.ok(angle>=a.range[0]-1e-8&&angle<=a.range[1]+1e-8,a.name)
  }
  const session=poseHold(sim,name,rest,false,90,control)
  for(let i=0;i<900;i++){
    const {poseTest:r,analysis:a}=session.advance(.1)
    assert.equal(r.driftAt,null)
    assert.equal(a.assistJoint+a.assistMoment,0)
    assert.ok(r.orientation.head<5&&Math.max(...r.orientation.hands)<6)
    if(name==='T-pose'){
      assert.ok(r.orientation.curl<1&&r.orientation.limit<.01)
      if(i>=750)assert.ok(r.sway<.001)
    }
    if(i<10)continue
    const [left,right]=['l','r'].map(side=>a.sites.find(s=>s.name==='foot_'+side)?.normal)
    assert.ok(left>300&&right>300&&Math.abs(left-right)<10)
  }
  assert.equal(session.reason,'Held 90 s')
})

test('Reverse Warrior accepts the reviewed neck drift only for the saved hold',async t=>{
  const {default:library}=await import('../src/verified-holds.json',{with:{type:'json'}})
  const {default:ratings,passed}=await import('../src/ratings.js')
  const name='Reverse Warrior',{control,rest,alignment}=library[name]
  assert.ok(passed(ratings[name]))
  assert.equal(alignment.passed,false)
  for(const accepted of [true,false]){
    const sim=trainingBody(name,{pad:.001,...control})
    t.after(()=>sim.dispose())
    const session=poseHold(sim,name,rest,false,90,accepted?control:{...control,acceptedNeck:null})
    const {poseTest:r}=session.advance(accepted?90:1)
    if(accepted){
      assert.equal(r.reason,'Held 90 s')
      assert.equal(r.driftAt,null)
      assert.ok(r.orientation.head>10)
    }else assert.equal(r.driftAt,alignment.first)
  }
})

test('Warrior I settles and stays supported beyond the previous late fall',async t=>{
  const {default:library}=await import('../src/verified-holds.json',{with:{type:'json'}})
  const name='Warrior I',{rest,control}=library[name]
  const sim=trainingBody(name,{pad:.001,...control})
  t.after(()=>sim.dispose())
  const session=poseHold(sim,name,rest,true,90,control)
  const {data,axes,byId}=sim.directEnvironment()
  const origin=data.xpos.slice(),hip=7+axes.findIndex(a=>a.name==='thigh_r_rotation')
  let slip=0,arm=0,head=0,peak=0
  const high=new Map()
  for(let i=1;i<=1100;i++){
    const {poseTest:r,analysis:a}=session.advance(.1)
    assert.equal(r.driftAt,null)
    assert.equal(r.failure,'')
    assert.equal(a.assistJoint+a.assistMoment,0)
    for(const side of ['r','l']){
      const k=3*byId['foot_'+side]
      slip=Math.max(slip,Math.hypot(data.xpos[k]-origin[k],data.xpos[k+2]-origin[k+2]))
      assert.ok(a.sites.some(x=>x.name==='foot_'+side&&x.normal>100))
    }
    for(const m of a.rows)if(m.value>.95)high.set(m.ids[0],(high.get(m.ids[0])||0)+1)
    arm=Math.max(arm,...r.orientation.rotation.map(Math.abs))
    head=Math.max(head,r.orientation.head)
    if(i>800){
      peak=Math.max(peak,r.sway)
      assert.ok(Math.abs(data.qpos[hip]-rest.pose[hip])<.01)
      assert.ok(r.sway<.001)
    }
  }
  assert.ok(slip<.005&&head<5)
  t.diagnostic(JSON.stringify({slip,arm,head,peak,high:[...high.values()].filter(n=>n>550).length}))
})

for(const [name,supports] of [
  ['Handstand',['palm_l','palm_r']],
  ['Side Plank',['palm_l','foot_l']],
  ['Boat',['pelvis']],
  ['Chair',['foot_l','foot_r']],
  ['Standing Side Bend',['foot_l','foot_r']],
  ['Standing Backbend',['foot_l','foot_r']],
  ['Humble Warrior',['foot_l','foot_r']],
  ['Revolved Chair',['foot_l','foot_r']],
  ['Garland',['foot_l','foot_r']],
  ['Rope',['foot_l','foot_r']],
  ['Forward fold',['foot_l','foot_r']],
  ['Half Forward Bend',['foot_l','foot_r']],
  ['Wide-Legged Forward Bend',['foot_l','foot_r','palm_l','palm_r']],
  ['Extended Triangle',['foot_l','foot_r']],
  ['Revolved Triangle',['foot_l','foot_r']],
  ['Extended Side Angle',['foot_l','foot_r']],
  ['Revolved Side Angle',['foot_l','foot_r']],
  ['Pyramid',['foot_l','foot_r']],
  ['High Lunge',['foot_l','foot_r']],
  ['Crescent Lunge',['foot_l','foot_r']],
  ['Low Lunge',['foot_l','shin_r','foot_r']],
  ['Side Lunge',['foot_l','foot_r']],
  ['Tree',['foot_l']],
  ['Warrior III',['foot_l']],
  ['Half Moon',['foot_l','palm_l']],
  ['Revolved Half Moon',['foot_l']],
  ['Dancer',['foot_l']],
  ['Standing Split',['foot_l','palm_l','palm_r']],
  ['Extended Hand to Big Toe',['foot_l']],
  ['Standing Figure Four',['foot_l']],
  ['Extended Puppy',['shin_l','shin_r','palm_l','palm_r','foot_l','foot_r']],
  ['Gate',['shin_r','foot_l']],
  ['Thunderbolt',['shin_l','shin_r','foot_l','foot_r']],
  ['Lizard',['shin_r','foot_l','palm_l','palm_r']],
  ['Half Splits',['shin_r','foot_l','foot_r']],
  ['Thread the Needle',['shin_l','shin_r','palm_l','palm_r']],
  ['Easy Pose',['pelvis','foot_l','foot_r']],
  ['Lotus',['pelvis','shin_r']],
  ['Half Lotus',['pelvis','foot_r']],
  ['Bound Angle',['pelvis','foot_l','foot_r']],
  ['Half Boat',['pelvis']],
  ['Hero',['shin_l','shin_r','foot_l','foot_r']],
  ['Heron',['pelvis','foot_r']],
  ['Head to Knee',['pelvis','foot_r','shin_l','foot_l']],
  ['Cow Face',['pelvis','foot_r','foot_l']],
  ['Half Lord of the Fishes',['pelvis','foot_r','foot_l']],
  ['Bharadvaja’s Twist',['pelvis','foot_r','foot_l']],
  ['Marichi I',['pelvis','foot_r','foot_l']],
  ['Marichi III',['pelvis','foot_r','foot_l']],
  ['Sleeping Pigeon',['palm_l','palm_r','thigh_l','thigh_r','foot_l']],
  ['One-Legged King Pigeon',['thigh_r','thigh_l','foot_l']],
  ['One-Legged King Pigeon II',['shin_r','foot_l']],
  ['Pigeon',['palm_l','palm_r','foot_l','foot_r','shin_l','shin_r']],
  ['Plank',['palm_l','palm_r','foot_l','foot_r']],
  ['Dolphin Plank',['forearm_l','forearm_r','foot_l','foot_r']],
  ['Three-Legged Dog',['palm_l','palm_r','foot_r']],
  ['Dolphin',['forearm_r','forearm_l','foot_r','foot_l']],
  ['Crow',['palm_r','palm_l']],
  ['Side Crow',['palm_r','palm_l']],
  ['Scale',['palm_r','palm_l']],
  ['Peacock',['palm_r','palm_l']],
  ['Shoulder-Pressing Pose',['palm_r','palm_l']],
  ['Eight-Angle',['palm_r','palm_l']],
  ['Sage Koundinya I',['palm_r','palm_l']],
  ['Sage Koundinya II',['palm_r','palm_l']],
  ['Bow',['pelvis']],
  ['Half Frog',['pelvis','forearm_r','foot_r']],
  ['Locust',['pelvis']],
  ['One-Legged Bridge',['scapula_l','scapula_r','forearm_l','forearm_r','foot_r']],
  ['Wheel',['palm_r','palm_l','foot_r','foot_l']],
  ['Upward Facing Two-Foot Staff',['forearm_r','forearm_l','foot_r','foot_l']],
  ['Wild Thing',['palm_l','foot_r','foot_l']],
  ['Supine Twist',['pelvis','scapula_r','forearm_l']],
  ['Side-Reclining Leg Lift',['scapula_l','arm_l','thigh_l']],
  ['Supported Headstand',['forearm_r','forearm_l','radius_r','radius_l','head']],
  ['Feathered Peacock',['forearm_r','forearm_l']],
  ['Supported Shoulderstand',['scapula_r','scapula_l','arm_r','arm_l']],
  ['Plow',['scapula_r','scapula_l','forearm_r','forearm_l']],
  ['Scorpion',['forearm_r','forearm_l','radius_r','radius_l']],
  ['Squat',['foot_r','foot_l']],
  ['Bird Dog',['palm_r','shin_l']],
  ['Airplane',['foot_l']],
  ['Reclining Hero',['scapula_l','scapula_r','foot_l','foot_r','thigh_l','thigh_r','head']],
  ['Goddess',['foot_l','foot_r']],
  ['Downward-Facing Dog',['palm_l','palm_r','foot_l','foot_r']],
  ['Child’s Pose',['shin_l','shin_r','foot_l','foot_r']],
  ['Revolved Head to Knee',['pelvis','foot_r','shin_l']],
  ['Eagle',['foot_l']],
  ['Crocodile',['pelvis','torso']],
  ['One-Legged Mountain',['foot_l']],
  ['Pigeon Stretch',['thigh_l','foot_l','foot_r']]
])test(name+' holds with intended support and bounded head and hand drift',async t=>{
  const {default:library}=await import('../src/verified-holds.json',{with:{type:'json'}})
  const {rest,control}=library[name]
  const sim=trainingBody(name,{pad:.001,...control})
  t.after(()=>sim.dispose())
  const {data:d,head,axes}=sim.directEnvironment()
  for(const [i,a] of axes.entries()){
    const angle=rest.pose[i+7]*180/Math.PI
    assert.ok(angle>=a.range[0]-1e-8&&angle<=a.range[1]+1e-8,a.name)
  }
  const session=poseHold(sim,name,rest,false,90,control)
  const hip=axes.findIndex(a=>a.name==='thigh_l_rotation')+7
  const hipR=axes.findIndex(a=>a.name==='thigh_r_rotation')+7
  const raised=sim.directEnvironment().byId.foot_r*3+1
  const arms=axes.flatMap((a,i)=>/^upper_arm_._rotation$/.test(a.name)?[i+7]:[])
  let armTurn=0
  const palmStarts=[]
  if(name==='Handstand'){
    const {byId,floorSamples}=sim.directEnvironment()
    assert.ok(floorSamples()[0].at.y>=-.003)
    for(const side of ['l','r']){
      const j=3*byId['hand_'+side],f=3*byId['middle_01_'+side]
      const yaw=()=>Math.atan2(d.xpos[f+2]-d.xpos[j+2],d.xpos[f]-d.xpos[j])
      palmStarts.push({j,x:d.xpos[j],z:d.xpos[j+2],yaw,start:yaw()})
    }
  }
  const headStart=d.xmat.slice(head*9,head*9+9)
  const hands=axes.flatMap((a,i)=>/^(radius|hand|index|middle|ring|little|thumb)_/.test(a.id)?[i+7]:[])
  for(let i=0;i<4500;i++){
    const {poseTest:r,analysis:a}=session.advance(.02)
    assert.equal(r.driftAt,null)
    assert.equal(a.assistJoint+a.assistMoment,0)
    assert.ok(d.qfrc_applied.every(x=>x===0)&&d.xfrc_applied.every(x=>x===0))
    const trace=headStart.reduce((sum,v,j)=>sum+v*d.xmat[head*9+j],0)
    assert.ok(trace>1+2*Math.cos(5*Math.PI/180))
    for(const k of hands)assert.ok(Math.abs(d.qpos[k]-rest.pose[k])<10*Math.PI/180,axes[k-7].name)
    for(let k=0;k<d.nefc;k++)if(d.efc_type[k]===3)assert.ok(Math.abs(d.efc_force[k])<1)
    if(name==='Handstand'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id)?.normal)
      assert.ok(l>300&&r>300&&Math.abs(l-r)<10)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const {j,x,z,yaw,start} of palmStarts){
        assert.ok(Math.hypot(d.xpos[j]-x,d.xpos[j+2]-z)<.005)
        assert.ok(Math.cos(yaw()-start)>Math.cos(Math.PI/180))
      }
      for(const [k,axis] of axes.entries()){
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
      }
    }
    if(name==='Side Plank'){
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Boat'){
      const {byId}=sim.directEnvironment()
      for(const limb of ['foot','hand']){
        const l=d.xpos[byId[limb+'_l']*3+1],right=d.xpos[byId[limb+'_r']*3+1]
        assert.ok(l>.25&&Math.abs(l-right)<.005)
      }
      assert.ok(a.sites.some(s=>s.name==='pelvis'&&s.normal>660))
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Chair'){
      const [left,right]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(left.normal>330&&Math.abs(left.normal-right.normal)<1)
      assert.ok(left.loads.hallux_l>5&&right.loads.hallux_r>5)
      assert.ok(left.loads.foot_l>300&&right.loads.foot_r>300)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Standing Side Bend'){
      for(const side of ['l','r']){
        const {loads}=a.sites.find(s=>s.name==='foot_'+side)
        assert.ok(loads['foot_'+side]>30&&loads['arch_'+side]>40)
      }
      assert.ok([8,11,14,17,20].reduce((v,k)=>v+d.qpos[k],0)>.45)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Standing Backbend'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.normal>330&&Math.abs(l.normal-r.normal)<1)
      assert.ok(l.loads.arch_l>35&&r.loads.arch_r>35)
      assert.ok([7,10,13,16,19].reduce((v,k)=>v+d.qpos[k],0)<-.44)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Humble Warrior'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.loads.foot_l>300&&l.loads.arch_l>100&&r.normal>100)
      assert.ok([7,10,13,16,19].reduce((v,k)=>v+d.qpos[k],0)>1.35)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Revolved Chair'){
      for(const id of supports)assert.ok(a.sites.some(s=>s.name===id&&s.normal>300))
      assert.ok([9,12,15,18,21].reduce((v,k)=>v+d.qpos[k],0)>.45)
      assert.ok(d.qpos[61]>1.55&&d.qpos[71]>1.55)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Garland'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(Math.abs(l.normal-r.normal)<1&&l.loads.foot_l>300&&r.loads.foot_r>300)
      assert.ok(l.loads.arch_l>20&&r.loads.arch_r>20)
      assert.ok(d.qpos[61]>1.85&&d.qpos[71]>1.85)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Rope'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.loads.foot_l>300&&r.loads.foot_r>300)
      assert.ok([9,12,15,18,21].reduce((v,k)=>v+d.qpos[k],0)>.69)
      assert.ok(d.qpos[61]>1.85&&d.qpos[71]>1.85)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Forward fold'||name==='Half Forward Bend'){
      if(name==='Half Forward Bend')for(const j of [7,10,13,16,19])assert.ok(Math.abs(d.qpos[j])<.025)
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(Math.abs(l.normal-r.normal)<3&&l.loads.foot_l>170&&r.loads.foot_r>170)
      assert.ok(l.loads.arch_l>140&&r.loads.arch_r>140)
      assert.ok(d.qpos[61]<.25&&d.qpos[71]<.25)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Wide-Legged Forward Bend'){
      for(const side of ['l','r']){
        const hand=a.sites.find(s=>s.name==='palm_'+side)
        for(const digit of ['little','middle','ring'])assert.ok(hand.loads[digit+'_03_'+side]>5)
        const foot=a.sites.find(s=>s.name==='foot_'+side)
        assert.ok(foot.normal>310&&foot.loads['foot_'+side]>5)
      }
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Extended Triangle'){
      for(const side of ['l','r']){
        const {loads}=a.sites.find(s=>s.name==='foot_'+side)
        assert.ok(loads['foot_'+side]>250&&loads['arch_'+side]>15)
      }
      assert.ok(d.qpos[61]<.13&&d.qpos[71]<.13)
      assert.ok([8,11,14,17,20].reduce((v,k)=>v+d.qpos[k],0)>.4)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Revolved Triangle'){
      for(const side of ['l','r']){
        const {loads}=a.sites.find(s=>s.name==='foot_'+side)
        assert.ok(loads['foot_'+side]>150&&loads['arch_'+side]>10)
      }
      assert.ok(d.qpos[61]<.13&&d.qpos[71]<.13)
      assert.ok([9,12,15,18,21].reduce((v,k)=>v+d.qpos[k],0)>.69)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Extended Side Angle'){
      for(const side of ['l','r']){
        const {loads}=a.sites.find(s=>s.name==='foot_'+side)
        assert.ok(loads['foot_'+side]>190&&loads['hallux_'+side]>15)
      }
      assert.ok(d.qpos[61]<.1&&d.qpos[71]>1.2&&d.qpos[32]>2.65)
      assert.ok([8,11,14,17,20].reduce((v,k)=>v+d.qpos[k],0)>.65)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Revolved Side Angle'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.loads.foot_l>350&&l.loads.arch_l>100&&r.normal>110)
      assert.ok(d.qpos[61]<.15&&d.qpos[71]>1.35)
      assert.ok([9,12,15,18,21].reduce((v,k)=>v+d.qpos[k],0)>.78)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Pyramid'){
      for(const side of ['l','r']){
        const {loads}=a.sites.find(s=>s.name==='foot_'+side)
        assert.ok(loads['foot_'+side]>130&&loads['arch_'+side]>20)
      }
      assert.ok(d.qpos[61]<.10&&d.qpos[71]<.10)
      assert.ok([7,10,13,16,19].reduce((v,k)=>v+d.qpos[k],0)>1.5)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='High Lunge'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.loads.foot_l>350&&l.loads.arch_l>100)
      assert.ok(r.loads.hallux_r>75&&r.loads.toes_r>40&&!r.loads.foot_r)
      assert.ok(d.qpos[61]<.15&&d.qpos[71]>1.30)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Crescent Lunge'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.loads.foot_l>380&&l.loads.hallux_l>40)
      assert.ok(r.loads.hallux_r>100&&r.loads.toes_r>45&&!r.loads.foot_r)
      assert.ok(d.qpos[31]>3&&d.qpos[46]>3&&d.qpos[71]>1.35)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Low Lunge'){
      const [l,k,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.loads.foot_l>160&&l.loads.arch_l>45&&k.normal>320&&r.normal>60)
      assert.ok(d.qpos[31]>3&&d.qpos[46]>3&&d.qpos[71]>1.45)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Side Lunge'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(l.normal>450&&r.normal>80)
      assert.ok(d.qpos[61]<.15&&d.qpos[71]>1.8)
      if(i===0){
        const {muscles}=sim.directEnvironment()
        const quads=muscles.flatMap((m,k)=>/^(rectus_femoris|vastus_.*)_l$/.test(m.ids[0])?[k]:[])
        assert.equal(quads.length,4)
        for(const k of quads){
          const start=d.moment_rowadr[k]
          const j=d.moment_colind.slice(start,start+d.moment_rownnz[k]).indexOf(70)
          assert.ok(j>=0&&d.actuator_moment[start+j]<-.025)
        }
      }
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Tree'){
      assert.ok(a.sites.find(s=>s.name==='foot_l').normal>680)
      assert.ok(d.qpos[71]<.05&&d.qpos[61]>2.5&&d.xpos[raised]>.50)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Warrior III'){
      assert.ok(a.sites.find(s=>s.name==='foot_l').normal>680)
      assert.ok(Math.abs(d.qpos[71])<.05&&Math.abs(d.qpos[61])<.05)
      const {byId}=sim.directEnvironment()
      assert.ok(d.xpos[raised]>.75&&d.xpos[raised+1]<-.6)
      for(const hand of ['hand_l','hand_r'])assert.ok(d.xpos[3*byId[hand]+2]>.85)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Half Moon'){
      const [foot,hand]=supports.map(id=>a.sites.find(s=>s.name===id))
      assert.ok(foot.normal>620&&hand.normal<55)
      assert.ok(d.xpos[raised]>.70&&d.xpos[3*sim.directEnvironment().byId.hand_r+1]>1.20)
      assert.ok(Math.abs(d.qpos[61])<.08&&Math.abs(d.qpos[71])<.1)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Revolved Half Moon'){
      assert.ok(a.sites.find(s=>s.name==='foot_l').normal>680)
      assert.ok(d.xpos[raised]>.70&&d.xpos[raised+1]<-.6)
      const {byId}=sim.directEnvironment()
      assert.ok(Math.abs(d.xpos[byId.hand_r*3+1]-d.xpos[byId.hand_l*3+1])>.65)
      assert.ok([9,12,15,18,21].reduce((sum,k)=>sum+d.qpos[k],0)>.62)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Dancer'){
      assert.ok(a.sites.find(s=>s.name==='foot_l').normal>680)
      const {byId}=sim.directEnvironment()
      const wrist=3*byId.hand_r
      assert.ok(Math.hypot(...[0,1,2].map(k=>d.xpos[wrist+k]-d.xpos[raised-1+k]))<.15)
      assert.ok(d.xpos[raised]>1.2&&d.xpos[3*byId.hand_l+1]>1.5&&d.qpos[61]>1.7)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Standing Split'){
      const [foot,l,r]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(foot>580&&Math.abs(l-r)<5)
      assert.ok(d.xpos[raised]>1.45&&Math.abs(d.qpos[71])<.08&&Math.abs(d.qpos[61])<.08)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Extended Hand to Big Toe'){
      assert.ok(a.sites.find(s=>s.name==='foot_l').normal>680)
      const {byId}=sim.directEnvironment()
      const index=3*byId.index_03_r,toe=3*byId.hallux_r
      assert.ok(Math.hypot(...[0,1,2].map(k=>d.xpos[index+k]-d.xpos[toe+k]))<.04)
      assert.ok(d.xpos[raised]>1&&Math.abs(d.qpos[61])<.03&&Math.abs(d.qpos[71])<.03)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Standing Figure Four'){
      assert.ok(a.sites.find(s=>s.name==='foot_l').normal>680)
      assert.ok(d.xpos[raised]>.4&&d.xpos[raised-1]>0)
      assert.ok(d.qpos[71]>.8&&d.qpos[71]<.95&&d.qpos[61]>1.95&&d.qpos[60]>.95)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Extended Puppy'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(const j of [0,2,4])assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(loads[0]>220&&loads[2]>50&&d.qpos[1]>.4)
      assert.ok(d.qpos[61]>1.5&&d.qpos[71]>1.5)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Gate'){
      const light=['foot_r']
      const [shin,foot,toe]=[...supports,...light].map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(shin>460&&foot>165&&toe>5&&toe<15)
      assert.ok(d.qpos[71]<.04&&d.qpos[61]>1.5&&d.qpos[61]<1.75)
      assert.ok([8,11,14,17,20].reduce((sum,k)=>sum+d.qpos[k],0)>.55)
      assert.ok(a.sites.every(s=>s.normal<=5||light.includes(s.name)||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Thunderbolt'){
      const [l,r,lf,rf]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(Math.abs(l-r)<2&&Math.abs(lf-rf)<2&&l>150&&lf>150)
      assert.ok(d.qpos[61]>2.5&&d.qpos[71]>2.5&&d.qpos[1]>.28)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Lizard'){
      const light=['foot_r']
      const [shin,foot,l,r,toe]=[...supports,...light].map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(shin>200&&foot>220&&l>25&&r>100&&toe>5&&toe<20)
      const {byId}=sim.directEnvironment()
      const front=3*byId.foot_l
      assert.ok(d.xpos[front+2]>.25&&d.xpos[front]>d.xpos[3*byId.hand_l])
      assert.ok(d.xpos[raised+1]<-.45&&d.qpos[71]>1.45&&d.qpos[71]<1.9)
      assert.ok(a.sites.every(s=>s.normal<=5||light.includes(s.name)||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Half Splits'){
      const [shin,heel,toe]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(shin>380&&heel>175&&toe>60)
      const {byId}=sim.directEnvironment()
      assert.ok(d.xpos[3*byId.foot_l+2]>.65&&d.xpos[3*byId.hallux_l+1]>.10)
      assert.ok(Math.abs(d.qpos[71])<.05&&d.qpos[61]>1.5&&d.qpos[61]<1.7)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Thread the Needle'){
      const light=['foot_l','foot_r']
      const [l,r]=light.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(l>5&&l<15&&r>5&&r<15)
      const {byId}=sim.directEnvironment()
      assert.ok(d.xpos[3*byId.hand_l]<-.3&&d.xpos[3*byId.hand_r+2]>.75)
      assert.ok([9,12,15,18,21].reduce((sum,k)=>sum+d.qpos[k],0)<-.55)
      assert.ok(a.sites.every(s=>s.normal<=5||light.includes(s.name)||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Easy Pose'){
      const [seat,l,r]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(seat>500&&Math.abs(l-r)<24)
      const {byId}=sim.directEnvironment()
      assert.ok(d.xpos[3*byId.toes_r+2]>d.xpos[3*byId.toes_l+2]+.08)
      assert.ok(d.qpos[61]>1.9&&d.qpos[71]>2.25)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Lotus'){
      const [seat,shin]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(seat>500&&shin>145)
      const {byId,floorSamples}=sim.directEnvironment()
      assert.ok(d.xpos[3*byId.toes_r]>0&&d.xpos[3*byId.toes_l]<0)
      if(i%100===0)assert.ok(floorSamples().filter(p=>/^(foot|arch|hallux|toes)_/.test(p.id)).every(p=>p.at.y>.01))
      assert.ok(d.qpos[61]>2.4&&d.qpos[71]>2.3)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Half Lotus'){
      const [seat,foot]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(seat>550&&foot>85)
      const {byId,floorSamples}=sim.directEnvironment()
      assert.ok(d.xpos[3*byId.toes_l]<0&&d.qpos[71]>2.4)
      if(i%100===0)assert.ok(floorSamples().filter(p=>/^(foot|arch|hallux|toes)_l/.test(p.id)).every(p=>p.at.y>.015))
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Bound Angle'){
      const [seat,l,r]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(seat>500&&Math.abs(l-r)<1)
      const {byId,floorSamples}=sim.directEnvironment()
      if(i%100===0){
        const feet=floorSamples().filter(p=>/^(foot|arch|hallux|toes)_/.test(p.id))
        assert.ok(Math.min(...feet.map(p=>Math.abs(p.at.x)))<.03)
      }
      assert.ok(d.xpos[3*byId.shin_l]-d.xpos[3*byId.shin_r]>.65)
      assert.ok(d.qpos[61]>2.45&&d.qpos[71]>2.45)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Half Boat'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>680)
      const {byId}=sim.directEnvironment()
      assert.ok(Math.abs(d.qpos[61]-d.qpos[71])<.01&&d.qpos[61]>.8&&d.qpos[61]<.92)
      for(const id of ['foot_l','foot_r','hand_l','hand_r'])assert.ok(d.xpos[3*byId[id]+1]>.3)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Hero'){
      const [l,r,lf,rf]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(Math.abs(l-r)<2&&Math.abs(lf-rf)<2&&l>120&&lf>120)
      assert.ok(d.qpos[61]>2.5&&d.qpos[71]>2.5)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Heron'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>450)
      assert.ok(d.qpos[61]>2.4&&d.qpos[71]<.12&&d.qpos[68]>1.95)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Head to Knee'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>400)
      assert.ok(d.qpos[61]>2&&d.qpos[71]<.17&&d.qpos[4]>.13)
      assert.ok(d.qpos[34]>-.05&&d.qpos[49]>-.05)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Cow Face'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>575)
      assert.ok(d.qpos[61]>2.3&&d.qpos[71]>2.1&&d.qpos[46]>2.8&&d.qpos[31]<-.55)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Half Lord of the Fishes'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>500)
      assert.ok([9,12,15,18,21].reduce((sum,k)=>sum+d.qpos[k],0)>.51)
      assert.ok(d.qpos[24]+d.qpos[27]>.45)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Bharadvaja’s Twist'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>480)
      assert.ok([9,12,15,18,21].reduce((sum,k)=>sum+d.qpos[k],0)<-.60)
      assert.ok(d.qpos[24]+d.qpos[27]<-.5)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Marichi I'){
      assert.ok(a.sites.find(s=>s.name==='foot_r').normal>80)
      assert.ok([7,10,13,16,19].reduce((sum,k)=>sum+d.qpos[k],0)>.49)
      assert.ok(d.qpos[61]<.17&&d.qpos[71]>1.8)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Marichi III'){
      assert.ok(a.sites.find(s=>s.name==='pelvis').normal>500)
      assert.ok([9,12,15,18,21].reduce((sum,k)=>sum+d.qpos[k],0)>.52)
      assert.ok(d.qpos[61]<.16&&d.qpos[71]>1.8)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Sleeping Pigeon'){
      const [l,r]=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(Math.abs(l-r)<2&&l>35)
      assert.ok(a.sites.some(s=>s.name==='foot_r'&&s.normal>4))
      assert.ok(d.qpos[61]<.12&&d.qpos[71]>1.7)
      assert.ok(a.sites.every(s=>s.normal<=5||s.name==='foot_r'||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='One-Legged King Pigeon'){
      assert.ok(d.xpos[raised]>.37&&d.qpos[61]>1.35)
      const {byId}=sim.directEnvironment()
      for(const finger of ['middle_03_l','middle_03_r'])
        assert.ok(Math.hypot(...[0,1,2].map(k=>d.xpos[3*byId[finger]+k]-d.xpos[3*byId.hallux_r+k]))<.145)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='One-Legged King Pigeon II'){
      assert.ok(d.xpos[raised]>.30&&d.qpos[61]>1.45&&d.qpos[71]>1.45)
      assert.ok(d.qpos[31]>2.8&&d.qpos[46]>2.8)
      const list=d.contact
      let touching=false
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[1]>.38&&c.pos[1]<.45&&c.pos[2]<-.55)touching=true
        c.delete()
      }
      list.delete()
      assert.ok(touching,'right hand and raised foot remain in contact')
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Pigeon'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(d.qpos[4]<-.48&&d.qpos[61]>1.5&&d.qpos[71]>1.5)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Plank'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(loads[0]>210&&loads[2]>100)
      assert.ok(d.qpos[61]<.05&&d.qpos[71]<.05&&Math.abs(d.qpos[34])<.08&&Math.abs(d.qpos[49])<.08)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Dolphin Plank'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(loads[0]>210&&loads[2]>100)
      assert.ok(d.qpos[61]<.05&&d.qpos[71]<.05&&d.qpos[34]>1.4&&d.qpos[49]>1.4)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Three-Legged Dog'){
      assert.ok(a.sites.find(s=>s.name==='foot_r').normal>300)
      assert.ok(d.qpos[61]<.14&&d.qpos[71]<.14&&d.xpos[sim.directEnvironment().byId.foot_l*3+1]>1.1)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Dolphin'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(loads[0]>190&&loads[2]>120)
      assert.ok(d.qpos[61]<.05&&d.qpos[71]<.05&&d.qpos[34]>1.4&&d.qpos[49]>1.4)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Crow'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(loads[0]>340&&d.qpos[61]>2.3&&d.qpos[71]>2.3)
      for(const side of ['r','l']){
        const ids=sim.directEnvironment().byId
        assert.ok(d.xpos[ids['foot_'+side]*3+1]>.10)
        const knee=ids['shin_'+side]*3,elbow=ids['forearm_'+side]*3
        assert.ok(Math.hypot(...[0,1,2].map(j=>d.xpos[knee+j]-d.xpos[elbow+j]))<.15)
      }
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Side Crow'){
      assert.ok(d.qpos[61]>2.2&&d.qpos[71]>2.2)
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.foot_l*3+1]>.40&&d.xpos[ids.foot_r*3+1]>.40)
      assert.ok([9,12,15,18,21].reduce((s,k)=>s+d.qpos[k],0)>.50)
      assert.ok(Math.hypot(...[0,1,2].map(j=>d.xpos[ids.shin_r*3+j]-d.xpos[ids.forearm_r*3+j]))<.12)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Scale'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      const ids=sim.directEnvironment().byId
      assert.ok(loads[0]>340&&d.xpos[ids.pelvis*3+1]>.14)
      assert.ok(d.xpos[ids.foot_l*3]<0&&d.xpos[ids.foot_r*3]>0)
      for(const side of ['r','l'])assert.ok(d.xpos[ids['foot_'+side]*3+1]>.05)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Peacock'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      const ids=sim.directEnvironment().byId
      assert.ok(d.qpos[34]>.33&&d.qpos[49]>.33&&d.qpos[61]<.08&&d.qpos[71]<.08)
      for(const side of ['r','l']){
        const ankle=ids['foot_'+side]*3,elbow=ids['forearm_'+side]*3
        assert.ok(d.xpos[ankle+1]>.25&&Math.abs(d.xpos[ankle+1]-d.xpos[head*3+1])<.18)
        assert.ok(Math.abs(d.xpos[elbow])<.105&&d.xpos[elbow+1]<d.xpos[ids.spine_03*3+1])
      }
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Shoulder-Pressing Pose'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.foot_l*3]<0&&d.xpos[ids.foot_r*3]>0)
      assert.ok(d.xpos[ids.pelvis*3+1]>.11)
      for(const side of ['r','l'])assert.ok(d.xpos[ids['foot_'+side]*3+1]>.08)
      const list=d.contact, sides=new Set()
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[1]>.25&&c.pos[1]<.35)sides.add(Math.sign(c.pos[0]))
        c.delete()
      }
      list.delete()
      assert.equal(sides.size,2)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Eight-Angle'){
      const ids=sim.directEnvironment().byId
      const l=ids.foot_l*3,r=ids.foot_r*3
      assert.ok(d.xpos[r]>d.xpos[l]&&d.xpos[l]>.35&&d.xpos[r+1]>.27&&d.xpos[l+1]>.38)
      assert.ok(Math.hypot(...[0,1,2].map(j=>d.xpos[l+j]-d.xpos[r+j]))<.13)
      assert.ok(d.qpos[61]<.2&&d.qpos[71]<.2)
      const list=d.contact
      let touching=false
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[0]>.2&&c.pos[1]>.28&&c.pos[2]>.35)touching=true
        c.delete()
      }
      list.delete()
      assert.ok(touching)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Sage Koundinya I'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.foot_l*3+2]<-.75&&d.xpos[ids.foot_r*3]>.7)
      for(const side of ['r','l'])assert.ok(d.xpos[ids['foot_'+side]*3+1]>.19)
      assert.ok(d.qpos[61]<.12&&d.qpos[71]<.12)
      const list=d.contact
      let touching=false
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[0]>.3&&c.pos[1]>.2&&c.pos[2]>.14)touching=true
        c.delete()
      }
      list.delete()
      assert.ok(touching)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Sage Koundinya II'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.foot_r*3+2]<-.75&&d.xpos[ids.foot_l*3]>.8)
      for(const side of ['r','l'])assert.ok(d.xpos[ids['foot_'+side]*3+1]>.13)
      assert.ok(d.qpos[61]<.15&&d.qpos[71]<.15)
      const list=d.contact
      let touching=false
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[0]>.3&&c.pos[1]>.2&&c.pos[2]>.08)touching=true
        c.delete()
      }
      list.delete()
      assert.ok(touching)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Bow'){
      const ids=sim.directEnvironment().byId
      for(const side of ['r','l']){
        assert.ok(d.xpos[ids['foot_'+side]*3+1]>.6)
        assert.ok(d.xpos[ids['shin_'+side]*3+1]>.4)
      }
      assert.ok(Math.abs(d.qpos[61]-d.qpos[71])<.01)
      const list=d.contact, sides=new Set()
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[1]>.60)sides.add(Math.sign(c.pos[0]))
        c.delete()
      }
      list.delete()
      assert.equal(sides.size,2)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Half Frog'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.foot_l*3+1]>.33&&d.qpos[71]>2&&d.qpos[61]<.15)
      const list=d.contact
      let touching=false
      for(let j=0;j<d.ncon;j++){
        const c=list.get(j)
        if(c.geom1!==0&&c.pos[0]>.08&&c.pos[1]>.42&&c.pos[2]<-.07)touching=true
        c.delete()
      }
      list.delete()
      assert.ok(touching)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Locust'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.head*3+1]>.32)
      for(const side of ['r','l']){
        assert.ok(d.xpos[ids['foot_'+side]*3+1]>.61)
        assert.ok(d.xpos[ids['shin_'+side]*3+1]>.39)
        assert.ok(d.xpos[ids['hand_'+side]*3+1]>.14)
        assert.ok(Math.abs(d.xpos[ids['hand_'+side]*3])>.6)
      }
      for(const part of ['foot','shin','hand','forearm','upper_arm'])
        assert.ok(Math.abs(d.xpos[ids[part+'_l']*3+1]-d.xpos[ids[part+'_r']*3+1])<.002)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='One-Legged Bridge'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.foot_l*3+1]>.93&&d.qpos[71]<.09)
      assert.ok(d.xpos[ids.pelvis*3+1]>.19)
      const normal=id=>a.sites.find(s=>s.name===id)?.normal??0
      assert.ok(Math.abs(normal('scapula_l')-normal('scapula_r'))<4)
      assert.ok(!normal('neck_01')&&!normal('neck_02'))
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Wheel'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.pelvis*3+1]>.55&&d.xpos[ids.head*3+1]>.13)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Upward Facing Two-Foot Staff'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(d.xpos[sim.directEnvironment().byId.pelvis*3+1]>.45)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Wild Thing'){
      const ids=sim.directEnvironment().byId
      assert.ok(d.xpos[ids.hand_r*3+1]>.6&&d.qpos[71]<.12&&d.qpos[61]>1.4)
      assert.ok(a.sites.find(s=>s.name==='foot_r').loads.arch_r>160)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Supine Twist'){
      assert.ok([9,12,15,18,21].reduce((sum,i)=>sum+d.qpos[i],0)<-.55)
      assert.ok(d.qpos[61]>1.2&&d.qpos[71]>1.2)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Side-Reclining Leg Lift'){
      const toe=a.sites.find(s=>s.name==='foot_l')?.normal
      assert.ok(toe>8&&toe<14&&d.qpos[59]>1.28&&d.qpos[61]<.12&&d.qpos[71]<.12)
      assert.ok(a.sites.every(s=>s.normal<=5||s.name==='foot_l'||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Supported Headstand'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<4;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(loads[4]>220&&loads[4]<260&&d.qpos[61]<.08&&d.qpos[71]<.08)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Feathered Peacock'){
      const light=['radius_r','radius_l']
      const [r,l,x,y]=[...supports,...light].map(id=>a.sites.find(s=>s.name===id).normal)
      assert.ok(Math.abs(r-l)<1&&Math.abs(x-y)<1&&x>6&&x<9&&y>6&&y<9)
      assert.ok(d.qpos[61]<.09&&d.qpos[71]<.09&&d.xpos[raised]>1.45)
      assert.ok(!a.sites.some(s=>s.name==='head'&&s.normal>0))
      assert.ok(a.sites.every(s=>s.normal<=5||light.includes(s.name)||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Supported Shoulderstand'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(d.xpos[raised]>1.18&&d.qpos[61]<.04&&d.qpos[71]<.04)
      assert.ok(!a.sites.some(s=>['neck','head'].includes(s.name)&&s.normal>0))
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Plow'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      const light=['foot_r','foot_l']
      for(const id of light)assert.ok(Math.abs(a.sites.find(s=>s.name===id).normal-9)<1)
      assert.ok(d.qpos[61]<.04&&d.qpos[71]<.04&&d.xpos[raised+1]<d.xpos[head*3+2]-.25)
      assert.ok(a.sites.every(s=>s.normal<=5||light.includes(s.name)||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Scorpion'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      const pelvis=sim.directEnvironment().byId.pelvis
      assert.ok(pelvis>0)
      const height=d.xpos[3*pelvis+1]
      assert.ok(height>.7&&Math.abs(height-d.qpos[1])<1e-8)
      assert.ok(d.qpos[61]>1.9&&d.qpos[71]>1.9&&d.qpos[1]>.7)
      assert.ok([7,10,13,16,19].reduce((sum,i)=>sum+d.qpos[i],0)<-.35)
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Squat'){
      const loads=supports.map(id=>a.sites.find(s=>s.name===id).normal)
      for(let j=0;j<loads.length;j+=2)assert.ok(Math.abs(loads[j]-loads[j+1])<2)
      assert.ok(d.qpos[61]>1.85&&d.qpos[71]>1.85)
      for(const side of ['r','l']){
        const f=a.sites.find(s=>s.name==='foot_'+side).loads
        assert.ok(f['foot_'+side]>250&&f['arch_'+side]>10&&f['hallux_'+side]>50)
      }
      assert.ok(a.sites.every(s=>s.normal<=5||supports.includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Bird Dog'){
      assert.ok(d.xpos[raised]>.30)
      assert.ok(d.xpos[sim.directEnvironment().byId.hand_l*3+1]>.30)
      assert.ok(a.sites.every(s=>s.normal<=5||['palm_r','shin_l','foot_l'].includes(s.name)))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
    }
    if(name==='Airplane'){
      assert.ok(d.xpos[raised]>.6)
      const foot=a.sites.find(s=>s.name==='foot_l')
      assert.ok(foot.loads.hallux_l>20&&foot.loads.foot_l>100&&foot.loads.arch_l>100)
      const {byId}=sim.directEnvironment()
      const delta=(x,y,k=0)=>d.xpos[3*byId[x]+k]-d.xpos[3*byId[y]+k]
      assert.ok(Math.abs(Math.atan2(delta('toes_l','foot_l'),delta('toes_l','foot_l',2)))<5*Math.PI/180)
      assert.ok(Math.abs(delta('head','pelvis'))<.01)
      assert.ok(Math.abs(delta('thigh_r','thigh_l',1))<.01)
      assert.ok(a.sites.some(s=>s.name==='foot_l'&&s.normal>650))
      assert.ok(a.sites.every(s=>s.normal<=5||s.name==='foot_l'))
      assert.ok(a.rows.every(m=>m.value>=0&&m.value<=1))
      for(const [k,axis] of axes.entries())
        assert.ok(Math.abs(d.qpos[k+7]-rest.pose[k+7])<Math.PI/180,axis.name)
    }
    if(name==='Child’s Pose'&&i>50){
      for(const id of ['palm','shin','foot']){
        const [left,right]=['l','r'].map(side=>a.sites.find(s=>s.name===id+'_'+side)?.normal)
        assert.ok(left>5&&right>5&&Math.abs(left-right)<10)
      }
    }
    if(name==='Downward-Facing Dog'&&i>50){
      for(const id of ['palm','foot']){
        const [left,right]=['l','r'].map(side=>a.sites.find(s=>s.name===id+'_'+side))
        assert.ok(left.normal>120&&right.normal>120&&Math.abs(left.normal-right.normal)<10)
        if(id==='palm')assert.ok(left.loads.hand_l>100&&right.loads.hand_r>100)
      }
    }
    if(name==='Reclining Hero'&&i>50){
      for(const id of ['scapula','foot','thigh']){
        const [left,right]=['l','r'].map(side=>a.sites.find(s=>s.name===id+'_'+side)?.normal)
        assert.ok(Math.abs(left-right)<10)
      }
    }
    if(name==='Goddess'&&i>50){
      const [left,right]=supports.map(id=>a.sites.find(s=>s.name===id)?.normal)
      assert.ok(left>300&&right>300&&Math.abs(left-right)<10)
    }
    if(['One-Legged Mountain','Eagle'].includes(name)){
      assert.ok(d.xpos[raised]>.2)
      if(i>50)assert.ok(a.sites.some(s=>s.name==='foot_l'&&s.normal>600))
      for(const j of arms)armTurn=Math.max(armTurn,Math.abs(d.qpos[j]-rest.pose[j])*180/Math.PI)
    }
    if(name==='Revolved Head to Knee')assert.ok(d.qpos[hipR]<Math.PI/3)
    if(name==='Pigeon Stretch')assert.ok(d.qpos[hip]<Math.PI/3)
    if(i>50)for(const id of supports)assert.ok(a.sites.some(s=>s.name===id&&s.normal>20))
    if(i>=3750)assert.ok(r.sway<.001)
  }
  if(['One-Legged Mountain','Eagle'].includes(name))t.diagnostic('Upper arm rotation '+armTurn.toFixed(2))
  assert.equal(session.reason,'Held 90 s')
})

test('Eagle can refit an older muscle seed after enabling the finger tendons',async t=>{
  const {restForRig}=await import('../src/pose-hold.js')
  const {refitLimit}=await import('../training/issue-fit.js')
  const sim=trainingBody('Eagle',{pad:.001})
  t.after(()=>sim.dispose())
  const e=sim.directEnvironment()
  const rest={pose:Array.from(e.data.qpos),drive:Array(e.actions.length).fill(.05)}
  const control={fingerPaths:true}
  const extended=trainingBody('Eagle',{pad:.001,...control})
  t.after(()=>extended.dispose())
  const target=extended.directEnvironment()
  const seed=restForRig(target,rest)
  assert.ok(seed.drive.length>rest.drive.length)
  assert.deepEqual(seed.drive.slice(0,rest.drive.length),rest.drive)
  assert.ok(seed.drive.slice(rest.drive.length).every(x=>x===0))
  assert.equal(restForRig({muscles:[...e.muscles,{ids:['unexpected']}]},rest),rest)
  assert.doesNotThrow(()=>refitLimit('Eagle',{control,rest},'hand_l_deviation',3,false))
})

for(const name of ['Extended Puppy','Lizard','Hero']){
  test(name+' accepts new finger tendons without a saved muscle seed',t=>{
    const control={fingerPaths:true,body:{handWeight:120}}
    const sim=trainingBody(name,{pad:.001,...control})
    t.after(()=>sim.dispose())
    const session=poseHold(sim,name,null,false,90,control)
    const {analysis:a}=session.advance(.1)
    assert.equal(a.assistJoint+a.assistMoment,0)
    assert.ok(a.rows.length>0&&a.rows.every(m=>m.value>=0&&m.value<=1))
  })
}

test('Per-joint contact sensing preserves grouped ground loads and moments',t=>{
  const name='Downward-Facing Dog'
  const sim=trainingBody(name,{pad:.001})
  t.after(()=>sim.dispose())
  const e=sim.directEnvironment()
  const session=poseHold(sim,name,starts[name],false,90,{body:{verticalShare:1}})
  const {analysis:a}=session.advance(.1)
  assert.equal(a.assistJoint+a.assistMoment,0)
  const grouped=e.contacts(),individual=e.contacts(true)
  assert.ok(grouped.length>0&&individual.length>grouped.length)
  for(const s of grouped){
    const parts=individual.filter(p=>p.name===s.name)
    assert.ok(parts.every(p=>Number.isInteger(e.byId[p.joint])))
    assert.ok(Math.abs(s.normal-parts.reduce((v,p)=>v+p.normal,0))<1e-6)
    for(const k of ['x','z']){
      const total=parts.reduce((v,p)=>v+p.at[k]*p.normal,0)
      assert.ok(Math.abs(s.at[k]*s.normal-total)<1e-6)
    }
  }
})

test('Thunderbolt keeps both quadriceps groups extending through deep knee flexion',t=>{
  const sim=trainingBody('Thunderbolt',{pad:.001,bilateral:true,kneeWrap:'close'})
  t.after(()=>sim.dispose())
  const e=sim.directEnvironment(),{data:d,axes,muscles}=e
  for(const side of ['r','l']){
    const k=axes.findIndex(a=>a.name==='shin_'+side+'_flexion')+7
    assert.ok(k>=7)
    const paths=muscles.flatMap((m,i)=>/^(rectus_femoris|vastus_.*)_/.test(m.ids[0])&&m.side===side?[i]:[])
    assert.equal(paths.length,4)
    for(let angle=0;angle<=160;angle+=2){
      d.qpos[k]=angle*Math.PI/180
      e.inverseAtRest()
      for(const path of paths){
        const start=d.moment_rowadr[path]
        const index=d.moment_colind.slice(start,start+d.moment_rownnz[path]).indexOf(k-1)
        assert.ok(index>=0&&d.actuator_moment[start+index]<-.025,muscles[path].name+' at '+angle)
      }
    }
  }
})
