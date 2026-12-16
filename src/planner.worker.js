import {createRig} from './pose.js'
import {plan} from './motion.js'

self.onmessage=({data:{meta,from,to}})=>{
  self.postMessage(plan(createRig(meta),from,to))
}
