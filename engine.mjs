import {spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync,readdirSync,renameSync,realpathSync} from 'node:fs'
import {join,dirname,resolve,relative,isAbsolute} from 'node:path'
import {fileURLToPath} from 'node:url'
import {reviews} from './review.mjs'
import {basis,git,materializeTree} from './core.mjs'
export const home=dirname(fileURLToPath(import.meta.url))
const hash=x=>createHash('sha256').update(x).digest('hex')
const read=p=>JSON.parse(readFileSync(p,'utf8'))
const safePath=p=>typeof p==='string'&&p.length>0&&p.split('/').every(x=>/^[\w.@+-]+$/.test(x)&&!['.','..','.git'].includes(x.toLowerCase()))
function resolveNpmCli(){
  for(const candidate of [
    join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js'),
    join(dirname(process.execPath),'..','lib','node_modules','npm','bin','npm-cli.js'),
  ]){if(existsSync(candidate))return candidate}
  return null
}
function workspaceEnv(cacheDir,wd){
  const keep=['PATH','Path','SystemRoot','ComSpec','TEMP','TMP']
  const env={HOME:wd,USERPROFILE:wd,CI:'true',NO_COLOR:'1',npm_config_cache:cacheDir,npm_config_userconfig:process.platform==='win32'?'NUL':'/dev/null',
    npm_config_update_notifier:'false',npm_config_fund:'false',npm_config_audit:'false'}
  for(const k of keep)if(process.env[k]!==undefined)env[k]=process.env[k]
  return env
}
function summarizeJson(parsed){
  if(parsed&&typeof parsed==='object'&&Array.isArray(parsed.results)){
    const cases=parsed.results.slice(0,12).map(r=>({
      id:String(r?.fixtureId??r?.caseId??r?.id??'case'),
      failureKind:String(r?.failureKind??'none'),
      usable:typeof r?.deterministicUsableBrief==='boolean'?r.deterministicUsableBrief:undefined,
      hardFailures:Array.isArray(r?.writingHardFailures)?r.writingHardFailures.slice(0,4):undefined,
    }))
    const failed=parsed.results.filter(r=>r?.failureKind!=='none').length
    return {mode:parsed.generationMode||parsed.mode||null,total:parsed.results.length,passed:parsed.results.length-failed,failed,
      infrastructureFailure:Boolean(parsed.infrastructureFailure),cases}
  }
  if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))return {keys:Object.keys(parsed).slice(0,10)}
  return {type:typeof parsed}
}
function evaluateReport(out,spec){
  const data=JSON.parse(out)
  if(spec.expectedFixture){
    if(data?.generationMode!=='mock'||data.infrastructureFailure!==false||data.results?.length!==1||
      !Array.isArray(data.results)||data.results[0]?.fixtureId!==spec.expectedFixture||
      !['none','product_quality'].includes(data.results[0].failureKind))
      throw Error('Expected exactly one completed Mock evaluation for '+spec.expectedFixture)
  }
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Expected a JSON object')
  return summarizeJson(data)
}
export function project({dir,repo,config,base}){
  const root=resolve(dir), directory=repo&&realpathSync(repo), path=config&&resolve(config)
  const policy=path&&read(path)
  const checks=policy?.checks??[policy]
  if(!Array.isArray(checks)||!checks.length||checks.length>20||new Set(checks.map(x=>x?.name)).size!==checks.length)
    throw Error('Provide 1–20 distinct named checks')
  const list=checks.map(c=>build({dir:root,repo:directory,config:path,base,entry:c}))
  const names=list.map(c=>c.name)
  const select=name=>{
    if(name===undefined&&list.length===1)return list[0]
    const picked=list.find(c=>c.name===name)
    if(!picked)throw Error('Choose a named check: '+names.join(', '))
    return picked
  }
  return Object.assign(list[0],{names,select})
}
function build({dir,repo,config,base,entry}){
  dir=resolve(dir)
  mkdirSync(dir,{recursive:true,mode:0o700})
  const example=!repo
  if(example){
    const marker=join(dir,'example.txt')
    if(!existsSync(marker)){
      const r=spawnSync(process.execPath,[join(home,'fixture.mjs'),dir],{encoding:'utf8',timeout:30000})
      if(r.status!==0)throw Error(r.stderr||'Fixture setup failed')
      writeFileSync(marker,r.stdout.trim(),{flag:'wx'})
    }
    repo=readFileSync(marker,'utf8')
    base='main'
  }else if(!config)throw Error('Supply --config outside the repository')
  repo=realpathSync(repo)
  const outside=p=>{
    const rel=relative(repo,realpathSync(p))
    if(!isAbsolute(rel)&&!/^\.\.([/\\]|$)/.test(rel))throw Error('Keep policy and state outside the checkout')
  }
  outside(dir)
  const policy=example?read(join(home,'checks.json'))['retry-budget']:entry
  const mode=example?'blobs':(policy.mode||'blobs')
  if(!example){
    outside(config)
    if(!/^[a-z][a-z0-9-]{0,60}$/.test(policy.name)||typeof policy.intent!=='string')throw Error('Invalid policy')
    if(mode==='blobs'){
      policy.test=realpathSync(resolve(dirname(config),policy.test))
      outside(policy.test)
      if(!Array.isArray(policy.inputs)||!policy.inputs.length||policy.inputs.length>100||!policy.inputs.every(safePath))throw Error('Invalid inputs')
    }else if(mode==='workspace'){
      if(policy.allowWorkspaceExecution!==true)throw Error('Workspace policy must set allowWorkspaceExecution: true')
      if(!Array.isArray(policy.steps)||!policy.steps.length||policy.steps.length>20)throw Error('Invalid workspace steps')
      for(const s of policy.steps){
        if(!s||typeof s!=='object'||!/^[a-z][a-z0-9-]{0,40}$/.test(s.name))throw Error('Invalid step name')
        if(!['npm','node'].includes(s.command))throw Error('Unsupported step command: '+s.command)
        if(!Array.isArray(s.args)||!s.args.every(a=>typeof a==='string'&&!a.includes('\0')))throw Error('Invalid step args')
        if(s.expectedFixture!==undefined&&(!s.jsonContract||typeof s.expectedFixture!=='string'||!s.expectedFixture))throw Error('Invalid fixture requirement')
        if(s.timeoutMs!==undefined&&(!Number.isInteger(s.timeoutMs)||s.timeoutMs<1000||s.timeoutMs>600000))throw Error('Invalid step timeoutMs')
        if(s.failExits!==undefined&&(!Array.isArray(s.failExits)||!s.failExits.every(n=>Number.isInteger(n)&&n>=1&&n<=255)))throw Error('Invalid step failExits')
      }
      if(policy.watchPaths!==undefined&&(!Array.isArray(policy.watchPaths)||policy.watchPaths.length>50||!policy.watchPaths.every(safePath)))throw Error('Invalid watchPaths')
    }else throw Error('Unsupported policy mode')
  }
  process.chdir(repo)
  if(git('rev-parse','--show-prefix').toString().trim())throw Error('Select the Git root')
  const name=example?'retry-budget':policy.name
  const bucket=join(dir,hash(JSON.stringify([repo,name,base])).slice(0,20))
  mkdirSync(bucket,{recursive:true})
  const journal=reviews(bucket)
  const recipeAtStart=hash(readFileSync(example?join(home,'checks.json'):config))
  const testPath=mode==='blobs'?(example?join(home,policy.test):policy.test):null
  const testAtStart=testPath?hash(readFileSync(testPath)):null
  function source(kind='merge'){
    if(recipeAtStart!==hash(readFileSync(example?join(home,'checks.json'):config))||(testPath&&testAtStart!==hash(readFileSync(testPath))))throw Error('Policy changed. Review and restart.')
    if(!['head','base','merge','previous'].includes(kind)||(!example&&kind==='previous')||(kind==='base'&&!base))throw Error('Unsupported subject')
    const b=basis(name,kind==='previous'?'original':kind==='merge'?base:null,example?null:policy,kind==='base'?base:'HEAD')
    b.identity.engine=hash(readFileSync(join(home,'engine.mjs')))
    return b
  }
  function runWorkspace(kind,b){
    const start=performance.now(),{identity,steps:stepSpecs,criteriaChanged,intent}=b
    const cacheDir=join(dir,'npm-cache')
    mkdirSync(cacheDir,{recursive:true})
    const wd=mkdtempSync(join(dir,'work-'))
    const npmCli=resolveNpmCli()
    const env=workspaceEnv(cacheDir,wd)
    const stepResults=[]
    let overall='pass',overallExit=0,firstDiagnostic=''
    try{
      materializeTree(identity.tree,wd)
      let stopped=false
      for(const spec of stepSpecs){
        if(stopped){
          stepResults.push({name:spec.name,command:spec.command,args:spec.args,outcome:'skipped',exit:null,ms:0})
          continue
        }
        const sStart=performance.now()
        const failExits=spec.failExits||[1]
        let bin,argv
        if(spec.command==='npm'){
          if(npmCli){bin=process.execPath;argv=[npmCli,...spec.args]}
          else if(process.platform!=='win32'){bin='npm';argv=spec.args}
          else throw Error('Could not locate npm-cli.js alongside Node executable')
        }else{bin=process.execPath;argv=spec.args}
        const p=spawnSync(bin,argv,{cwd:wd,env,timeout:spec.timeoutMs||300000,maxBuffer:8*1024*1024,encoding:'utf8',windowsHide:true})
        const ms=Math.round(performance.now()-sStart)
        const out=(p.stdout||'').trim(),err=(p.stderr||'').trim()
        let outcome=p.error?.code==='ETIMEDOUT'?'timeout':p.error||p.status===null?'setup':p.status===0?'pass':failExits.includes(p.status)?'fail':'setup'
        let jsonSummary,contractError
        if(spec.jsonContract&&(outcome==='pass'||outcome==='fail')&&out){
          try{
            jsonSummary=evaluateReport(out,spec)
            if(jsonSummary.infrastructureFailure)outcome='setup'
            else if(jsonSummary.failed>0){
              outcome='fail'
              contractError='Evaluator reported '+jsonSummary.failed+' failed case(s), process exit '+p.status
            }
          }
          catch(e){contractError='JSON contract violation: '+e.message;if(outcome==='pass')outcome='fail'}
        }else if(spec.jsonContract&&outcome==='pass'&&!out){
          contractError='JSON contract violation: empty stdout'
          outcome='fail'
        }
        const rawDiag=contractError||p.error?.message||[out,err].filter(Boolean).join('\n')
        const diagnostic=rawDiag.slice(-2800)
        stepResults.push({name:spec.name,command:spec.command,args:spec.args,outcome,exit:p.status,ms,
          ...(jsonSummary?{jsonSummary}:{}),...(diagnostic?{diagnostic}:{})})
        if(outcome!=='pass'){
          overall=outcome
          overallExit=p.status
          firstDiagnostic='['+spec.name+'] '+diagnostic
          stopped=true
        }
      }
      const id=randomUUID()
      const passedSteps=stepResults.filter(s=>s.outcome==='pass').length
      const lastDiag=firstDiagnostic||stepResults.map(s=>s.name+': '+s.outcome+' ('+s.ms+' ms)').join('\n')
      const record={schema:1,id,at:new Date().toISOString(),name,intent,mode:'workspace',isolation:'host-process',kind,
        identity,criteriaChanged,steps:stepResults,
        observation:{kind:'steps',passedSteps,totalSteps:stepResults.length,
          evalSummary:stepResults.find(s=>s.jsonSummary)?.jsonSummary||null},
        outcome:overall,exit:overallExit,ms:Math.round(performance.now()-start),
        advisory:true,approval:'unrecorded',ci:'unobserved',diagnostic:lastDiag.slice(-3600)}
      const path=join(bucket,Date.now()+'-'+id+'.json')
      writeFileSync(path+'.tmp',JSON.stringify(record),{mode:0o600})
      renameSync(path+'.tmp',path)
      return record
    }finally{rmSync(wd,{recursive:true,force:true})}
  }
  function execute(kind='merge',schedule){
    const b=source(kind)
    if(b.mode==='workspace'){
      if(schedule)throw Error('Trials are only supported in the demo')
      return runWorkspace(kind,b)
    }
    const start=performance.now(),{identity,test,files,intent}=b
    if(schedule&&(!example||kind!=='merge'||!Array.isArray(schedule)||schedule.length!==4||!schedule.every(n=>Number.isInteger(n)&&n>=1&&n<=15)))throw Error('Only four demo delays of 1–15 seconds may be tried')
    const wd=mkdtempSync(join(dir,'work-'))
    try{
      const inputs=[]
      for(const [path,blob] of files){
        const data=schedule&&path==='delays.json'?Buffer.from(JSON.stringify(schedule)+'\n'):blob
        const dest=join(wd,path)
        mkdirSync(dirname(dest),{recursive:true})
        writeFileSync(dest,data,{flag:'wx'})
        inputs.push([path,hash(data)])
      }
      writeFileSync(join(wd,'berm-test.mjs'),test,{flag:'wx'})
      const p=spawnSync(process.execPath,['--permission','--allow-fs-read='+wd,'berm-test.mjs'],
        {cwd:wd,env:{SystemRoot:process.env.SystemRoot},timeout:15000,maxBuffer:65536})
      let outcome=p.error?.code==='ETIMEDOUT'?'timeout':p.error||p.status===null?'setup':p.status===0?'pass':p.status===1?'fail':'setup'
      const output=p.stdout?.toString().trim()||''
      let observation
      if(example){
        if(output)observation={...JSON.parse(output),delays:read(join(wd,'delays.json'))}
        else if(outcome!=='timeout')outcome='setup'
      }
      const id=randomUUID()
      const record={schema:1,id,at:new Date().toISOString(),name,intent,mode:'blobs',isolation:'node-permission',kind:schedule?'trial':kind,
        identity,inputs,observation,outcome,exit:p.status,ms:Math.round(performance.now()-start),
        advisory:true,approval:'unrecorded',ci:'unobserved',diagnostic:example&&observation?undefined:
        (p.error?.message||[output,p.stderr?.toString()].filter(Boolean).join('\n')).slice(-2800)}
      const path=join(bucket,Date.now()+'-'+id+'.json')
      writeFileSync(path+'.tmp',JSON.stringify(record),{mode:0o600})
      renameSync(path+'.tmp',path)
      return record
    }finally{rmSync(wd,{recursive:true,force:true})}
  }
  function state(){
    const history=readdirSync(bucket).filter(f=>f.endsWith('.json')).sort().reverse().slice(0,60).map(f=>read(join(bucket,f)))
    const last=history.find(r=>r.kind==='merge')
    let current,problem,criteriaChanged=[]
    try{const s=source();current=s.identity;criteriaChanged=s.criteriaChanged||[]}catch(e){problem=e.message}
    const changed=current&&last?Object.keys(current).filter(k=>JSON.stringify(last.identity[k])!==JSON.stringify(current[k])):[]
    const reviews=journal.entries(),latest=reviews.at(-1)
    const review=!latest?'unrecorded':latest.action==='open'?'open':latest.run!==last?.id||problem||changed.length?'revisit':'resolved'
    return {example,mode,reviews,review,isolation:mode==='workspace'?'host-process':'node-permission',base:base||null,
      branch:git('branch','--show-current').toString().trim()||'detached',name,intent:policy.intent,
      history,problem,current,changed,criteriaChanged,status:problem?'unknown':!last?'missing':changed.length?'stale':last.outcome}
  }
  function note(action,text,id){
    const s=state()
    if(action==='resolve'&&(['unknown','stale','missing'].includes(s.status)||!['open','revisit'].includes(s.review)))throw Error('Inspect current evidence and an open concern before resolving.')
    return journal.add(s.history.find(r=>r.kind==='merge'),action,text,id)
  }
  const connection={command:process.execPath,args:[join(home,'berm.mjs'),'mcp','--state',dir,...(example?[]:['--repo',repo,'--config',config,...(base?['--base',base]:[])])]}
  return {state,execute,note,example,mode,name,repo,bucket,policy,connection}
}
