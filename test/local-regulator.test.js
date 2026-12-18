import test from 'node:test'
import assert from 'node:assert/strict'
import {regulator} from '../training/local-regulator.js'
import {boundedStep} from '../training/bounded-step.js'
import {exciteTo} from '../src/muscle-feedback.js'

test('bounded fit respects activation reserve and compensates with another muscle',()=>{
 const dx=boundedStep([1],[{v:[-1],cost:1,lo:0,hi:.1},{v:[-1],cost:1,lo:0,hi:1}])
 assert.ok(Math.abs(dx[0]-.1)<1e-8&&Math.abs(dx[1]-.45)<1e-8)
})

test('Riccati feedback stabilizes a coupled unstable system',async()=>{
 const A=[[1.1,.2],[0,1.05]],B=[[0],[.2]]
 const [k]=await regulator(A,B,[1,1],[1],()=>{})
 // Independent finite-horizon backwards recursion with scalar input cost.
 let p=1,q=0,r=1,k0,k1
 for(let i=0;i<200;i++){
  const denom=1+.04*r
  k0=.2*q*1.1/denom
  k1=.2*(.2*q+1.05*r)/denom
  ;[p,q,r]=[1+1.21*p-denom*k0*k0,
   1.1*(.2*p+1.05*q)-denom*k0*k1,
   1+.04*p+.42*q+1.05**2*r-denom*k1*k1]
 }
 assert.ok(Math.hypot(k[0]-k0,k[1]-k1)<1e-8)
})

test('asymmetric muscle lag gives equal small changes in either direction',()=>{
 const change=(x,tau)=>(exciteTo(.5,x)-.5)*(1-Math.exp(-.02/tau))
 assert.ok(Math.abs(change(.6,.036)+change(.4,.075))<1e-12)
 assert.equal(exciteTo(.5,-1),0)
 assert.equal(exciteTo(.5,2),1)
})
