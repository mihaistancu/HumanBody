import {test} from 'node:test'
import assert from 'node:assert/strict'
import meta from '../public/rig/human-muscle-rig.json' with {type:'json'}
import {createRig,poses,vec} from '../src/pose.js'
import {estimate,distribute} from '../src/mechanics.js'
const rig=createRig(meta)
const solve=(pose,kg,load)=>estimate(rig,rig.solve(pose),kg,load)
const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,`${x} differs from ${y}`)
const value=(e,name,s)=>e.rows.find(row=>row.name===name&&row.side===s)?.value||0
test('Minimum-norm sharing respects capacity and redistributes excess',()=>{
  const [a,b]=distribute(5,[4,3])
  near(a,.8)
  near(b,.6)
  assert.deepEqual(distribute(9,[8,2]),[1,.5])
  assert.deepEqual(distribute(15,[8,2]),[1,1])
})
test('All preset poses conserve force and moment about the center of mass',()=>{
  near(meta.masses.reduce((total,m)=>total+m.share,0),1)
  for(const [name,pose] of Object.entries(poses)){
    const e=solve(pose)
    assert.ok(!e.unbalanced,name)
    const resultant=e.reactions.reduce((sum,v)=>sum.add(v),vec([0,0,0]))
    near(resultant.distanceTo(vec([0,70*9.81,0])),0)
    const moment=e.contacts.reduce((v,p,i)=>v.add(p.clone().sub(e.com).cross(e.reactions[i])),vec([0,0,0]))
    near(moment.length(),0)
    for(const row of e.rows){
      assert.ok(row.value>=0&&row.value<=1)
      for(const id of row.ids)assert.ok(meta.structures.some(s=>s.id===id),id)
    }
  }
})
test('A hand load changes shoulder torque by force times horizontal distance',()=>{
  const pose=poses['T-pose'],a=solve(pose),b=solve(pose,70,3)
  const {p,point}=rig.solve(pose)
  const distance=point('hand_l',meta.anchors.palm_l.offset).x-p.upper_arm_l.x
  near(b.moments.upper_arm_l[0]-a.moments.upper_arm_l[0],distance*3*9.81)
  near(b.moments.upper_arm_l[0],b.moments.upper_arm_r[0])
  assert.ok(value(b,'Lateral deltoid','l')>value(a,'Lateral deltoid','l'))
})
test('Knee demand responds to continuous angle edits and mirrors across sides',()=>{
  const pose=structuredClone(poses['Warrior II'])
  const a=solve(pose)
  assert.ok(value(a,'Quadriceps','l')>value(a,'Quadriceps','r'))
  pose.shin_l.flexion+=8
  const b=solve(pose)
  assert.ok(value(b,'Quadriceps','l')>value(a,'Quadriceps','l'))
  const mirrored={neck:{rotation:-65}}
  for(const [key,val] of Object.entries(pose))if(key!=='neck')mirrored[key.slice(0,-1)+(key.endsWith('l')?'r':'l')]=val
  near(value(b,'Quadriceps','l'),value(solve(mirrored),'Quadriceps','r'))
})
test('Unsupported stances and overloads are flagged',()=>{
  assert.ok(solve({...poses.Mountain,spine:{side_bend:45},pelvis:{side_bend:40}}).unbalanced)
  assert.ok(solve(poses['T-pose'],70,50).residual>0)
})

test('Rope and Garland keep both lower legs separated and soles level',()=>{
  for(const name of ['Rope','Garland']){
    const {p,feet}=rig.solve(poses[name])
    const clearance=name==='Rope' ? .06 : .17
    for(const [i,s] of ['l','r'].entries()){
      const sign=i===0?1:-1
      const [heel,ball]=feet[i]
      for(const point of [p['shin_'+s],p['foot_'+s],heel,ball]){
        assert.ok(sign*point.x>=clearance,name+' '+s+' crosses the midline clearance')
      }
      assert.ok(Math.abs(heel.y-ball.y)<.01,name+' heel lifted')
    }
  }
})

test('Support follows body geometry in upright, resting and inverted poses',()=>{
  const bearers=name=>{
    const e=solve(poses[name])
    return e.sites.filter((s,i)=>e.reactions[i].y>1).map(s=>s.name)
  }
  assert.deepEqual(bearers('Handstand'),['palm_l','palm_r'])
  assert.deepEqual(bearers('Tree'),['foot_l'])
  assert.deepEqual(bearers('Downward-Facing Dog'),['foot_l','palm_l','foot_r','palm_r'])
  assert.ok(bearers('Tabletop').includes('knee_l'))
  assert.ok(solve(poses.Corpse).rows[0].value<.05)
  const abs=name=>value(solve(poses[name]),'Rectus abdominis','')
  assert.ok(abs('Boat')>abs('Plank'))
  assert.ok(abs('Plank')>abs('Downward-Facing Dog'))
})
test('Scale balances on the palms and loads both sides of the abdomen',()=>{
  const e=solve(poses.Scale)
  assert.deepEqual(e.sites.map(s=>s.name),['palm_l','palm_r'])
  for(const force of e.reactions)assert.ok(Math.abs(force.y/e.weight-.5)<.01)
  const [flexion,lateral]=e.moments.spine_01
  assert.ok(flexion>0&&Math.abs(lateral)<1)
  const left=value(e,'Obliques','l'),right=value(e,'Obliques','r')
  assert.ok(left>.05&&right>.05)
  near(left,right)
  near(80*value(e,'Rectus abdominis','')+40*left,flexion)
})

test('Obliques share forward demand and switch sides for mirrored lateral demand',()=>{
  const boat=solve(poses.Boat)
  assert.ok(value(boat,'Obliques','l')>0)
  near(value(boat,'Obliques','l'),value(boat,'Obliques','r'))
  for(const side of ['l','r']){
    const row=boat.rows.find(r=>r.name==='Obliques'&&r.side===side)
    assert.deepEqual(row.ids,['external_oblique_'+side,'internal_oblique_'+side])
    near(value(boat,'Quadratus lumborum',side),0)
  }
  const bend=side_bend=>solve({...poses.Mountain,spine:{side_bend}})
  const a=bend(15),b=bend(-15)
  assert.ok(value(a,'Obliques','r')>value(a,'Obliques','l'))
  near(value(a,'Obliques','r'),value(b,'Obliques','l'))
  near(value(a,'Obliques','l'),value(b,'Obliques','r'))
})

test('Preset angles are distinct and in range, with all modeled groups searchable',()=>{
  const fingerprints=new Set()
  for(const [name,pose] of Object.entries(poses)){
    for(const [id,angles] of Object.entries(pose)){
      if(id==='root')continue
      for(const [axis,value] of Object.entries(angles)){
        const [min,max]=rig.ranges(id)[axis]
        assert.ok(value>=min&&value<=max,name+' '+id+' '+axis)
      }
    }
    const s=rig.solve(pose)
    const fingerprint=Object.values(s.q).flatMap(q=>q.toArray().map(x=>x.toFixed(5))).join(' ')
    assert.ok(!fingerprints.has(fingerprint),name)
    fingerprints.add(fingerprint)
    assert.ok(estimate(rig,s).rows.some(row=>row.name==='Quadriceps'&&row.side==='r'))
  }
})
