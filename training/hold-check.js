import {poses} from '../src/pose.js'
export const symmetric=name=>Object.entries(poses[name]).every(([k,v])=>/_[lr]$/.test(k)?
 JSON.stringify(v)===JSON.stringify(poses[name][k.replace(/_([lr])$/,(_,s)=>s==='l'?'_r':'_l')]):!v.rotation&&!v.side_bend)
export function eligible(name,r,duration=90){
 if(r.reason!=='Held '+duration+' s'||r.time!==duration||r.slip>.045||!r.symmetry||Math.abs(r.symmetry.load-686.7)>10)return false
 if(symmetric(name)&&(r.symmetry.mean>24||r.symmetry.angle>6||r.symmetry.side>.04))return false
 const l=r.loads
 const both=id=>l[id+'_r']>5&&l[id+'_l']>5
 if(['Cobra','Upward-Facing Dog','Plank','Downward-Facing Dog','Four-Limbed Staff','Reverse Tabletop','Tabletop','Cat','Cow'].includes(name)&&!both('palm'))return false
 if(['Upward-Facing Dog','Plank','Downward-Facing Dog','Four-Limbed Staff','Reverse Tabletop','Warrior II','Mountain','Chair','Goddess','Star','T-pose'].includes(name)&&!both('foot'))return false
 if(['Tabletop','Cat','Cow'].includes(name)&&!both('shin'))return false
 if(name==='Eight-Angle'&&(!both('palm')||Object.keys(l).some(k=>/^(pelvis|shin|thigh|foot)/.test(k))))return false
 if(name==='Revolved Head to Knee'&&!(l.pelvis>30&&l.foot_r>5&&l.shin_l>5))return false
 if(['One-Legged Mountain','Eagle'].includes(name)&&!(l.foot_l>600&&!l.foot_r))return false
 if(name==='Child’s Pose'&&!(both('palm')&&both('shin')&&both('foot')))return false
 if(name==='Cobra'&&!(l.pelvis>30))return false
 if(name==='Sphinx'&&!['l','r'].every(s=>(l['forearm_'+s]||0)+(l['radius_'+s]||0)>5))return false
 return true
}
