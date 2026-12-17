import fr from './fr.json' with {type:'json'}
import ro from './ro.json' with {type:'json'}

const dictionaries={en:{},fr,ro}
export let language='en'
export function setLanguage(code){
  language=Object.hasOwn(dictionaries,code)?code:'en'
}
export function t(key){
  const messages=dictionaries[language]
  return Object.hasOwn(messages,key)?messages[key]:key
}
export const anatomy=name=>name.split(' · ').map(t).join(' · ')
export const searchable=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
export const numeric=text=>language==='en'?text:String(text).replace(/(\d)\.(?=\d)/g,'$1,')
export const percent=value=>numeric(value)+(language==='fr'?' %':'%')
export const status=text=>numeric(text.replace(/Settled · drift|Outside base|Body dropped|No contact|Pose drift|Growing drift|Still moving|Held|\bat\b/g,t))
export function contactPart(label){
  if(language==='en')return label
  const [,side,part]=label.match(/^(?:(left|right) )?(.+)$/)
  const name=t(part[0].toUpperCase()+part.slice(1))
  const translated=name===part[0].toUpperCase()+part.slice(1)?t(part):name
  return translated+(side?' ('+t(side[0].toUpperCase())+')':'')
}

// Capture only initial text and attributes. Live values are formatted at render time.
export function bindText(root){
  const updates=[]
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    const raw=node.data,key=raw.trim()
    if(Object.hasOwn(fr,key))updates.push(()=>{node.data=raw.replace(key,t(key))})
  }
  for(const node of root.querySelectorAll('[title],[aria-label],[placeholder]')){
    for(const attr of ['title','aria-label','placeholder']){
      const key=node.getAttribute(attr)
      if(Object.hasOwn(fr,key))updates.push(()=>node.setAttribute(attr,t(key)))
    }
  }
  return ()=>updates.forEach(update=>update())
}
