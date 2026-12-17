import {inputs,infer} from '../src/neural.js'

export function generator(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}

// Deterministic mini-batch Adam. Both the shared nonlinear features and
// their output weights are trained. No dependencies or network requests.
export function fit(rows,check,seed,epochs=10){
  const random=generator(seed),width=16,size=width*(inputs+2)+1
  const w=Array.from({length:size},()=>.5*(random()-.5))
  const net={width,weights:w},hidden=[],grad=new Float64Array(size)
  const mean=grad.slice(),variance=grad.slice()
  let step=0
  for(let epoch=0;epoch<epochs;epoch++){
    check()
    for(let i=rows.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1))
      ;[rows[i],rows[j]]=[rows[j],rows[i]]
    }
    for(let b=0;b<rows.length;b+=128){
      grad.fill(0)
      for(let i=b;i<Math.min(rows.length,b+128);i++){
        const x=rows[i],delta=(infer(net,x,hidden)-x[inputs])*x[3]
        const base=width*(inputs+1)
        grad[base]+=delta
        let k=0
        for(let h=0;h<width;h++){
          const a=hidden[h],dy=delta*w[base+1+h]*(1-a*a)
          grad[base+1+h]+=delta*a
          grad[k++]+=dy
          for(let j=0;j<inputs;j++)grad[k++]+=dy*x[j]
        }
      }
      step++
      const rate=.003*(1-epoch/epochs)*Math.sqrt(1-.999**step)/(1-.9**step)
      for(let j=0;j<size;j++){
        mean[j]=.9*mean[j]+.1*grad[j]
        variance[j]=.999*variance[j]+.001*grad[j]**2
        w[j]-=rate*mean[j]/(Math.sqrt(variance[j])+1e-8)
      }
    }
  }
  return net
}
