import {t,status as resultLabel} from './i18n.js'
import results from './ratings.js'
import {poses,catalog,vec} from './pose.js'
import {views} from './view.js'

const held=label=>label==='Held 90 s'
const cache=new Map()
export function miniature(rig,name,angles,view){
  if(cache.has(name))return cache.get(name).cloneNode(true)
  const {p,point}=rig.solve(angles)
  const forward=vec(views[view]||views.Front).normalize()
  const right=vec([0,1,0]).cross(forward).normalize()
  const up=forward.clone().cross(right)
  const points={}
  for(const s of ['l','r'])p['fingers_'+s]=p['middle_03_'+s]
  p.face=point('head',[0,.065,.016])
  for(const [id,v] of Object.entries(p))if(id!=='root')points[id]=[v.dot(right),-v.dot(up)]
  const vals=Object.values(points),x=vals.map(v=>v[0]),y=vals.map(v=>v[1])
  const width=Math.max(...x)-Math.min(...x),height=Math.max(...y)-Math.min(...y)
  const scale=37/Math.max(width,height,1.05)
  const pt=id=>[(points[id][0]-Math.min(...x)-width/2)*scale+24,(points[id][1]-Math.min(...y)-height/2)*scale+24]
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 48 48')
  svg.setAttribute('aria-hidden','true')
  function line(ids,size,opacity=1){
    const path=document.createElementNS(svg.namespaceURI,'polyline')
    path.setAttribute('points',ids.map(pt).join(' '))
    path.setAttribute('fill','none')
    path.setAttribute('stroke','currentColor')
    path.setAttribute('stroke-width',size)
    path.setAttribute('stroke-linecap','round')
    path.setAttribute('stroke-linejoin','round')
    path.setAttribute('opacity',opacity)
    svg.append(path)
  }
  for(const s of ['r','l']){
    const alpha=s==='l'?1:.58
    line(['pelvis','thigh_'+s,'shin_'+s,'foot_'+s,'toes_'+s],2.65,alpha)
    line(['spine_05','upper_arm_'+s,'forearm_'+s,'hand_'+s,'fingers_'+s],2.2,alpha)
  }
  line(['pelvis','spine_02','spine_04','spine_05'],4)
  line(['spine_05','head'],2)
  line(['head','face'],4.6)
  if(poses[name])cache.set(name,svg)
  return svg.cloneNode(true)
}
const normalize=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  .replace(/ś|ṣ/g,'sh').replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ')
  .replace(/\b(pose|show|me|a|the|please)\b/g,'').replace(/\s+/g,' ').trim()

export function posePicker(el,rig,saved,current,showAll,onChoose){
  const search=document.createElement('input')
  search.type='search'
  search.placeholder=t('Find a pose or Sanskrit name')
  search.setAttribute('aria-label',t('Find a pose'))
  const groups=document.createElement('select')
  groups.setAttribute('aria-label',t('Pose category'))
  const list=document.createElement('div')
  list.className='pose-results'
  el.append(search,groups,list)
  const library=Object.keys(poses)
  const names=showAll?[...Object.keys(saved),...library]:library.filter(name=>held(results[name]))
  const entries=names.map(name=>{
    const {group,sanskrit,aliases,view}=catalog[name]||{group:'Saved poses',sanskrit:'',view:saved[name].view,aliases:''}
    const display=catalog[name]?t(name):name
    return {name,display,group,sanskrit,view,terms:normalize([display,name,sanskrit,aliases].join(' '))}
  })
  groups.add(new Option(t('All categories')+' ('+entries.length+')',''))
  if(showAll){
    const passed=library.filter(name=>held(results[name])).length
    groups.add(new Option(t('✓ Held 90 seconds')+' ('+passed+')','held'))
    groups.add(new Option(t('△ No 90-second hold')+' ('+(library.length-passed)+')','failed'))
  }
  for(const group of new Set(entries.map(e=>e.group))){
    groups.add(new Option(t(group)+' ('+entries.filter(e=>e.group===group).length+')',group))
  }
  function render(){
    list.replaceChildren()
    const query=normalize(search.value)
    const matches=entries.filter(e=>(!groups.value||groups.value===e.group||
      groups.value==='held'&&held(results[e.name])||
      groups.value==='failed'&&poses[e.name]&&!held(results[e.name]))&&query.split(' ').every(word=>e.terms.includes(word)))
    if(query){
      const rank=e=>normalize(e.display)===query||normalize(e.name)===query||normalize(e.sanskrit)===query?0:e.terms.startsWith(query)?1:2
      matches.sort((a,b)=>rank(a)-rank(b))
    }
    let previous
    for(const {name,display,group,sanskrit,view} of matches){
      if(!query&&!groups.value&&previous!==group){
        const label=document.createElement('b')
        label.textContent=t(group)
        list.append(label)
        previous=group
      }
      const b=document.createElement('button')
      b.setAttribute('aria-label',display)
      const title=document.createElement('span')
      title.textContent=display
      const secondary=document.createElement('small')
      secondary.textContent=sanskrit||t(group)
      const text=document.createElement('div')
      text.append(title,secondary)
      b.append(miniature(rig,name,poses[name]||saved[name].angles,view),text)
      if(showAll){
        const status=document.createElement('span')
        const result=Object.hasOwn(results,name)?results[name]:null
        const ok=held(result)
        status.className='poseStatus '+(ok?'held':result?'drifting':'')
        status.textContent=ok?'✓ '+resultLabel(result):result?t('△ Drift / loss'):t('Unrated')
        b.title=result?resultLabel(result):t('Saved pose')
        b.setAttribute('aria-description',b.title)
        b.append(status)
      }
      if(name===current)b.className='chosen'
      b.onclick=()=>onChoose(name)
      list.append(b)
    }
    if(!matches.length)list.textContent=t('No poses found in this category')
    list.scrollTop=0
  }
  groups.onchange=search.oninput=render
  search.onkeydown=e=>{
    if(e.key==='Enter')list.querySelector('button')?.click()
    if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('button')?.focus()}
  }
  list.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return
    e.preventDefault()
    const buttons=Array.from(list.querySelectorAll('button'))
    const next=buttons.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
    if(next<0)search.focus()
    else buttons[next]?.focus()
  }
  render()
  if(matchMedia('(pointer:fine)').matches)search.focus()
}
