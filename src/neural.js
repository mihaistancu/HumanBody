// One shared predictor for every tensile path. The motor command is the
// instantaneous solver output. The network predicts a short-horizon change.
// No pose labels, phase timers or future observations at inference time.
export const inputs=10,period=6
export const limit=(v,min=-1,max=1)=>Math.max(min,Math.min(max,v))
export function infer(net,x,h){
  const w=net.weights
  let k=0
  for(let i=0;i<net.width;i++){
    let sum=w[k++]
    for(let j=0;j<inputs;j++)sum+=w[k++]*x[j]
    h[i]=Math.tanh(sum)
  }
  let y=w[k++]
  for(let i=0;i<net.width;i++)y+=w[k++]*h[i]
  return y*x[3]
}

export function predictor(n){
  const previous=new Float64Array(n),forecast=previous.slice(),x=new Float64Array(inputs)
  let count=0,hidden=[]
  function reset(){
    previous.fill(0)
    forecast.fill(0)
    count=0
  }
  function update(muscles,command,d,goal,options){
    const {policy,record}=options
    if(count++%period)return
    const start=d.moment_rowadr,size=d.moment_rownnz,col=d.moment_colind,moment=d.actuator_moment
    const pos=d.qpos,velocity=d.qvel,speed=d.ten_velocity
    const support=limit(d.qfrc_constraint[1]/Math.max(1,options.weight)-1)
    for(let i=0;i<n;i++){
      const m=muscles[i]
      let projection=0
      for(let j=start[i];j<start[i]+size[i];j++){
        const axis=col[j]
        if(axis>=6)projection+=moment[j]*(goal[axis]-pos[axis+1])
      }
      x[0]=command[i]
      x[1]=m.value
      x[2]=limit(4*(command[i]-previous[i]))
      x[3]=limit(4*(command[i]-m.value))
      x[4]=limit(m.strain*2)
      x[5]=limit(speed[i]/Math.max(.025,m.rest))
      x[6]=limit(projection*20)
      x[7]=support
      x[8]=limit(velocity[1])
      x[9]=limit(velocity[3])
      previous[i]=command[i]
      record?.(i,x)
      if(policy)forecast[i]=limit(command[i]+infer(policy,x,hidden),0,1)
    }
  }
  return {update,reset,forecast}
}
