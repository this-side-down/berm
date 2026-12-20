import {randomUUID} from 'node:crypto'
import {mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

// Only a person at the local CLI or browser can record a decision.
// Results never revise these files. Entries can be superseded explicitly.
export function reviews(bucket) {
  const path=join(bucket,'reviews')
  mkdirSync(path,{recursive:true,mode:0o700})
  function entries(){
    return readdirSync(path).filter(f=>f.endsWith('.json')).sort().map(f=>JSON.parse(readFileSync(join(path,f),'utf8')))
  }
  function add(run,action,text,expected){
    if(!run||run.id!==expected)throw Error('Check evidence changed. Inspect the latest run first.')
    if(!['open','resolve'].includes(action)||typeof text!=='string'||!text.trim()||text.length>600||/[\x00-\x1f\x7f-\x9f\p{Bidi_Control}]/u.test(text))throw Error('Write a single line of 1–600 characters.')
    const record={id:randomUUID(),at:new Date().toISOString(),run:run.id,action,text:text.trim()}
    writeFileSync(join(path,Date.now()+'-'+record.id+'.json'),JSON.stringify(record),{flag:'wx',mode:0o600})
    return record
  }
  return {entries,add}
}
export function card(s){
  const r=s.history.find(x=>x.kind==='merge')
  if(!r)throw Error('No run to export. Run the check first.')
  const {head,base,tree,recipe,engine}=r.identity
  return {schema:'berm.card.v1',name:r.name,run:r.id,at:r.at,head,base,tree,recipe,engine,
    outcome:r.outcome,status:s.status,criteriaChanged:r.criteriaChanged?.length??0,
    review:s.review,steps:(r.steps||[]).map(({name,outcome})=>({name,outcome}))}
}
