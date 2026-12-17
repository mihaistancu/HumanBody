import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fit} from '../training/fit.js'
import {infer,inputs} from '../src/neural.js'
import {recruit} from '../src/muscle-drive.js'
import policy from '../src/predictor.json' with {type:'json'}

test('The learned correction vanishes when actual activation matches recruitment',()=>{
  const x=Array(inputs).fill(.25)
  x[3]=0
  assert.ok(infer(policy,x,[])===0)
})

test('Training is repeatable with the same observations and seed',()=>{
  const samples=()=>Array.from({length:500},(_,i)=>[...Array(inputs).fill(i/500),i/500])
  const fitOnce=()=>fit(samples(),()=>{},17,4)
  assert.deepEqual(fitOnce(),fitOnce())
})

test('A bounded forecast modifies the physical actuator before integration',()=>{
  function command(net){
    const d={ten_length:[1],ten_velocity:[0],qvel:Array(7).fill(0),qpos:Array(8).fill(0),ctrl:[0],actuator_moment:[.04],
      moment_colind:[6],moment_rowadr:[0],moment_rownnz:[1],qfrc_constraint:[0,686]}
    const drive=recruit([{st:{id:'test_l',names:{en:'Test'}}}],d,1/300)
    drive.solve([0,0,0,0,0,0,10],true,false,Array(7).fill(0),{policy:net,weight:686})
    return d.ctrl[0]
  }
  const baseline=command(null),neural=command(policy)
  assert.ok(Math.abs(neural-baseline)>.001)
  assert.ok(neural>0&&neural<350)
})
