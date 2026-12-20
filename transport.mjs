import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {card} from './review.mjs'
import {home} from './engine.mjs'

export function mcp(suite){
  const tools=['list','run','inspect'].map(op=>({name:'berm_'+op,description:{
    list:'List the reviewed check in this project.',run:'Run the named check on the configured local Git subject. Advisory only.',
    inspect:'Compare the last result with current inputs. No commands or paths accepted.'}[op],
    inputSchema:{type:'object',properties:op==='list'?{}:{name:{type:'string',enum:suite.names}},required:op==='run'||(op==='inspect'&&suite.names.length>1)?['name']:[],additionalProperties:false}}))
  const send=x=>console.log(JSON.stringify(x))
  let initialized=false
  createInterface({input:process.stdin,crlfDelay:Infinity}).on('line',line=>{
    let id=null
    try{
      const msg=JSON.parse(line)
      id=msg.id
      if(id===undefined)return
      const reply=result=>send({jsonrpc:'2.0',id,result})
      if(msg.method==='initialize'){
        initialized=true
        return reply({protocolVersion:['2025-11-25','2025-06-18','2025-03-26'].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'berm',version:'0.2.0'}})
      }
      if(msg.method==='ping')return reply({})
      if(!initialized)throw Error('Initialize first')
      if(msg.method==='tools/list')return reply({tools})
      if(msg.method!=='tools/call')return send({jsonrpc:'2.0',id,error:{code:-32601,message:'Unknown method'}})
      const {name,arguments:a={}}=msg.params
      if(!tools.some(t=>t.name===name)||!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>k!=='name')||(name==='berm_list'&&Object.keys(a).length)||(name==='berm_run'&&!a.name)||(a.name!==undefined&&!suite.names.includes(a.name)))throw Error('Unknown tool or invalid arguments')
      let value
      try {
        const p=name==='berm_list'?null:suite.select(a.name)
        if(name==='berm_list')value={checks:suite.names.map(name=>{const c=suite.select(name);return {name,mode:c.mode,intent:c.policy.intent,steps:c.policy.steps?.map(s=>s.name)}})}
        else if(name==='berm_run')value=p.execute()
        else{
          const s=p.state()
          value={name:s.name,review:s.review,mode:s.mode,isolation:s.isolation,intent:s.intent,status:s.status,changed:s.changed,criteriaChanged:s.criteriaChanged,problem:s.problem,current:s.current,last:s.history.find(r=>r.kind==='merge')}
        }
      }catch(e){value={outcome:'setup',error:e.message}}
      reply({content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value,isError:Boolean(value.outcome&&value.outcome!=='pass')})
    }catch(e){send({jsonrpc:'2.0',id,error:{code:e instanceof SyntaxError?-32700:-32602,message:e.message}})}
  })
}
export async function serve(suite){
  const token=randomBytes(24).toString('hex')
  let origin
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    function end(code,value,type='application/json'){res.writeHead(code,{'Content-Type':type+'; charset=utf-8'});res.end(type==='application/json'?JSON.stringify(value):value)}
    if('http://'+req.headers.host!==origin||req.headers.origin&&req.headers.origin!==origin)return end(403,{error:'Local requests only'})
    try{
      const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css']}
      if(req.method==='GET'&&Object.hasOwn(files,req.url)){
        const [file,type]=files[req.url]
        return end(200,readFileSync(join(home,file)),type)
      }
      if(req.method!=='POST'||req.headers['x-berm']!==token)return end(403,{error:'Use the private URL from your terminal.'})
      let body=''
      for await(const chunk of req){body+=chunk;if(body.length>4096)return end(413,{error:'Too large'})}
      const p=suite.select(req.headers['x-berm-check']??suite.names[0])
      if(req.url==='/card')return end(200,card(p.state()))
      if(req.url==='/connection')return end(200,{mcpServers:{'berm':p.connection}})
      if(req.url==='/note'){
        const {action,text,id}=JSON.parse(body)
        p.note(action,text,id)
      }else if(req.url==='/run')p.execute()
      else if(req.url==='/compare'){
        if(!p.state().base)throw Error('Compare requires --base')
        for(const k of ['head','base','merge'])p.execute(k)
      }else if(req.url==='/trial') {
        const values=JSON.parse(body)
        if(!p.example||!Array.isArray(values))throw Error('Demo only')
        p.execute('merge',values)
      }else if(req.url!=='/state')return end(404,{error:'Unknown action'})
      end(200,{...p.state(),names:suite.names})
    }catch(e){end(400,{error:e.message})}
  })
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  origin='http://127.0.0.1:'+server.address().port
  return {server,url:origin+'/#'+token}
}
