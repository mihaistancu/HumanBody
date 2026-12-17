import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {poses,catalog,jointNames} from '../src/pose.js'
import {anatomy,t,status,setLanguage,searchable,percent} from '../src/i18n.js'
import fr from '../src/fr.json' with {type:'json'}
import ro from '../src/ro.json' with {type:'json'}

test('both translations cover every pose, group, joint and structure',()=>{
  const rig=JSON.parse(readFileSync(new URL('../public/rig/human-muscle-rig.json',import.meta.url)))
  assert.deepEqual(Object.keys(fr).sort(),Object.keys(ro).sort())
  for(const name of [...Object.keys(poses),...Object.values(catalog).map(c=>c.group),
    ...Object.values(jointNames),...rig.structures.map(s=>s.names.en)]){
    for(const dict of [fr,ro])assert.ok(dict[name]?.trim(),name)
  }
})
test('localized anatomy, search and readings preserve the English fallback',()=>{
  setLanguage('ro')
  assert.equal(searchable(t('Warrior II')),'razboinicul ii')
  assert.equal(anatomy('Extensor digitorum · ring'),'Extensor al degetelor · inelar')
  assert.equal(status('Outside base at 0.23 s'),'În afara bazei de sprijin la 0,23 s')
  setLanguage('fr')
  assert.equal(searchable(t('Star')),'etoile')
  assert.equal(percent('12.7'),'12,7 %')
  assert.equal(t('Left knee'),'Genou gauche')
  setLanguage('unsupported')
  assert.equal(t('Left knee'),'Left knee')
  assert.equal(percent('12.7'),'12.7%')
})
