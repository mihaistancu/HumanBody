import {vec} from './pose.js'

// Extra tendon paths have no individual surface in the source mesh.
// Match the dorsal and palmar sides of each knuckle in the rest pose.
// All four branches share the original muscle's total strength budget.
export function upperPaths(meta,{deepNeck,fingerPaths}){
 for(const side of ['r','l']){
   const sign=side==='r'?-1:1
   const hand='hand_'+side,radius='radius_'+side
   const point=id=>vec(meta.joints.find(j=>j.name===id).position)
   const wrist=point(hand)
   const distal=wrist.clone().sub(point(radius))
   const path=id=>meta.structures.find(s=>s.id===id+'_'+side)
   if(deepNeck)meta.structures.push({id:'longus_capitis_'+side,names:{en:'Longus capitis (estimated)'},group:'deep_neck',layer:'muscles',
     attachments:[{joint:'neck_01',offset:[sign*.014,.012,.014]},
                  {joint:'head',offset:[sign*.007,.002,.029]}]})
   if(!fingerPaths)continue
   const ecu=path('extensor_carpi_ulnaris')
   ecu.attachments.splice(2,2,
     {joint:radius,offset:distal.toArray().map((x,i)=>x+[-sign*.018,.013,-.012][i])},
     {joint:hand,offset:[-sign*.019,-.029,-.006]})
   const palm=path('palmaris_longus')
   palm.attachments.splice(1,1,{joint:radius,offset:distal.toArray().map((x,i)=>x+[0,.01,.012][i])},
     {joint:hand,offset:[0,-.045,.022]})
   for(const id of ['extensor_digitorum','flexor_digitorum_superficialis','flexor_digitorum_profundus']){
     const original=path(id),template=structuredClone(original)
     const dorsal=id==='extensor_digitorum',depth=dorsal?-.008:.008
     for(const digit of ['index','middle','ring','little']){
       const first=digit+'_01_'+side
       const branch=digit===(id==='flexor_digitorum_profundus'?'middle':'index')?original:
         {...template,id:id+'_'+digit+'_'+side}
       branch.share=.25
       branch.names={en:template.names.en+' · '+digit}
       const local=point(first).sub(wrist)
       branch.attachments=[...template.attachments.slice(0,5),
         {joint:hand,offset:local.toArray().map((x,i)=>x+[0,.012,depth-.003][i])},
         {joint:first,offset:[0,-.018,.009+depth]},
         {joint:digit+'_02_'+side,offset:[0,-.004,.003+depth]}]
       if(branch!==original)meta.structures.push(branch)
     }
   }
 }
}
