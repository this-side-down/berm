import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {join,resolve} from 'node:path'
import {project,home} from '../engine.mjs'
import {serve} from '../transport.mjs'
import vm from 'node:vm'
const dir=mkdtempSync(join(home,'test-state-'))
const orig=process.cwd()
const p=project({dir})
const cli=(args,options={})=>spawnSync(process.execPath,[join(home,'berm.mjs'),...args,'--state',dir],{encoding:'utf8',cwd:home,...options})
test.after(()=>{process.chdir(orig);rmSync(dir,{recursive:true,force:true})})
test('clean merge fails, strict equality fails, trial never overwrites subject',()=>{
  const [old,head,base,merge]=['previous','head','base','merge'].map(k=>p.execute(k))
  assert.deepEqual([old,head,base,merge].map(r=>r.outcome),['pass','pass','pass','fail'])
  assert.equal(old.identity.head,merge.identity.head)
  assert.notEqual(old.identity.base,merge.identity.base)
  assert.equal(p.execute('merge',[2,4,6,8]).outcome,'fail')
  const trial=p.execute('merge',[2,4,6,7])
  assert.equal(trial.outcome,'pass')
  assert.notDeepEqual(trial.inputs,merge.inputs)
  assert.equal(p.state().status,'fail')
  assert.throws(()=>p.execute('merge',[0,1,2,3]))
  assert.equal(cli(['run','retry-budget']).status,1)
})
test('stdio MCP handshake, named run, inspect and rejection of arbitrary commands',()=>{
  const calls=[['initialize',{protocolVersion:'2025-11-25'}],['tools/list'],['tools/call',{name:'berm_run',arguments:{name:p.name}}],['tools/call',{name:'berm_inspect'}],['tools/call',{name:'berm_run',arguments:{name:p.name,command:'unapproved'}}]]
  const input=calls.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',id,method,params})).join('\n')+'\n'
  const result=cli(['mcp'],{input})
  assert.equal(result.status,0,result.stderr)
  const [init,list,run,inspect,bad]=result.stdout.trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(init.result.serverInfo.name,'berm')
  assert.equal(list.result.tools.length,3)
  assert.equal(run.result.isError,true)
  assert.equal(run.result.structuredContent.observation.total,26)
  assert.equal(inspect.result.structuredContent.status,'fail')
  assert.equal(bad.error.code,-32602)
})
test('HTTP access, shared state, and UI event handlers with synthetic DOM',async t=>{
  const {server,url}=await serve(p)
  t.after(()=>server.close())
  const [origin,token]=url.split('#')
  assert.equal((await fetch(origin+'state',{method:'POST'})).status,403)
  assert.equal((await fetch(origin+'run',{method:'POST',headers:{origin:'https://other.invalid','x-berm':token}})).status,403)
  const nodes={}
  const document={getElementById:id=>nodes[id]??={setAttribute(){},showModal(){}},querySelectorAll:()=>[],addEventListener(){}}
  const ctx=vm.createContext({document,location:{hash:'#'+token},fetch:(path,opts)=>fetch(new URL(path,url),opts),setInterval(){},setTimeout(){},clearTimeout(){}})
  const script=await (await fetch(origin+'app.js')).text()
  await vm.runInContext(script.replace('\nsync()\n','\n'),ctx)
  await ctx.sync()
  assert.match(nodes.view.innerHTML,/6s over budget/)
  nodes.view.onclick({target:{closest:()=>({id:'try',dataset:{}})}})
  assert.match(nodes.view.innerHTML,/Test these delays/)
  await ctx.sync('trial',[2,4,6,7])
  assert.match(nodes.view.innerHTML,/19s/)
  assert.match(nodes.view.innerHTML,/6s over budget/)
  nodes.history.onclick()
  assert.match(nodes.view.innerHTML,/Run history/)
  assert.equal(p.state().history[0].kind,'trial')
})
test('npm lock example catches a drifted direct dependency and passes after repair',()=>{
  const repo=mkdtempSync(join(dir,'npm-'))
  const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
    GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.invalid'}
  function git(...args){const x=spawnSync('git',args,{cwd:repo,env});assert.equal(x.status,0,x.stderr.toString())}
  git('init','-q','-b','main')
  const pkg={dependencies:{example:'1.0.0'}}
  writeFileSync(join(repo,'package.json'),JSON.stringify(pkg))
  const cmd=['run','lock-sync','--repo',repo,'--config',join(home,'examples','lock.json')]
  for(const [root,status] of [[{},1],[pkg,0]]){
    writeFileSync(join(repo,'package-lock.json'),JSON.stringify({packages:{'':root}}))
    git('add','--all');git('commit','-qm','Update lock')
    const result=cli(cmd)
    assert.equal(result.status,status,result.stderr)
    assert.equal(JSON.parse(result.stdout).outcome,status?'fail':'pass')
  }
})
test('named policies keep review actions separate and omit private text from cards and MCP',async t=>{
  const config=join(dir,'multi.json')
  const mk=name=>({name,intent:'Check input',inputs:['budget.json'],test:'read.mjs'})
  writeFileSync(join(dir,'read.mjs'),"console.log('private diagnostic')")
  writeFileSync(config,JSON.stringify({checks:[mk('fast'),mk('slow')]}))
  const suite=project({dir,repo:p.repo,config,base:'main'})
  assert.deepEqual(suite.names,['fast','slow'])
  assert.throws(()=>suite.select())
  const slow=suite.select('slow')
  const run=slow.execute()
  assert.throws(()=>slow.note('open','x','old-id'))
  slow.note('open','Private decision text',run.id)
  assert.equal(slow.state().review,'open')
  assert.equal(suite.state().review,'unrecorded')
  assert.deepEqual(slow.state().history[0],JSON.parse(JSON.stringify(run)))
  const {server,url}=await serve(suite)
  t.after(()=>server.close())
  const [root,token]=url.split('#')
  const response=await fetch(root+'card',{method:'POST',headers:{'x-berm':token,'x-berm-check':'slow'}})
  const exported=await response.json()
  assert.equal(exported.review,'open')
  assert.equal(exported.name,'slow')
  assert.doesNotMatch(JSON.stringify(exported),/private|diagnostic|command|approval/i)
  const input=[{method:'initialize',id:1},{method:'tools/call',id:2,params:{name:'berm_inspect',arguments:{name:'slow'}}}].map(x=>JSON.stringify({jsonrpc:'2.0',...x})).join('\n')+'\n'
  const m=cli(['mcp','--repo',p.repo,'--config',config,'--base','main'],{input})
  assert.match(m.stdout,/"review":"open"/)
  assert.doesNotMatch(m.stdout,/Private decision text/)
  slow.note('resolve','Reviewed the result',run.id)
  assert.equal(slow.state().review,'resolved')
  slow.execute()
  assert.equal(slow.state().review,'revisit')
  assert.equal(slow.state().reviews.length,2)
  writeFileSync(config,JSON.stringify({checks:[mk('fast'),mk('fast')]}))
  assert.throws(()=>project({dir,repo:p.repo,config}),/distinct/)
})
test('a second reviewed check runs by name, then detects base movement and dirty files',()=>{
  const config=join(dir,'policy.json')
  writeFileSync(config,JSON.stringify({name:'retry-count',intent:'Keep four retries',inputs:['delays.json'],test:'count.mjs'}))
  writeFileSync(join(dir,'count.mjs'),"import {readFileSync} from 'node:fs';process.exitCode=JSON.parse(readFileSync('delays.json')).length===4?0:1")
  const args=['--repo',p.repo,'--config',config,'--base','main']
  const r=cli(['run','retry-count',...args])
  assert.equal(r.status,0,r.stderr)
  assert.equal(JSON.parse(r.stdout).outcome,'pass')
  const moved=spawnSync('git',['branch','-f','main','original'],{cwd:p.repo,env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}})
  assert.equal(moved.status,0)
  assert.equal(cli(['inspect',...args]).status,3)
  writeFileSync(join(p.repo,'dirty'),'x')
  assert.equal(p.state().status,'unknown')
  assert.throws(()=>p.execute(),/dirty/)
})
test('workspace mode runs full-tree steps, enforces JSON contract, and flags criteria changes',async t=>{
  const repo=mkdtempSync(join(dir,'ws-repo-'))
  const wsState=mkdtempSync(join(dir,'ws-state-'))
  const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',
    GIT_AUTHOR_NAME:'Test',GIT_AUTHOR_EMAIL:'test@example.invalid',GIT_COMMITTER_NAME:'Test',GIT_COMMITTER_EMAIL:'test@example.invalid'}
  function git(...args){const x=spawnSync('git',args,{cwd:repo,env});assert.equal(x.status,0,x.stderr.toString())}
  git('init','-q','-b','main')
  writeFileSync(join(repo,'eval.mjs'),"const ok=process.env.CI==='true';console.log(JSON.stringify({generationMode:'mock',infrastructureFailure:false,results:[{fixtureId:'case-1',failureKind:ok?'none':'product_quality',deterministicUsableBrief:ok}]}));process.exitCode=ok?0:3\n")
  writeFileSync(join(repo,'check.mjs'),"import {readFileSync} from 'node:fs';const v=readFileSync('data.txt','utf8').trim();process.exitCode=v==='good'?0:1\n")
  writeFileSync(join(repo,'data.txt'),'good\n')
  git('add','--all');git('commit','-qm','Base')
  const wsConfig=join(dir,'ws-policy.json')
  writeFileSync(wsConfig,JSON.stringify({
    name:'ws-check',mode:'workspace',allowWorkspaceExecution:true,
    intent:'Verify full-tree evaluation and check steps.',
    watchPaths:['eval.mjs'],
    steps:[
      {name:'evaluate',command:'node',args:['eval.mjs'],failExits:[1,3],jsonContract:true},
      {name:'check',command:'node',args:['check.mjs']}
    ]
  }))
  const badConfig=join(dir,'ws-no-optin.json')
  writeFileSync(badConfig,JSON.stringify({name:'ws-bad',mode:'workspace',intent:'Missing opt-in',steps:[{name:'check',command:'node',args:['check.mjs']}]}))
  assert.throws(()=>project({dir:wsState,repo,config:badConfig,base:'main'}),/allowWorkspaceExecution/)

  const wp=project({dir:wsState,repo,config:wsConfig,base:'main'})
  const passRun=wp.execute('merge')
  assert.equal(passRun.outcome,'pass')
  assert.equal(passRun.isolation,'host-process')
  assert.equal(passRun.steps.length,2)
  assert.equal(passRun.observation.evalSummary.passed,1)
  assert.deepEqual(passRun.criteriaChanged,[])

  git('checkout','-qb','feature')
  writeFileSync(join(repo,'eval.mjs'),"console.log(JSON.stringify({generationMode:'mock',infrastructureFailure:false,results:[{fixtureId:'case-1',failureKind:'product_quality',deterministicUsableBrief:false}]}));process.exitCode=3\n")
  git('add','--all');git('commit','-qm','Modify evaluator and trigger quality failure')
  assert.equal(wp.state().status,'stale')
  const failRun=wp.execute('merge')
  assert.equal(failRun.outcome,'fail')
  assert.equal(failRun.exit,3)
  assert.deepEqual(failRun.criteriaChanged,['eval.mjs'])
  assert.equal(failRun.steps[0].outcome,'fail')
  assert.equal(failRun.steps[0].jsonSummary.failed,1)
  assert.equal(failRun.steps[1].outcome,'skipped')

  const {server,url}=await serve(wp)
  t.after(()=>server.close())
  const [origin,token]=url.split('#')
  const nodes={}
  const document={getElementById:id=>nodes[id]??={setAttribute(){},showModal(){}},querySelectorAll:()=>[],addEventListener(){}}
  const ctx=vm.createContext({document,location:{hash:'#'+token},fetch:(path,opts)=>fetch(new URL(path,url),opts),setInterval(){},setTimeout(){},clearTimeout(){}})
  const script=await (await fetch(origin+'app.js')).text()
  await vm.runInContext(script.replace('\nsync()\n','\n'),ctx)
  await ctx.sync()
  assert.match(nodes.view.innerHTML,/Verification criteria changed relative to base/)
  assert.match(nodes.view.innerHTML,/eval\.mjs/)
  assert.match(nodes.view.innerHTML,/evaluate/)
  assert.match(nodes.view.innerHTML,/skipped/)
  writeFileSync(join(repo,'eval.mjs'),"console.log(JSON.stringify({results:[{fixtureId:'case-1',failureKind:'product_quality'}]}))")
  git('add','eval.mjs');git('commit','-qm','Return a successful exit despite failed quality')
  const weakened=wp.execute()
  assert.equal(weakened.exit,0)
  assert.equal(weakened.outcome,'fail')
  assert.equal(weakened.steps[1].outcome,'skipped')
  assert.deepEqual(weakened.criteriaChanged,['eval.mjs'])
})
