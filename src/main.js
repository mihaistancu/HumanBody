import {t,language,setLanguage,anatomy,bindText,searchable,contactPart,numeric,percent as formatPercent} from './i18n.js'
import {poseHold,poseSettings,bodyPoses} from './pose-hold.js'
import starts from './pose-starts.json' with {type:'json'}
import poseResults from './ratings.js'
import verified from './verified-holds.json' with {type:'json'}
import {balanceDisplay} from './balance-display.js'
import './style.css'
import {createElement, CircleHelp,Settings2,Bookmark,ChevronDown,Undo2,Redo2,Layers,Maximize,Minimize,Orbit,Hand,Minus,Plus,Scan,Box,ScanLine,Eye,EyeOff,Activity,ArrowUpRight,Info,X,Check} from 'lucide'
import {miniature,posePicker} from './picker.js'
import {activationOrder,activationPercent,activationLabel} from './activation-order.js'
import {createRig,poses,jointNames,clamp,catalog} from './pose.js'
import {collision,limitEdit} from './collision.js'
import {makeView,heat,views} from './view.js'
const icons={CircleHelp,Settings2,Bookmark,ChevronDown,Undo2,Redo2,Layers,Maximize,Minimize,Orbit,Hand,Minus,Plus,Scan,Box,ScanLine,Eye,EyeOff,Activity,ArrowUpRight,Info,X,Check}
const $=q=>document.querySelector(q)
const icon=name=>createElement(icons[name])
document.querySelectorAll('[data-i]').forEach(i=>i.replaceWith(icon(i.dataset.i)))
document.querySelectorAll('button[title]').forEach(b=>b.setAttribute('aria-label',b.title))
const localizePage=bindText(document.body)
const languageButton=$('#language')
const languageNames={en:'English',fr:'Français',ro:'Română'}
function applyLanguage(code){
  setLanguage(code)
  document.documentElement.lang=language
  localizePage()
  $('#language img').src='./flags/'+language+'.svg'
  languageButton.setAttribute('aria-label',t('Language')+' · '+languageNames[language])
  $('#controls h2').dataset.target=t('Target')
}
let initialLanguage=navigator.languages?.map(code=>code.split('-')[0]).find(code=>['en','fr','ro'].includes(code))
try {initialLanguage=localStorage.getItem('body-language')||initialLanguage}catch{}
applyLanguage(initialLanguage)
const poseName=name=>Object.hasOwn(poses,name)?t(name):name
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
let rig,view,analysis,angle='Front',selected='shin_l'
let saved={}
try {saved=JSON.parse(localStorage.getItem('kinetica-poses')||'{}')}catch{}
const fresh=(name)=>({name,angles:structuredClone(poses[name]),kg:70,load:0})
let model=fresh(location.hash==='#salute'?'Upward Salute':'Mountain')
const markers={},undo=[],redo=[]
const remember=()=>{
  undo.push(structuredClone(model))
  if(undo.length>80)undo.shift()
  redo.length=0
}
let physics,createSimulation,previous,actualAngles,live,paintBalance
const environment={assist:false,gravity:9.81,friction:.9,plasticity:false}

let rankMuscles,displayRows,translateControl
function tickPhysics(now){
  const dt=previous==null?0:Math.min(60,now-previous)/1000
  previous=now
  const frame=live.advance(dt)
  analysis=frame.analysis
  actualAngles=frame.angles
  view.apply(frame.state,analysis,true,frame.position)
  paintBalance(frame,physics.sim.center)
  rankMuscles??=activationOrder(analysis.rows)
  displayRows=rankMuscles()
  renderRows($('#rows'),displayRows.slice(0,5))
  if(dialog.open&&$('#matches'))$('#dialogBody input').oninput()
  $('#note span').textContent=t('Muscles only · Floor force')+' '+Math.round(analysis.total)+' N'
  view.nextFrame(tickPhysics)
}

function startPose(changeControl=false){
  const standard=poses[model.name]&&model.kg===70&&model.load===0&&environment.gravity===9.81&&
    environment.friction===.9&&!environment.plasticity&&JSON.stringify(model.angles)===JSON.stringify(poses[model.name])
  const name=standard?model.name:null
  const salute=name==='Upward Salute'
  const record=verified[name]
  const coordinated=bodyPoses.has(name)||record?.control?.body||record?.control?.linear
  const selector=$('#armMode')
  $('#saluteChoice').hidden=!salute&&!coordinated
  $('#armStats').hidden=!salute&&name!=='Reverse Tabletop'
  $('#reverseInfo').hidden=name!=='Reverse Tabletop'
  const original=changeControl && selector.value==='original'
  const next=createSimulation(model,environment,null,{pad:.001,library:true,bilateral:!original&&record?.control?.bilateral,
    deepNeck:!original&&record?.control?.deepNeck,segmentBack:!original&&record?.control?.segmentBack,kneeWrap:!original&&record?.control?.kneeWrap,fingerPaths:!original&&record?.control?.fingerPaths})
  const start=standard?(!original&&record?.rest||starts[name]):null
  translateControl=()=>{
    const duration=record?.duration??(record?90:60)
    const before=salute?3.4:record?.before
    selector.replaceChildren(new Option(t(salute?'Hand feedback':'Whole body')+' · '+duration+' s','feedback'),
      new Option(t('Original')+(before?' · '+numeric(before.toFixed(2))+' s':''),'original'))
    selector.value=original?'original':'feedback'
    $('#controlNote').textContent=t(record?.control?.segmentBack?(original?'Original':name!=='Airplane'?'The new start also adjusts joint angles and muscle tension.':'Experimental back muscle control. The left foot supports the body.'):record?.control?.linear?'Both palms support the body. Muscle feedback corrects small changes in posture.':name==='Warrior I'?(original?'Original loses balance after 0.46 s.':'Held through 110 s with ankle and foot pressure feedback. Upper arms turned up to 25.4°.'):record?.control?.acceptedNeck?(original?'Original loses balance after 0.28 s.':'Accepted 90 s hold. The head turned 10.8° and a neck joint reached its limit.'):record?.control?.fingerPaths&&!record.control.deepNeck?'Whole body uses separate finger tendon paths and tracks wrist and thumb angles.':record?.control?.fingerPaths?'Whole body tracks head and hand direction with estimated deep neck and finger tendon paths. Original uses the previous anatomy.':record?.control?.bilateral?'Matched contact shapes and muscle feedback. Original uses the previous contact shapes.':record?.rest?'The new start also adjusts joint angles and muscle tension.':'Same muscles and starting pose. Changing control restarts the hold.')
  }
  translateControl()
  const nextLive=poseHold(next.sim,name,start,true,record?.duration??(record?90:60),original?null:record?.control??poseSettings(name))
  physics?.sim.dispose()
  physics=next
  rankMuscles=null
  live=nextLive
  paintBalance=balanceDisplay(physics.sim.center,standard?poseResults[name]:null)
  previous=null
  tickPhysics(performance.now())
}
$('#armMode').onchange=()=>startPose(true)
function switchPose(next){
  model=next
  refresh()
}
function travel(from,to){
  if(!from.length)return
  to.push(model)
  const next=from.pop()
  if(model.name!==next.name)switchPose(next)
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
function read(d){return model.angles[locationFor(d)]?.[d]||0}
let newEdit=true
function change(d,v){
  const [min,max]=rig.ranges(selected)[d]
  const joint=locationFor(d)
  const {value,hit}=limitEdit(rig,model.angles,joint,d,clamp(Math.round(v),min,max))
  if(hit)toast(t('Contact')+' · '+hit.map(contactPart).join(' '+t('and')+' '))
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
    line.innerHTML='<label class="field" for="'+d+'">'+t(labels[d])+'<output></output></label><input id="'+d+'" type="range" min="'+min+'" max="'+max+'"><div class="bounds"><span>'+min+'°</span><span>'+max+'°</span></div>'
    const input=line.querySelector('input')
    input.onpointerdown=()=>{newEdit=true}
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
    $('#joint').add(new Option(t(name),id))
    const b=button('',()=>select(id))
    b.title=t(name)+' · '+t('Drag up or right to increase')+' '+t(labels[primaryAxis(id)]).toLowerCase()
    b.setAttribute('aria-label',t(name))
    b.className='handle'
    markers[id]=b
    let start
    b.onpointerdown=e=>{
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
  $('#zoom').textContent=formatPercent(zoom)
  angle=name
  $('#angle span').textContent=t(name)
  const w=$('#view').clientWidth
  for(const [id,b] of Object.entries(markers)){
    const [x,y,visible]=project(id)
    b.hidden=!visible
    b.style.transform='translate('+x+'px,'+y+'px)'
    b.classList.toggle('selected',selected===id)
    b.classList.toggle('flip',x>w-(w>515?155:95))
    if(selected===id){
      if(!b.firstChild)b.innerHTML='<span>'+t(jointNames[id])+'<b></b></span>'
      b.querySelector('b').textContent=Math.round((physics?actualAngles?.[id]?.[primaryAxis(id)]:undefined)??read(primaryAxis(id)))+'°'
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
      b.onmouseenter=()=>{if(!dialog.open)view.paint(b.row.ids)}
      b.onmouseleave=()=>view.paint()
      el.append(b)
    }
    const percent=activationPercent(row)
    if(b.lang!==language||b.row?.name!==row.name||b.row?.side!==row.side){
      b.lang=language
      b.querySelector('span').textContent=anatomy(row.name)
      const side=b.querySelector('small')
      side.hidden=!row.side
      side.textContent=t(row.side.toUpperCase())
    }
    b.row=row
    b.querySelector('strong').textContent=t(activationLabel(row))
    const bar=b.querySelector('.track>div')
    bar.style.width=percent+'%'
    bar.style.background='rgb('+heat(row.value)+')'
  })
}
function refresh(){
  startPose()
  updateSliders()
  $('#poseName').textContent=poseName(model.name)
  $('#pose').firstElementChild.replaceWith(miniature(rig,model.name,poses[model.name]||model.angles,catalog[model.name]?.view||model.view))
  $('#undo').disabled=!undo.length
  $('#redo').disabled=!redo.length
}
const dialog=$('dialog')
function modal(title,html){
  closeMenus()
  $('dialog h2').textContent=t(title)
  $('#dialogBody').innerHTML=html
  bindText($('#dialogBody'))()
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
  return $('#dialogBody')
}
function muscleDetail(row){
  view.paint()
  if(physics){
    modal([anatomy(row.name),t(row.side.toUpperCase())].filter(Boolean).join(' · '),`
      <p><b>${t('Simulated activation')} · ${t(activationLabel(row))}</b></p>
      <p>${t('Tension')} · ${numeric(row.force.toFixed(1))} N<br>${t('Length change from rest')} · ${formatPercent(((row.lengthChange||0)*100).toFixed(1))}<br>${t('Permanent set')} · ${formatPercent((row.set*100).toFixed(2))}</p>
      ${row.stress!=null?`<p>${t('Nominal stress')} · ${numeric((row.stress/1000).toFixed(1))} kPa<br>${t('Estimated mean area')} · ${numeric((row.area*10000).toFixed(2))} cm²</p>
        <p>Stress divides tension by the approximate average area of the resting mesh. It cannot resolve local tissue stresses.</p>`:''}
      <p>Values at selection. Tension includes elastic pull and active contraction. Force limits and resting lengths are approximate.</p>`)
    return
  }
}
function showAll(){
  const body=modal('Muscle activation','<p>Activation of individual simulated muscle paths. Select one to inspect tension and stretch.</p><input type="search" placeholder="Search muscles" aria-label="Search muscles"><div id="matches"></div>')
  const input=body.querySelector('input')
  input.oninput=()=>{
    const rows=displayRows.filter(row=>searchable(anatomy(row.name)+' '+row.name).includes(searchable(input.value)))
    renderRows($('#matches'),rows)
    if(!rows.length)$('#matches').textContent=t('No matching groups')
  }
  input.oninput()
}
function help(){
  modal('Live balance',`
    <p>Each selection starts the pose under gravity, with muscle feedback and no external assistance. Select the same pose again to watch from the start. The simulation continues after posture drift or a fall.</p>
    <h3>Reading the chart</h3>
    <p>The orange dot tracks the horizontal projection of the center of mass from above. Forward points up. The green ring marks the starting point. The scale expands as the body moves. Support measures distance outside the area connecting the loaded contact centers.</p>
    <h3>Muscle feedback</h3>
    <p>Whole body uses gravity, motion, contact and joint-limit reactions, muscle stretch and hand position to update muscle commands together. Original replays the previous controller. Both use the same starting pose and muscle properties. Library results refer to the default controller.</p>
    <p>Near maximum counts muscle paths above 95% activation right now. Sustained high activation calls for review. The model has no fatigue and its strength estimates are approximate.</p>
    <h3>Library results</h3>
    <p>✓ Held means the simulation kept its posture and support for the indicated 60 or 90 seconds, settled by the final second and showed no sustained growth in drift over the last 15 seconds. Other poses are marked with a warning. The reference uses 70 kg, no weights, gravity of 9.81 m/s² and friction of 0.9. Edits and changed settings start a new simulation.</p>
    <p>Posture drift records the first time any tracked point moves 10 cm from its target or the root mean square error reaches 5 cm, relative to the pelvis. A drop in height, sustained loss of contact or sustained movement outside the support area is reported separately.</p>
    <p>Muscle force limits, joint mechanics and contacts are approximate. These results describe the simulated body and cannot establish what a person can hold.</p>`)
}
const balancePanel=$('#balancePanel')
const preferenceKey=name=>'kinetica-'+name+'-'+import.meta.env.MODE
function readPreference(name){
  try {
    const value=localStorage.getItem(preferenceKey(name))
    if(value!==null)return value==='true'
  }catch{}
  return import.meta.env.DEV
}
function savePreference(name,value){
  try {localStorage.setItem(preferenceKey(name),String(value))}catch{}
}
let showAllPoses=readPreference('all-poses')
function settings(){
  modal('Model settings',`<form><p>Change the gravitational load used for the current pose. The hand load applies equally on both sides.</p>
    <label class="field">Body mass (kg)<input name="mass" type="number" step="0.5" min="25" max="220" required value="${model.kg}"></label>
    <label class="field">Load per hand (kg)<input name="load" type="number" step="0.5" min="0" max="50" required value="${model.load}"></label>
    <section id="simulation-options">
      <h3>Live physics</h3>
      <label class="field">Gravity (m/s²)<input name="gravity" type="number" step=".01" min="0" max="25" required value="${environment.gravity}"></label>
      <label class="field">Friction coefficient<input name="friction" type="number" step=".01" min=".01" max="2" required value="${environment.friction}"></label>
      <label class="field">Allow passive yielding<input name="plasticity" type="checkbox" ${environment.plasticity?'checked':''}></label>
      <p>Large stretches can lengthen the passive rest state until reset. This experimental material rule does not model injury. Changing mass restarts the simulation.</p></section>
    <label class="field">Show balance panel<input name="showBalance" type="checkbox" ${balancePanel.hidden?'':'checked'}></label>
    <label class="field">Show all poses<input name="allPoses" type="checkbox" ${showAllPoses?'checked':''}></label>
    <p>Include saved poses and poses that haven’t held for 90 seconds. Show balance results in the list.</p>
    <button class="primary">Apply settings</button></form>`)
  $('dialog form').onsubmit=e=>{
    e.preventDefault()
    const form=e.target
    const visible=form.showBalance.checked
    if(visible===balancePanel.hidden){
      balancePanel.hidden=!visible
      if(visible)balancePanel.open=true
      savePreference('balance-panel',visible)
    }
    if(showAllPoses!==form.allPoses.checked){
      showAllPoses=form.allPoses.checked
      savePreference('all-poses',showAllPoses)
    }
    if(model.kg===+form.mass.value && model.load===+form.load.value &&
      environment.gravity===+form.gravity.value && environment.friction===+form.friction.value &&
      environment.plasticity===form.plasticity.checked)return dialog.close()
    remember()
    model.kg=+e.target.mass.value
    model.load=+e.target.load.value
    if(physics){
      environment.gravity=+e.target.gravity.value
      environment.friction=+e.target.friction.value
      environment.plasticity=e.target.plasticity.checked
    }
    dialog.close()
    refresh()
  }
}
function save(){
  modal('Save pose','<form><label>Pose name<input required maxlength="40" autocomplete="off"></label><p>Target angles and loads will be saved in this browser.</p><button class="primary">Save pose</button></form>')
  const input=$('dialog input')
  input.value=poseName(model.name)+' '+t('copy')
  input.select()
  input.oninput=()=>input.setCustomValidity('')
  $('dialog form').onsubmit=e=>{
    e.preventDefault()
    const name=input.value.trim()
    if(!name||name in poses||name in saved||Object.keys(poses).some(key=>t(key)===name)){
      input.setCustomValidity(t('Choose a new, unique pose name.'))
      input.reportValidity()
      return
    }
    const next={...saved,[name]:structuredClone({...model,name})}
    try{localStorage.setItem('kinetica-poses',JSON.stringify(next))}
    catch{input.setCustomValidity(t('Local storage is unavailable.'));input.reportValidity();return}
    saved=next
    model.name=name
    dialog.close()
    refresh()
    toast(showAllPoses?t('Pose saved to this browser'):t('Saved. Enable Show all poses in Model settings to find it.'))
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
      const b=button(t(text),()=>{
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
function loadPose(name){
  const next=saved[name]?structuredClone(saved[name]):{...model,name,view:catalog[name].view,angles:structuredClone(poses[name])}
  const hit=collision(rig.solve(next.angles))
  if(hit){
    toast(t('Pose blocked')+' · '+hit.map(contactPart).join(' '+t('and')+' ')+' '+t('overlap'))
    return
  }
  remember()
  switchPose(next)
}
function setup(){
  languageButton.disabled=false
  menu('#language','#languageMenu',(_,panel)=>{
    for(const [code,name] of Object.entries(languageNames)){
      const option=button('',()=>{
        closeMenus()
        if(code!==language)changeLanguage(code)
        languageButton.focus()
      })
      const flag=new Image(24,16)
      flag.alt=''
      flag.src='./flags/'+code+'.svg'
      option.append(flag)
      option.lang=code
      option.title=name
      option.setAttribute('aria-label',name)
      option.setAttribute('aria-pressed',String(code===language))
      panel.append(option)
    }
  })
  function changeLanguage(code){
    applyLanguage(code)
    try {localStorage.setItem('body-language',language)}catch{}
    $('#toast').hidden=true
    $('#joint').replaceChildren()
    $('#markers').replaceChildren()
    setupMarkers()
    select(selected)
    $('#poseName').textContent=poseName(model.name)
    $('#angle span').textContent=t(angle)
    $('#handles').title=t($('#markers').hidden?'Show joint markers':'Hide joint markers')
    $('#handles').setAttribute('aria-label',$('#handles').title)
    translateControl()
  }
  setupMarkers()
  select(selected)
  menu('#pose','#poses',(_,el)=>posePicker(el,rig,saved,model.name,showAllPoses,name=>{
    closeMenus()
    loadPose(name)
  }))
  menu('#angle','#angleMenu',item=>Object.keys(views).forEach(name=>item(name,name===angle,()=>view.fit(name))))
  menu('#layers','#layerMenu',(item,panel)=>{
    for(const [id,label] of Object.entries({muscles:'Muscles',bones:'Skeleton',connective:'Tendons & fascia',heat:'Activation colors',grid:'Floor grid'}))
      item(label,view.layers[id],()=>{
        const layers=view.layers
        if(['muscles','bones','connective'].includes(id)&&layers[id]&&[layers.muscles,layers.bones,layers.connective].filter(Boolean).length===1)return toast(t('Keep one anatomy layer visible'))
        layers[id]=!layers[id]
        view.paint()
      },true)
    const section=document.createElement('section')
    panel.append(section)
    const toggle=button(t('Fade inactive tissue'),()=>{
      view.layers.fade=!view.layers.fade
      update()
    })
    section.append(toggle)
    for(const [key,label,min,max] of [['opacity','Inactive opacity',10,90],['threshold','Active at',1,80]]){
      const row=document.createElement('label')
      row.innerHTML='<span class="field">'+t(label)+'<output></output></span><input type="range" min="'+min+'" max="'+max+'" aria-label="'+t(label)+'">'
      const input=row.querySelector('input')
      input.value=view.layers[key]
      input.oninput=()=>{
        view.layers[key]=Number(input.value)
        input.style.setProperty('--progress',100*(input.value-min)/(max-min)+'%')
        row.querySelector('output').value=formatPercent(input.value)
        view.paint()
      }
      input.oninput()
      section.append(row)
    }
    function update(){
      toggle.classList.toggle('chosen',view.layers.fade)
      toggle.setAttribute('aria-pressed',String(view.layers.fade))
      toggle.replaceChildren(t('Fade inactive tissue'))
      if(view.layers.fade)toggle.append(icon('Check'))
      section.querySelectorAll('label').forEach(l=>l.hidden=!view.layers.fade)
      view.paint()
    }
    update()
  })
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('.relative'))closeMenus()})
  $('#undo').onclick=()=>travel(undo,redo)
  $('#redo').onclick=()=>travel(redo,undo)
  $('#handles').onclick=()=>{
    const showHandles=$('#markers').hidden
    $('#markers').hidden=!showHandles
    $('#handles').classList.toggle('off',!showHandles)
    $('#handles').replaceChildren(icon(showHandles?'Eye':'EyeOff'))
    $('#handles').title=t(showHandles?'Hide joint markers':'Show joint markers')
    $('#handles').setAttribute('aria-label',$('#handles').title)
  }
  $('#expand').onclick=()=>{
    const expanded=document.body.classList.toggle('expanded')
    $('#expand').replaceChildren(icon(expanded?'Minimize':'Maximize'))
    $('#expand').title=t(expanded?'Exit expanded view':'Expand workspace')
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
      if(!$('#languageMenu').hidden)languageButton.focus()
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
    if(physics&&row)return muscleDetail(row)
    const side=st.side==='left'?'Left ':st.side==='right'?'Right ':''
    toast((side?t(side.trim())+' · ':'')+anatomy(st.names.en)+(row?' · '+t(activationLabel(row)):''))
  }
  document.body.classList.add('simulating')
  balancePanel.hidden=!readPreference('balance-panel')
  if(matchMedia('(max-width: 700px)').matches)balancePanel.open=false
  refresh()
  view.fit('Front',rig.solve(poses['Upward Salute']))
  $('#loading').remove()
}
async function start(){
  const meta=await fetch('./rig/human-muscle-rig.json').then(r=>r.json())
  rig=createRig(meta)
  view=await makeView(rig,positionMarkers)
  const {initializePhysics}=await import('./physics-session.js')
  createSimulation=await initializePhysics(rig,view)
  setup()
}
start().catch(e=>{
  console.error(e)
  $('#loading').textContent=t('Anatomy could not load. Check WebGL and reload.')
})
