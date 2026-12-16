import {test} from 'node:test'
import assert from 'node:assert/strict'
import meta from '../public/rig/human-muscle-rig.json' with {type:'json'}
import {createRig,poses} from '../src/pose.js'
import {collision,limitEdit} from '../src/collision.js'

const rig=createRig(meta)
const check=angles=>collision(rig.solve(angles))
const edit=(pose,joint,axis,value)=>({...pose,[joint]:{...pose[joint],[axis]:value}})

test('Every preset can load with self-contact checks enabled',()=>{
  for(const [name,pose] of Object.entries(poses))assert.equal(check(pose),undefined,name)
})

test('Tree keeps the raised foot beside the standing leg and stops inward edits',()=>{
  const pose=poses.Tree
  const old={...pose,thigh_r:{flexion:45,abduction:33,rotation:60},shin_r:{flexion:133,rotation:32},foot_r:{inversion:2}}
  assert.ok(check(old))
  const {p,point}=rig.solve(pose)
  const tip=point('toes_r',[0,0,.055])
  assert.ok(tip.y>p.shin_l.y&&tip.x<p.shin_l.x)
  const inward=limitEdit(rig,pose,'thigh_r','abduction',33)
  assert.deepEqual(inward.hit,['left thigh','right foot'])
  const atContact=edit(pose,'thigh_r','abduction',inward.value)
  assert.equal(check(atContact),undefined)
  assert.equal(limitEdit(rig,atContact,'thigh_r','abduction',75).value,75)
})

test('A fast drag cannot jump through the other leg to a clear endpoint',()=>{
  const pose=structuredClone(poses.Tree)
  const original=structuredClone(pose)
  assert.equal(check(edit(pose,'thigh_r','flexion',0)),undefined)
  const {value,hit}=limitEdit(rig,pose,'thigh_r','flexion',0)
  assert.deepEqual(hit,['left thigh','right foot'])
  assert.ok(value>0&&value<=pose.thigh_r.flexion)
  assert.equal(check(edit(pose,'thigh_r','flexion',value)),undefined)
  assert.deepEqual(pose,original)
})

test('Contact covers both sides and stops limbs at the torso, head, hands and feet',()=>{
  for(const [name,joint,axis,target] of [
    ['Mountain','thigh_l','abduction',-30],['Mountain','thigh_r','abduction',-30],
    ['Mountain','thigh_l','flexion',150],['Tree','foot_r','dorsiflexion',-60],
    ['Tree','hand_l','flexion',90],['T-pose','forearm_l','flexion',150],
    ['Chair','neck','side_bend',45],['Warrior II','upper_arm_l','abduction',-40]
  ]){
    const pose=poses[name]
    const {value,hit}=limitEdit(rig,pose,joint,axis,target)
    assert.ok(hit,name+' '+joint)
    assert.notEqual(value,target)
    assert.equal(check(edit(pose,joint,axis,value)),undefined)
  }
  assert.equal(limitEdit(rig,poses['Warrior II'],'shin_l','flexion',87).value,87)
})
