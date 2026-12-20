const $=id=>document.getElementById(id)
const token=location.hash.slice(1)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const short=x=>x?.slice(0,8)||'—'
const dur=ms=>ms>=1000?(ms/1000).toFixed(1)+'s':ms+' ms'
let selected
const headers=()=>({'X-Berm':token,...(selected?{'X-Berm-Check':selected}:{})})
let s,tab='review',trial=false,values=[2,4,6,7],busy=false,timer,version=''
function notify(msg){$('toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',3600)}
function dialog(title,html){$('title').textContent=title;$('body').innerHTML=html;$('modal').showModal()}
function detail(r){dialog('Execution evidence','<p class="intent">Local observation · '+(r.isolation==='host-process'?'host-process execution (trusted repositories only)':'node-permission')+' · no CI verdict or owner approval.</p><pre>'+esc(JSON.stringify(r,null,2))+'</pre>')}
function label(k){return {merge:s.base?'Predicted merge':'Commit',head:'Your branch',base:'Base branch',previous:'Previous base',trial:'Local trial'}[k]}
function latest(k){return s.history.find(r=>r.kind===k)}
function chart(r){
  const o=r.observation
  if(!o||!Array.isArray(o.delays))return ''
  const max=Math.max(30,o.total,o.budget)
  return '<div class="row '+(r.kind==='merge'||r.kind==='trial'?'active':'')+'"><div><strong>'+label(r.kind)+'</strong><small class="mono">'+short(r.identity.tree)+'</small></div><div class="track">'+o.delays.map(v=>'<span class="bar" style="width:'+100*v/max+'%">'+(v/max>.055?v:'')+'</span>').join('')+'<i style="left:calc('+100*o.budget/max+'% - 1px)"></i></div><span class="value '+r.outcome+'">'+(r.outcome==='pass'?'pass':'fail')+' · '+o.total+'s / '+o.budget+'s</span></div>'
}
function stepSummary(st){
  const j=st.jsonSummary
  if(!j)return ''
  if(Array.isArray(j.cases)){
    const bits=[(j.mode||'eval'),j.passed+'/'+j.total+' passed']
    const bad=j.cases.filter(c=>c.failureKind&&c.failureKind!=='none')
    if(bad.length)bits.push(bad.map(c=>c.id+': '+c.failureKind).join(', '))
    return '<div class="stepmeta">'+esc(bits.join(' · '))+'</div>'
  }
  return ''
}
function renderSteps(r){
  const rows=r.steps.map(st=>{
    const cmd=esc(st.command+' '+st.args.join(' '))
    const diag=st.diagnostic?'<details'+(st.outcome!=='pass'?' open':'')+'><summary>Captured output</summary><pre>'+esc(st.diagnostic)+'</pre></details>':''
    return '<div class="step '+esc(st.outcome)+'"><div class="step-head"><div><strong class="stepname">'+esc(st.name)+'</strong><code class="step-cmd">'+cmd+'</code>'+stepSummary(st)+'</div><span class="value '+esc(st.outcome)+'">'+esc(st.outcome)+' · '+dur(st.ms)+'</span></div>'+diag+'</div>'
  }).join('')
  return '<div class="panel"><div class="pad"><p class="section-label">Verification trace</p><div class="split"><h2>'+esc(label(r.kind))+'</h2><small class="mono">'+r.observation.passedSteps+'/'+r.observation.totalSteps+' passed · tree '+short(r.identity.tree)+'</small></div></div><div class="steps">'+rows+'</div></div>'
}
function renderCompare(r){
  const head=latest('head'),base=latest('base')
  const matches=(other,commit)=>other?.identity.head===commit&&other?.identity.recipe===r.identity.recipe&&other?.identity.engine===r.identity.engine&&JSON.stringify(other?.identity.runtime)===JSON.stringify(r.identity.runtime)
  const items=[matches(head,r.identity.head)&&head,matches(base,r.identity.base)&&base,r].filter(Boolean)
  if(items.length<2)return ''
  return '<div class="panel"><div class="pad"><p class="section-label">Continuity across parents</p><div class="split"><h2>Parent comparison</h2><small>Same policy · isolated tree snapshots</small></div><div class="cmp">'+items.map(x=>'<div class="cmprow '+(x.kind==='merge'?'active':'')+'"><strong>'+label(x.kind)+'</strong><span class="'+esc(x.outcome)+'">'+esc(x.outcome)+'</span><code class="mono">'+short(x.identity.tree)+'</code><small>'+dur(x.ms)+'</small></div>').join('')+'</div></div></div>'
}
function render(){
  $('local').textContent=s.example?'Local example':(s.mode==='workspace'?'Workspace check':'Blob check')
  $('branch').textContent=s.branch+(s.base?' → '+s.base:'')
  $('review').setAttribute('aria-pressed',tab==='review')
  $('history').setAttribute('aria-pressed',tab==='history')
  const r=latest('merge'),o=r?.observation
  const isRetry=Boolean(o&&Array.isArray(o.delays))
  const previous=latest('previous')
  const changed=s.status==='stale'||s.status==='unknown'
  const evidence=s.history.map((x,i)=>{
    const extra=Array.isArray(x.observation?.delays)?' · '+x.observation.total+'s':x.steps?' · '+x.observation.passedSteps+'/'+x.observation.totalSteps+' steps':''
    return '<button class="entry" data-index="'+i+'"><b>'+label(x.kind)+'</b><span class="'+esc(x.outcome)+'">'+esc(x.outcome)+extra+'</span><code class="mono">'+short(x.identity.tree)+'</code><small>'+esc(new Date(x.at).toLocaleString())+'</small></button>'
  }).join('')
  if(tab==='history'){
    $('view').innerHTML='<p class="kicker">Run history</p><h1>Saved local observations</h1><p class="intent">Last 60 recorded runs for this check and base. Select any entry to inspect its bound inputs.</p><div class="panel">'+(evidence||'<div class="pad">No runs recorded yet.</div>')+'</div>'+((s.reviews||[]).length?'<h2>Review notes</h2>'+s.reviews.map(n=>'<p>'+esc(n.at)+' · '+esc(n.action)+' · '+esc(n.text)+'</p>').join(''):'')
    return
  }
  const title=changed?(s.problem?'Verification unavailable':'Inputs changed since last run'):(isRetry&&s.status==='fail'?(o.total===o.budget?'At the strict limit':(o.total-o.budget)+'s over budget'):({missing:'Ready to check',pass:'Check passed',fail:'Check failed',setup:'Setup failed',timeout:'Time limit reached'}[s.status]||'Check unavailable'))
  const blurb=s.problem|| (changed?'Earlier evidence expired. Changed fields: '+s.changed.join(', ')+'.':s.intent)
  let html='<div class="kicker '+esc(s.status)+'"><span class="dot" aria-hidden="true"></span><span>'+esc(s.name)+' · '+esc(s.status)+'</span></div><h1>'+esc(title)+'</h1><p class="intent">'+esc(blurb)+'</p><div class="actions">'
  if(s.example&&!changed&&isRetry)html+='<button class="primary" id="try">'+(trial?'Close trial':'Try a repair')+'</button>'
  html+='<button class="'+(!s.example||changed?'primary':'')+'" id="run">'+(r?'Run again':'Run check')+'</button>'
  if(!s.example&&s.base&&!s.problem)html+='<button id="compare">Compare base &amp; head</button>'
  if(r)html+='<button id="copy">Copy handoff</button><button class="quiet" id="basis">Inspect evidence</button>'
  html+='</div>'
  const criteria=s.criteriaChanged??[]
  if(criteria.length&&!s.problem){
    html+='<div class="panel pad warn-panel"><strong>Verification criteria changed relative to base.</strong> Review these watched files before accepting a passing result: <code>'+esc(criteria.join(', '))+'</code></div>'
  }
  if(trial&&!changed&&s.example){
    const tr=latest('trial')
    html+='<div class="panel pad trial"><p class="section-label">Isolated trial</p><div class="split"><h2>Try four delays</h2><b id="sum"></b></div><p class="intent">Temporary inputs only. Your branch and base budget remain untouched.</p><div class="sliders">'+values.map((v,i)=>'<label>Retry '+(i+1)+' · <output id="v'+i+'">'+v+'s</output><input type="range" min="1" max="15" value="'+v+'" data-slider="'+i+'"></label>').join('')+'</div><div class="actions"><button class="primary" id="test">Test these delays</button><button id="reset">Reset</button></div>'
    if(tr?.observation)html+='<div class="plot">'+chart(tr)+'</div><p class="hint">Last trial: '+tr.observation.delays.join(' + ')+'s ('+tr.outcome+'). The branch itself was not modified.</p>'
    html+='</div>'
  }
  if(isRetry&&!changed){
    const head=latest('head'),base=latest('base')
    const rows=[head?.identity.head===r.identity.head&&head,base?.identity.head===r.identity.base&&base,r].filter(Boolean)
    html+='<div class="panel"><div class="pad"><p class="section-label">Timing trace</p><div class="split"><h2>Retry budget</h2><small>Blocks are retries · vertical mark is budget</small></div><div class="plot">'+rows.map(chart).join('')+'</div></div>'
    if(previous?.identity.head===r.identity.head&&previous.identity.base!==r.identity.base&&previous.observation)html+='<div class="line"><div><b>Same commit, moved base.</b> Budget changed from '+previous.observation.budget+'s to '+o.budget+'s.</div><button id="previous">Inspect earlier run</button></div>'
    html+='</div>'
  }else if(r?.steps&&!changed){
    html+=renderCompare(r)+renderSteps(r)
  }else if(r&&!changed)html+='<div class="panel pad"><p class="section-label">Captured diagnostic</p><h2>'+esc(label(r.kind))+' · '+short(r.identity.tree)+'</h2><pre>'+esc(r.diagnostic||'No output')+'</pre></div>'
  if(r){
    const last=s.reviews?.at(-1)
    html+='<div class="panel pad"><p class="section-label">Human review · '+esc(s.review)+'</p><h2>'+esc(last?.text||'What still needs a decision?')+'</h2><p class="hint">Saved separately. A new run can never close a concern.</p><div class="actions"><button id="concern">Record concern</button>'+
      (!changed&&['open','revisit'].includes(s.review)?'<button id="resolve">Record resolution</button>':'')+
      '<button id="card">Save check card</button></div></div>'
  }
  if(r)html+='<div class="custody"><span>'+esc(s.example?'Owner decision open · Is the new schedule acceptable?':(s.mode==='workspace'?'Host-process execution (trusted code only) · Owner approval unrecorded':'Node-permission isolation · Owner approval unrecorded'))+'</span><code class="mono">'+dur(r.ms)+' · commit '+short(r.identity.head)+'</code></div>'
  if(s.names?.length>1)html='<label class="choose">Check <select id="choose">'+s.names.map(n=>'<option '+(n===s.name?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>'+html
  $('view').innerHTML=html
  update()
}
function update(){
  if($('sum'))$('sum').textContent=values.reduce((a,b)=>a+b,0)+'s estimate'
}
async function sync(path='state',body=null,quiet=false){
  if(busy)return
  busy=true
  if(!quiet){document.querySelectorAll('button,select').forEach(b=>b.disabled=true);if(['run','compare','trial'].includes(path))$('toast').textContent='Checking the selected inputs…'}
  try{
    const response=await fetch('/'+path,{method:'POST',headers:headers(),body:JSON.stringify(body)})
    const next=await response.json()
    if(!response.ok)throw Error(next.error)
    const key=JSON.stringify([next.name,next.reviews?.at(-1)?.id,next.status,next.history[0]?.id,next.current,next.problem])
    s=next
    if(!quiet||version!==key)render()
    version=key
    if(path==='note')notify('Review saved')
    else if(path!=='state')notify((path==='trial'?'Trial':path==='compare'?'Comparison':'Check')+' · '+s.history[0].outcome)
  }catch(e){
    version=''
    $('toast').textContent=''
    $('view').textContent='Verification unavailable. '+e.message
    s=null
  }finally{busy=false;document.querySelectorAll('button,select').forEach(b=>b.disabled=false)}
}
function handoff(){
  const r=latest('merge'),t=latest('trial')
  const stepLines=r.steps?r.steps.map(st=>'  - '+st.name+': '+st.outcome+' ('+dur(st.ms)+')').join('\n'):''
  const criteria=(r.criteriaChanged||[]).length?'Criteria files changed vs base: '+r.criteriaChanged.join(', '):''
  return ['Berm handoff · '+s.name,s.intent,'Human review: '+s.review,'Current status: '+s.status+' · isolation: '+(r.isolation||s.isolation||'node-permission'),
    'Last run: '+r.outcome+' · head '+r.identity.head+' · base '+(r.identity.base||'none')+' · tree '+r.identity.tree,
    'Recipe '+r.identity.recipe,
    Array.isArray(r.observation?.delays)?'Observed '+r.observation.total+'s, required < '+r.observation.budget+'s.':(stepLines?'Steps:\n'+stepLines:'Review the local diagnostic.'),
    criteria,
    t?.observation?'Separate trial '+t.observation.delays.join(', ')+' · '+t.outcome+' (not applied).':'',
    'No owner approval or independent CI result recorded. Recheck current inputs before acting.'].filter(Boolean).join('\n')
}
async function copy(text){
  try{await navigator.clipboard.writeText(text);notify('Copied')}
  catch{dialog('Copy manually','<pre>'+esc(text)+'</pre>')}
}
async function saveCard(){
  try{
    const result=await fetch('/card',{method:'POST',headers:headers()})
    if(!result.ok)throw Error('Unable to export this observation')
    const a=document.createElement('a'),url=URL.createObjectURL(await result.blob())
    a.href=url;a.download=s.name+'.berm.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
  }catch(e){notify(e.message)}
}
$('view').onchange=e=>{if(e.target.id==='choose'&&!busy){selected=e.target.value;trial=false;sync()}}
$('view').oninput=e=>{if(e.target.dataset.slider!==undefined){const i=e.target.dataset.slider;values[i]=Number(e.target.value);$('v'+i).textContent=values[i]+'s';update()}}
$('view').onclick=e=>{
  const b=e.target.closest('button')
  if(!b||!s)return
  if(b.dataset.index!==undefined)return detail(s.history[b.dataset.index])
  switch(b.id){
    case 'card':saveCard();break
    case 'concern':
    case 'resolve':{
      const action=b.id==='resolve'?'resolve':'open'
      const id=latest('merge').id
      dialog(action==='open'?'What is still open?':'What changed your mind?','<p class="intent">Stored locally, outside the run. Private text stays out of check cards and agent tools.</p><input id="note" maxlength="600" placeholder="Your reason"><button class="primary" id="saveNote">Save</button>')
      $('saveNote').onclick=()=>{const text=$('note').value.trim();if(text){$('modal').close();sync('note',{action,text,id})}}
      break
    }
    case 'try':trial=!trial;render();break
    case 'run':sync('run');break
    case 'compare':sync('compare');break
    case 'test':sync('trial',values);break
    case 'reset':values=[2,4,6,7];render();break
    case 'copy':copy(handoff());break
    case 'basis':detail(latest('merge'));break
    case 'previous':detail(latest('previous'));break
  }
}
$('review').onclick=()=>{tab='review';if(s)render()}
$('history').onclick=()=>{tab='history';if(s)render()}
$('reload').onclick=()=>sync()
$('close').onclick=()=>$('modal').close()
$('connect').onclick=async()=>{
  try{
    const response=await fetch('/connection',{method:'POST',headers:headers()})
    const data=await response.json()
    if(!response.ok)throw Error(data.error)
    const config=JSON.stringify(data,null,2)
    dialog('Connect an agent','<p class="intent">Use this local stdio MCP configuration to expose the same reviewed check. In T3 Code, open Settings → Tools and add the command and arguments below.</p><pre>'+esc(config)+'</pre><div class="actions"><button class="primary" id="copycfg">Copy configuration</button></div><pre>berm_list    Discover the reviewed check\nberm_run     Run by name\nberm_inspect Compare current inputs</pre><p class="hint">Paths stay local unless shared. Tool results may enter your model provider’s context.</p>')
    $('copycfg').onclick=async()=>{try{await navigator.clipboard.writeText(config);$('copycfg').textContent='Copied'}catch{$('copycfg').textContent='Select the configuration above'}}
  }catch(e){notify(e.message)}
}
$('export').onclick=()=>{
  if(!s)return
  if(!s.example&&!confirm('Export local diagnostics and Git identifiers? Review the file before sharing.'))return
  const url=URL.createObjectURL(new Blob([JSON.stringify({...s,reviews:undefined},null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='berm-evidence.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
sync()
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync('state',null,true)})
setInterval(()=>{if(!document.hidden&&!$('modal').open)sync('state',null,true)},15000)
