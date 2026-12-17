import {generator} from './fit.js'

// Initialize separate leg drives. An extra bank of timed features lets the
// hip accelerate the unloaded foot independently of the initial lift.
function seed(side){
  const first=side?[149,-69,0,36,0,5,0,0,14,368,0,-60,0,5,0,0]:
    [170,-60,5,100,-6,145,0,0,-50,210,0,-65,0,115,0,0]
  const land=side?[20,165,0,25,0,0,30,0,0,75,0,-10,0,0,10,0]:
    [180,55,0,10,0,85,0,0,-80,40,0,-15,0,100,0,0]
  const hold=side?[0,65,0,-5,0,0,24,0,0,65,0,-5,0,0,24,0]:
    [105,0,0,-5,0,65,0,0,-90,0,0,-5,0,80,0,0]
  const burst=side?[99,431,0,0,0,0,0,0,0,-66,0,0,0,0,0,0]:
    [35,80,0,-50,0,40,0,0,0,0,0,0,0,70,0,0]
  return [...first,...land,...hold,460,side?-.09:0,125,500,side?.038:.17,165,...hold,1900,side?-.09:0,380,...burst]
}
const scales=[140,140,20,145,15,95,20,0,120,130,15,85,12,65,15,0,
  130,140,18,100,10,90,25,0,90,110,15,70,12,65,25,0,
  100,95,15,65,15,85,28,0,90,95,15,55,15,85,28,0,
  500,.09,160,450,.12,150,90,100,12,60,10,65,30,0,90,100,12,60,10,65,30,0,
  1600,.08,400,120,160,15,110,10,75,25,0,80,90,10,60,10,60,25,0]
export function propose(c){
  const n=c.attempts,side=!!c.push[0],rng=generator(7919*n+(side?367:1293))
  const fresh=!c.pool.length||n%450<48||n%23===0
  const parent=fresh?{weights:seed(side),delay:2+n%6}:c.pool[Math.floor(rng()**3*c.pool.length)].action
  const delay=Math.max(2,Math.min(12,parent.delay+(fresh||rng()<.93?0:rng()<.5?-1:1)))
  const magnitude=fresh?(n<6?0:n%2?.28:.65):[.045,.14,.4,.08,.025,.24,.055,.01][n%8]
  const block=Math.floor(rng()*4)
  const weights=parent.weights.map((v,j)=>{
    if(!fresh&&n%3===0&&(j<16||j>=73?0:j<32?1:j<48?2:3)!==block)return v
    return v+scales[j]*magnitude*(rng()+rng()-1)
  })
  return {foot:c.push[0]>0?'l':'r',delay,weights}
}
export function quality(a,[x]){
  const along=a.landing?(x?Math.sign(x)*a.landing.dx:a.landing.dz):0
  const across=a.landing?Math.abs(x?a.landing.dz:a.landing.dx):0
  const good=along>.07&&across<along&&a.peak>.006&&a.flight>=3
  const target=x?.20:.27
  const score= (good?24:0)+(a.landing?15:0)+target*130-Math.abs(target-along)*130-65*across+Math.min(.025,a.peak)*300+
    Math.min(7,a.flight)+a.held*65-.22*a.cost-145*a.slip-90*a.lean+ .25*a.stable-
    Math.min(6,30*a.tailSpeed)-.16*a.effort+(a.pass&&good?90:0)
  return {score,good}
}
