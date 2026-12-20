#!/usr/bin/env node
import {resolve,join} from 'node:path'
import {project} from './engine.mjs'
import {card} from './review.mjs'
import {serve,mcp} from './transport.mjs'
const args=process.argv.slice(2)
function option(k){
  const i=args.indexOf('--'+k)
  if(i===-1)return
  if(!args[i+1]||args[i+1].startsWith('--'))throw Error('Missing '+k)
  return args.splice(i,2)[1]
}
try{
  const repo=option('repo'),base=option('base'),config=option('config'),dir=resolve(option('state')||'.berm-local')
  const cmd=args[0]||'demo'
  if(cmd==='--help'||cmd==='help')console.log('berm demo | ui | mcp | inspect [name] | list | run [name] | card [name] | concern [name] TEXT | resolve [name] TEXT | compare [name] | try 2 4 6 7\nOptions: --state DIR --repo ROOT --config POLICY.json --base REF')
  else{
    if(!['demo','ui','mcp','inspect','list','run','compare','try','card','concern','resolve'].includes(cmd))throw Error('Unknown command. See --help')
    if(config&&!repo||base&&!repo||repo&&!config||cmd==='demo'&&repo)throw Error('Use ui with --repo ROOT --config POLICY.json [--base REF]')
    const suite=project({dir,repo,config:config&&resolve(config),base})
    const p=['list','mcp','ui','demo','try'].includes(cmd)?suite:suite.select(args[1])
    if(cmd==='mcp')mcp(p)
    else if(cmd==='demo'||cmd==='ui'){
      if(p.example&&p.state().status==='missing')for(const kind of ['previous','head','base','merge'])p.execute(kind)
      const server=await serve(p)
      console.log('Berm is running locally. Open '+server.url+'\nCtrl+C to stop.')
    }else{
      if(cmd==='card'){console.log(JSON.stringify(card(p.state()),null,2));process.exitCode=0}
      else if(cmd==='concern'||cmd==='resolve'){
        const id=p.state().history.find(r=>r.kind==='merge')?.id
        console.log(JSON.stringify(p.note(cmd==='concern'?'open':'resolve',args.slice(2).join(' '),id)))
      }else{
      const result=cmd==='list'?p.names:cmd==='inspect'?p.state():cmd==='compare'?['head','base','merge'].map(k=>p.execute(k)):p.execute('merge',cmd==='try'?args.slice(1).map(Number):undefined)
      console.log(JSON.stringify(result,null,2))
      const outcome=cmd==='list'?'pass':cmd==='compare'?result.at(-1).outcome:result.status||result.outcome
      process.exitCode=outcome==='pass'?0:outcome==='fail'?1:outcome==='stale'?3:2
      }
    }
  }
}catch(e){console.error(JSON.stringify({outcome:'setup',error:e.message}));process.exitCode=2}
