import {trainingBody} from './rollout.js'
import {stance} from '../src/stance.js'
import net from '../src/stance.json' with {type:'json'}
export const base=net.recovery
export function laboratory(){
  const s=trainingBody(),env=s.directEnvironment()
  const {data,head,feet,contacts,muscles}=env
  let decide
  const p=stance(s,net,env,h=>decide?.(h))
  const frame=()=>{for(let i=0;i<6;i++)p.step()}
  for(let i=0;i<150;i++)frame()
  const restore=env.checkpoint()
  function trial([x,z,duration=.2],action,seconds=4,warmup=0,selector=null){
    decide=null
    p.reset(warmup?undefined:restore)
    let tick=0,sensor=null,at=-1
    decide=h=>{
      const choice=selector?selector(h):(action&&tick===action.delay?action:null)
      if(choice){sensor=Array.from(h);at=tick}
      return choice
    }
    const ankle=i=>data.xpos.slice(3*feet[i],3*feet[i]+3)
    const n=seconds*50
    let motion=0,imbalance=0,cost=0,origin,peak=0,unloaded=0,flight=0,landing=null,tailSpeed=0,stable=0,effort=0,lean=0,low=2,held=0,slip=0,last,loaded=[false,false],dist=0
    for(tick=-(warmup||15);tick<n;tick++){
      if(tick===0){
        origin=[ankle(0),ankle(1)]
        last=origin
        p.push(x,z,duration)
      }
      frame()
      if(tick<0)continue
      const c=s.center,h=data.xpos[head*3+1]
      low=Math.min(low,h)
      lean=Math.max(lean,Math.hypot(data.xpos[head*3]-c.x,data.xpos[head*3+2]-c.z))
      if(!Number.isFinite(h+p.speed)||s.hipHeight<.79||h<1.32||!s.supported||Math.hypot(c.x,c.z)>.65)break
      const loads=[0,0]
      for(const site of contacts())if(/^(foot|toes)_/.test(site.name))loads[site.name.endsWith('l')?1:0]+=site.normal
      if(loads[0]+loads[1]<40)break
      const k=p.choice?.foot==='l'?1:0
      const now=[ankle(0),ankle(1)]
      const dx=now[k][0]-origin[k][0],dz=now[k][2]-origin[k][2]
      dist=Math.hypot(dx,dz)
      if(p.choice&&!loads[k]&&loads[1-k]>300){
        flight=Math.max(++unloaded,flight)
        peak=Math.max(peak,now[k][1]-origin[k][1])
      }else unloaded=0
      if(flight>=3&&loads[k]>160&&!landing)landing={dx,dz,time:(tick+1)/50}
      for(let j=0;j<2;j++){
        if(loaded[j]&&loads[j]>100)slip+=Math.hypot(now[j][0]-last[j][0],now[j][2]-last[j][2])
        loaded[j]=loads[j]>100
      }
      last=now
      if(tick>=24){
        const along=x?Math.sign(x)*dx:dz
        const across=x?dz:dx
        const drift=Math.hypot(now[1-k][0]-origin[1-k][0],now[1-k][2]-origin[1-k][2])
        cost+=Math.min(3,p.speed*5+Math.abs(along-(x?.14:.24))*3+Math.abs(across)*4+drift*4+
          (Math.min(...loads)<65?.25:0)+Math.max(0,1.56-h)*5)
      }
      if(tick>=45){
        motion+=Math.min(.5,p.speed)/50
        imbalance+=Math.abs(loads[0]-loads[1])/Math.max(1,loads[0]+loads[1])/50
      }
      held=(tick+1)/50
      if(tick>=n-50){
        tailSpeed=Math.max(tailSpeed,p.speed)
        if(Math.min(...loads)>65)stable++
      }
      for(const m of muscles)effort+=m.value**2/n
    }
    const pass=held===seconds&&stable>=47&&low>1.47&&lean<.14&&tailSpeed<.025&&
      (p.choice?!!landing&&peak>.006&&dist>.06&&Math.hypot(landing.dx,landing.dz)>.06:dist<.035)
    return {motion,imbalance,cost,pass,at,sensor,foot:p.choice?.foot,held,peak,flight,landing,dist,stable,tailSpeed,effort,lean,low,slip}
  }
  return {trial,dispose:()=>s.dispose()}
}
