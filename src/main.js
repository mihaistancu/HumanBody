import './style.css'
import {createElement, CircleHelp,Settings2,Bookmark,PersonStanding,ChevronDown,Undo2,Redo2,RotateCcw,Layers,Maximize,Minimize,Orbit,Hand,Minus,Plus,Scan,Box,ScanLine,Eye,EyeOff,Activity,ArrowUpRight,Info,X,Check} from 'lucide'
import {posePicker} from './picker.js'
import {createRig,poses,jointNames,clamp,catalog} from './pose.js'
import {estimate} from './mechanics.js'
import {grounded} from './balance.js'
import {playback} from './motion.js'
import {collision,limitEdit} from './collision.js'
import {makeView,heat,views} from './view.js'
const icons={CircleHelp,Settings2,Bookmark,PersonStanding,ChevronDown,Undo2,Redo2,RotateCcw,Layers,Maximize,Minimize,Orbit,Hand,Minus,Plus,Scan,Box,ScanLine,Eye,EyeOff,Activity,ArrowUpRight,Info,X,Check}
const $=q=>document.querySelector(q)
const icon=name=>createElement(icons[name])
document.querySelectorAll('[data-i]').forEach(i=>i.replaceWith(icon(i.dataset.i)))
document.querySelectorAll('button[title]').forEach(b=>b.setAttribute('aria-label',b.title))
const button=(text,action)=>{
  const b=document.createElement('button')
  b.textContent=text
  b.onclick=action
  return b
}
let timer
function toast(message){
  $('#toast').textContent=message
  $('#toast').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('#toast').hidden=true,2400)
}
let rig,view,analysis,angle='Front',selected='shin_l',showHandles=true
let saved={}
try {saved=JSON.parse(localStorage.getItem('kinetica-poses')||'{}')}catch{}
const fresh=(name)=>({name,angles:structuredClone(poses[name]),kg:70,load:0})
let model=fresh('Warrior II')
const markers={},undo=[],redo=[]
const remember=()=>{
  undo.push(structuredClone(model))
  if(undo.length>80)undo.shift()
  redo.length=0
}
// History stores the requested poses. Intermediate angles are temporary,
// so a second selection can start from the body currently on screen.
let motion=null
function displayedAngles(){
  return motion?.angles??model.angles
}
function cancelMotion(){
  view.nextFrame(null)
  motion?.worker?.terminate()
  motion=null
  $('#view').removeAttribute('aria-busy')
}
function takeControl(){
  if(!motion)return
  model.angles=structuredClone(motion.angles)
  cancelMotion()
  refresh()
}
function switchPose(next){
  const from={...model,angles:displayedAngles()}
  cancelMotion()
  model=next
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){
    refresh()
    return
  }
  $('#view').setAttribute('aria-busy','true')
  const worker=new Worker(new URL('./planner.worker.js',import.meta.url),{type:'module'})
  const pending=motion={angles:from.angles,worker}
  refresh()
  worker.onmessage=({data})=>{
    if(motion!==pending)return
    worker.terminate()
    pending.worker=null
    if(!data?.length){
      model=from
      cancelMotion()
      refresh()
      toast('No continuous path found. Kept the starting position.')
      return
    }
    const frames=data
    const path=playback(rig,frames)
    const position=view.routeOrigin()
    let previous,elapsed=0
    function tick(now){
      // Dropped frames slow the movement instead of skipping a weight shift.
      elapsed+=Math.min(50,now-(previous??now))
      previous=now
      const t=Math.min(1,elapsed/path.duration)
      const frame=path.sample(t)
      if(t===1)cancelMotion()
      else motion.angles=frame.angles
      refresh(false,true,position(frame))
      if(motion)view.nextFrame(tick)
    }
    view.nextFrame(tick)
  }
  worker.onerror=()=>{
    if(motion!==pending)return
    model=from
    cancelMotion()
    refresh()
    toast('Could not plan this movement. Kept the last position.')
  }
  worker.postMessage({meta:rig.meta,from,to:next})
}
function travel(from,to){
  if(!from.length)return
  to.push(model)
  const next=from.pop()
  if(motion||model.name!==next.name)switchPose(next)
  else{
    model=next
    refresh()
  }
}
function select(id){
  selected=id
  $('#joint').value=id
  buildSliders()
  view.draw()
}
function locationFor(d){return d==='supination'?selected.replace('hand','radius'):selected}
function read(d){return displayedAngles()[locationFor(d)]?.[d]||0}
let newEdit=true
function change(d,v){
  takeControl()
  const [min,max]=rig.ranges(selected)[d]
  const joint=locationFor(d)
  const {value,hit}=limitEdit(rig,model.angles,joint,d,clamp(Math.round(v),min,max))
  if(hit)toast('Contact · '+hit.join(' and '))
  if(value===read(d)){
    updateSliders()
    return
  }
  if(newEdit)remember()
  newEdit=false
  model.angles[joint]??={}
  model.angles[joint][d]=value
  refresh()
}
const labels={abduction:'Abduction',flexion:'Flexion',rotation:'Rotation',horizontal:'Horizontal swing',dorsiflexion:'Dorsiflexion',inversion:'Inversion',deviation:'Deviation',side_bend:'Side bend',supination:'Forearm rotation'}
function buildSliders(){
  const sliders=$('#sliders')
  sliders.replaceChildren()
  for(const [d,[min,max]] of Object.entries(rig.ranges(selected))){
    const line=document.createElement('div')
    line.innerHTML='<label class="field" for="'+d+'">'+labels[d]+'<output></output></label><input id="'+d+'" type="range" min="'+min+'" max="'+max+'"><div class="bounds"><span>'+min+'°</span><span>'+max+'°</span></div>'
    const input=line.querySelector('input')
    input.onpointerdown=()=>{takeControl();newEdit=true}
    input.onkeydown=e=>{if(!e.repeat&&['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(e.key))newEdit=true}
    input.oninput=()=>change(d,+input.value)
    sliders.append(line)
  }
  updateSliders()
}
function updateSliders(){
  for(const input of document.querySelectorAll('#sliders input')){
    const value=read(input.id)
    input.value=value
    input.style.setProperty('--progress',100*(value-input.min)/(input.max-input.min)+'%')
    input.parentElement.querySelector('output').value=Math.round(value)+'°'
  }
}
function primaryAxis(id){
  if(id.startsWith('upper_arm'))return 'abduction'
  if(id==='neck')return 'rotation'
  if(id==='spine')return 'side_bend'
  return Object.keys(rig.ranges(id))[0]
}
function setupMarkers(){
  for(const [id,name] of Object.entries(jointNames)){
    $('#joint').add(new Option(name,id))
    const b=button('',()=>select(id))
    b.title=name+' · Drag up or right to increase '+labels[primaryAxis(id)].toLowerCase()
    b.setAttribute('aria-label',name)
    b.className='handle'
    markers[id]=b
    let start
    b.onpointerdown=e=>{
      takeControl()
      select(id)
      b.setPointerCapture(e.pointerId)
      const d=primaryAxis(id)
      start={x:e.clientX,y:e.clientY,value:read(d),d,changed:false}
    }
    b.onpointermove=e=>{
      if(!start)return
      const x=e.clientX-start.x,y=start.y-e.clientY
      if(!start.changed&&Math.hypot(x,y)<3)return
      if(!start.changed)newEdit=true
      start.changed=true
      change(start.d,start.value+(Math.abs(x)>Math.abs(y)?x:y)*.65)
    }
    b.onlostpointercapture=()=>start=null
    $('#markers').append(b)
  }
  $('#joint').onchange=e=>select(e.target.value)
}
function positionMarkers(project,zoom,name){
  $('#zoom').textContent=zoom+'%'
  angle=name
  $('#angle span').textContent=name
  const w=$('#view').clientWidth
  for(const [id,b] of Object.entries(markers)){
    const [x,y,visible]=project(id)
    b.hidden=!visible
    b.style.transform='translate('+x+'px,'+y+'px)'
    b.classList.toggle('selected',selected===id)
    b.classList.toggle('flip',x>w-(w>515?155:95))
    if(selected===id){
      if(!b.firstChild)b.innerHTML='<span>'+jointNames[id]+'<b></b></span>'
      b.querySelector('b').textContent=Math.round(read(primaryAxis(id)))+'°'
    }else if(b.firstChild)b.replaceChildren()
  }
}
function renderRows(el,rows){
  // Reuse the ranked buttons so movement does not recreate the list or
  // displace keyboard focus on every frame.
  if(!el.children.length)el.replaceChildren()
  while(el.children.length>rows.length)el.lastElementChild.remove()
  rows.forEach((row,i)=>{
    let b=el.children[i]
    if(!b){
      b=button('',()=>muscleDetail(b.row))
      b.className='muscle'
      b.innerHTML='<div class="row-name"><span></span><small></small><strong></strong></div><div class="track"><div></div></div>'
      b.onmouseenter=()=>{if(!motion&&!dialog.open)view.paint(b.row.ids)}
      b.onmouseleave=()=>view.paint()
      el.append(b)
    }
    const percent=Math.round(row.value*100)
    if(b.row?.name!==row.name||b.row?.side!==row.side){
      b.querySelector('span').textContent=row.name
      const side=b.querySelector('small')
      side.hidden=!row.side
      side.textContent=row.side.toUpperCase()
    }
    b.row=row
    b.querySelector('strong').textContent=percent+'%'
    const bar=b.querySelector('.track>div')
    bar.style.width=percent+'%'
    bar.style.background='rgb('+heat(row.value)+')'
  })
}
function refresh(fit=false,moving=false,position){
  const frame=grounded(rig,displayedAngles(),model.kg,model.load)
  const state=frame.state
  if(motion)motion.angles=frame.angles
  analysis=estimate(rig,state,model.kg,model.load)
  view.apply(state,analysis,moving||!fit,position)
  if(fit)view.fit('Front')
  updateSliders()
  renderRows($('#rows'),analysis.rows.slice(0,5))
  if(dialog.open&&$('#matches'))$('#dialogBody input').oninput()
  $('#poseName').textContent=model.name
  $('#undo').disabled=!undo.length
  $('#redo').disabled=!redo.length
  const warning=analysis.unbalanced?'Balance outside estimated support':analysis.residual>.05?'Demand exceeds modeled strength':analysis.floating?'Single-foot support assumed':''
  $('#note').classList.toggle('warn',!!warning)
  const message=motion?.worker?'Planning weight transfer…':motion?'Balancing · '+analysis.sites.filter((s,i)=>analysis.reactions[i].y>analysis.weight*.01).map(s=>s.name.replace('_l',' L').replace('_r',' R')).join(' + '):'Estimates based on static loads'
  $('#note span').textContent=motion?.worker?message:warning||message
}
const dialog=$('dialog')
function modal(title,html){
  closeMenus()
  $('dialog h2').textContent=title
  $('#dialogBody').innerHTML=html
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
  return $('#dialogBody')
}
function muscleDetail(row){
  view.paint()
  const body=modal(row.name+(row.side?' · '+(row.side==='l'?'Left':'Right'):''),
    '<p><b>'+Math.round(row.value*100)+'% estimated activation</b> under the current static load. This is the fraction of assumed group capacity used by the solver.</p><h3>Included structures</h3>')
  const list=document.createElement('ul')
  for(const id of row.ids){
    const st=rig.meta.structures.find(s=>s.id===id)
    if(!st)continue
    const li=document.createElement('li')
    li.textContent=st.names.en
    list.append(li)
  }
  body.append(list,button('View all muscles',showAll))
}
function showAll(){
  const body=modal('Muscle activation','<p>Estimated demand by muscle group and body side. Groups below 0.5% round to zero. Only modeled actions are listed.</p><input type="search" placeholder="Search muscle groups" aria-label="Search muscle groups"><div id="matches"></div>')
  const input=body.querySelector('input')
  input.oninput=()=>{
    const rows=analysis.rows.filter(row=>row.name.toLowerCase().includes(input.value.toLowerCase()))
    renderRows($('#matches'),rows)
    if(!rows.length)$('#matches').textContent='No matching groups'
  }
  input.oninput()
}
function help(){
  const {unbalanced,residual,sites,reactions,weight}=analysis
  const support=sites.map(({name},i)=>{
    const pct=Math.round(reactions[i].y*100/weight)
    const label=name.replace(/_l$/,' (L)').replace(/_r$/,' (R)')
    return pct?label+' '+pct+'%':''
  }).filter(Boolean).join(', ')
  modal('How it works',`
    <p>Select a joint on the figure and drag up or right to increase its main angle. Use the sliders for finer adjustments. Drag the background to orbit, scroll to zoom, or choose the hand to pan. Click anatomy to identify it.</p>
    <p>Open Layers to fade inactive tissue. Set the minimum activation that stays opaque and adjust the opacity of surrounding muscles and connective tissue. Hover over a ranked group to focus on it.</p>
    <p>The pose library covers the <a href="https://www.yogajournal.com/pose-finder/pose-finder?scope=anon" target="_blank" rel="noopener">Yoga Journal A–Z guide</a> plus variations. Poses are approximate static illustrations. Joint edits stop when body parts touch. Move away from contact or adjust another joint to continue. The checks use rounded shapes fitted to the body, so small gaps or overlaps can remain around joints and individual fingers or toes.</p>
    <p>Your camera stays fixed when you switch poses. Use Fit model to view to recenter the figure. The model shifts weight over planted hands and feet, lifting each limb to reposition it. A foot can roll about its heel or forefoot. The planner uses intermediate positions to release a bind or change support. If a continuous route is unavailable, the figure stays at the start.</p>
    <p>Each frame estimates muscle demand as a static hold. Floor contacts are approximate and the assumed coefficient of friction is 0.65. The calculation omits momentum and acceleration.</p>
    <h3>From pose to load</h3>
    <p>For a static hold, Kinetica computes gravity on 16 body segments and any hand weights. It estimates support forces from the center of mass and body parts near the floor, then calculates joint moments from force and lever arm.</p>
    <p>For each modeled axis we minimize the sum of squared activations needed to balance that moment, using illustrative group strengths. For a group acting on multiple axes we display the highest estimated demand. The percentages are estimates of capacity, not measured EMG. Gray includes unmodeled tissue.</p>
    <h3>Current load check</h3>
    <p>${model.kg} kg body mass · ${model.load} kg per hand<br>Estimated support · ${support}<br>Unmet moment on the most strained axis · ${residual.toFixed(1)} N·m</p>
    <p>${unbalanced?'The center of mass falls outside the estimated support area. This pose may require extra support. Interpret results with caution.':'The projected center of mass is within the approximate support area.'} Floor poses use approximate contact points and vertical reactions. Walls, hand-to-foot pulls and other contacts between body parts are omitted. Ground friction, contact points and forces are estimates. The model omits inertia, passive tissue forces, co-contraction and some rotation axes. It cannot verify balance or injury risk.</p>
    <h3>Cross-checks</h3>
    <p>Our simplified solver uses the principle behind <a href="https://opensimconfluence.atlassian.net/wiki/spaces/OpenSim/pages/53089619/How+Static+Optimization+Works" target="_blank" rel="noopener">OpenSim static optimization</a>. A <a href="https://pubmed.ncbi.nlm.nih.gov/34444151/" target="_blank" rel="noopener">standing yoga study</a> found strong front-thigh involvement in Warrior II, consistent with the leading quadriceps in the default pose. The study also found a rear-knee flexion moment, whereas the simulation predicts extension. Different stances and estimated ground forces can change this result. The study measured individual muscles, so its EMG percentages cannot validate our group estimates.</p>
    <p>Shoulder actions were checked against a <a href="https://pubmed.ncbi.nlm.nih.gov/30411350/" target="_blank" rel="noopener">review of muscle moment arms</a>. All outputs are exploratory. The model has no individual calibration.</p>
    <details><summary>Model credits and license</summary>${rig.meta.attribution}<br>Posed and recolored in Kinetica. <a href="https://github.com/robin38n/human-muscle-rig" target="_blank" rel="noopener">Source model</a> · <a href="./rig/human-muscle-rig.NOTICE.md" target="_blank">Full notice</a></details>`)
}
function settings(){
  modal('Model settings',`<form><p>Change the gravitational load used for the current pose. The hand load applies equally on both sides.</p>
    <label class="field">Body mass (kg)<input name="mass" type="number" step="0.5" min="25" max="220" required value="${model.kg}"></label>
    <label class="field">Load per hand (kg)<input name="load" type="number" step="0.5" min="0" max="50" required value="${model.load}"></label>
    <button class="primary">Apply settings</button></form>`)
  $('dialog form').onsubmit=e=>{
    e.preventDefault()
    takeControl()
    remember()
    model.kg=+e.target.mass.value
    model.load=+e.target.load.value
    dialog.close()
    refresh()
  }
}
function save(){
  takeControl()
  modal('Save pose','<form><label>Pose name<input required maxlength="40" autocomplete="off"></label><p>Joint angles and loads will be saved in this browser.</p><button class="primary">Save pose</button></form>')
  const input=$('dialog input')
  input.value=model.name+' copy'
  input.select()
  input.oninput=()=>input.setCustomValidity('')
  $('dialog form').onsubmit=e=>{
    e.preventDefault()
    const name=input.value.trim()
    if(!name||name in poses||name in saved){
      input.setCustomValidity('Choose a new, unique pose name.')
      input.reportValidity()
      return
    }
    const next={...saved,[name]:structuredClone({...model,name})}
    try{localStorage.setItem('kinetica-poses',JSON.stringify(next))}
    catch{input.setCustomValidity('Local storage is unavailable.');input.reportValidity();return}
    saved=next
    model.name=name
    dialog.close()
    refresh()
    toast('Pose saved to this browser')
  }
}
function closeMenus(){
  document.querySelectorAll('.dropdown').forEach(el=>el.hidden=true)
  document.querySelectorAll('[aria-expanded]').forEach(el=>el.setAttribute('aria-expanded','false'))
}
function menu(trigger,menuId,build){
  const panel=$(menuId),btn=$(trigger)
  btn.onclick=()=>{
    const wasHidden=panel.hidden
    closeMenus()
    if(!wasHidden)return
    btn.setAttribute('aria-expanded','true')
    panel.hidden=false
    panel.replaceChildren()
    const item=(text,active,action,stay=false)=>{
      const b=button(text,()=>{
        if(!stay)closeMenus()
        action()
        if(stay){panel.replaceChildren();build(item,panel)}
      })
      if(active){b.append(icon('Check'));b.className='chosen'}
      panel.append(b)
    }
    build(item,panel)
  }
}
function loadPose(name,reset=false){
  const next=reset?{...model,angles:structuredClone(poses[name]||saved[name].angles)}
    :saved[name]?structuredClone(saved[name]):{...model,name,view:catalog[name].view,angles:structuredClone(poses[name])}
  const hit=collision(rig.solve(next.angles))
  if(hit){
    toast('Pose blocked · '+hit.join(' and ')+' overlap')
    return
  }
  remember()
  switchPose(next)
}
function setup(){
  setupMarkers()
  select(selected)
  menu('#pose','#poses',(_,el)=>posePicker(el,rig,saved,model.name,name=>{
    closeMenus()
    loadPose(name)
  }))
  menu('#angle','#angleMenu',item=>Object.keys(views).forEach(name=>item(name,name===angle,()=>view.fit(name))))
  menu('#layers','#layerMenu',(item,panel)=>{
    for(const [id,label] of Object.entries({muscles:'Muscles',bones:'Skeleton',connective:'Tendons & fascia',heat:'Activation colors',grid:'Floor grid'}))
      item(label,view.layers[id],()=>{
        const layers=view.layers
        if(['muscles','bones','connective'].includes(id)&&layers[id]&&[layers.muscles,layers.bones,layers.connective].filter(Boolean).length===1)return toast('Keep one anatomy layer visible')
        layers[id]=!layers[id]
        view.paint()
      },true)
    const section=document.createElement('section')
    panel.append(section)
    const toggle=button('Fade inactive tissue',()=>{
      view.layers.fade=!view.layers.fade
      update()
    })
    section.append(toggle)
    for(const [key,label,min,max] of [['opacity','Inactive opacity',10,90],['threshold','Active at',1,80]]){
      const row=document.createElement('label')
      row.innerHTML='<span class="field">'+label+'<output></output></span><input type="range" min="'+min+'" max="'+max+'" aria-label="'+label+'">'
      const input=row.querySelector('input')
      input.value=view.layers[key]
      input.oninput=()=>{
        view.layers[key]=Number(input.value)
        input.style.setProperty('--progress',100*(input.value-min)/(max-min)+'%')
        row.querySelector('output').value=input.value+'%'
        view.paint()
      }
      input.oninput()
      section.append(row)
    }
    function update(){
      toggle.classList.toggle('chosen',view.layers.fade)
      toggle.setAttribute('aria-pressed',String(view.layers.fade))
      toggle.replaceChildren('Fade inactive tissue')
      if(view.layers.fade)toggle.append(icon('Check'))
      section.querySelectorAll('label').forEach(l=>l.hidden=!view.layers.fade)
      view.paint()
    }
    update()
  })
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.relative'))closeMenus()})
  $('#undo').onclick=()=>travel(undo,redo)
  $('#redo').onclick=()=>travel(redo,undo)
  $('#reset').onclick=()=>loadPose(model.name,true)
  $('#handles').onclick=()=>{
    showHandles=!showHandles
    $('#markers').hidden=!showHandles
    $('#handles').classList.toggle('off',!showHandles)
    $('#handles').replaceChildren(icon(showHandles?'Eye':'EyeOff'))
    $('#handles').title=showHandles?'Hide joint markers':'Show joint markers'
    $('#handles').setAttribute('aria-label',$('#handles').title)
  }
  $('#expand').onclick=()=>{
    const expanded=document.body.classList.toggle('expanded')
    $('#expand').replaceChildren(icon(expanded?'Minimize':'Maximize'))
    $('#expand').title=expanded?'Exit expanded view':'Expand workspace'
    $('#expand').setAttribute('aria-label',$('#expand').title)
  }
  $('#fit').onclick=()=>view.fit()
  $('#more').onclick=()=>view.zoom(.85)
  $('#less').onclick=()=>view.zoom(1/.85)
  $('#zoom').onclick=()=>view.zoom()
  for(const mode of ['orbit','pan'])$('#'+mode).onclick=()=>{
    view.pan(mode==='pan')
    for(const id of ['orbit','pan'])$('#'+id).classList.toggle('active',id===mode)
  }
  $('#close').onclick=()=>dialog.close()
  dialog.onclick=e=>{
    const box=dialog.getBoundingClientRect()
    if(e.target===dialog&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))dialog.close()
  }
  $('#save').onclick=save
  $('#help').onclick=$('#note').onclick=help
  $('#all').onclick=showAll
  $('#settings').onclick=settings
  document.onkeydown=e=>{
    if(dialog.open)return
    if(e.key==='Escape'){
      closeMenus()
      if(document.body.classList.contains('expanded'))$('#expand').click()
    }
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){
      e.preventDefault()
      $(e.shiftKey?'#redo':'#undo').click()
    }
  }
  let down
  $('#view').onpointerdown=e=>{down=[e.clientX,e.clientY]}
  $('#view').onpointerup=e=>{
    if(!down||Math.hypot(e.clientX-down[0],e.clientY-down[1])>4)return
    const st=view.pick(e.clientX,e.clientY)
    if(!st)return
    const row=analysis.rows.find(r=>r.ids.includes(st.id))
    const side=st.side==='left'?'Left ':st.side==='right'?'Right ':''
    toast(side+st.names.en+(row?' · '+Math.round(100*row.value)+'%':''))
  }
  refresh(true)
  $('#loading').remove()
}
async function start(){
  const meta=await fetch('./rig/human-muscle-rig.json').then(r=>r.json())
  rig=createRig(meta)
  view=await makeView(rig,positionMarkers)
  setup()
}
start().catch(e=>{
  console.error(e)
  $('#loading').textContent='Anatomy could not load. Check WebGL and reload.'
})
