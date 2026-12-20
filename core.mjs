import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,rmSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
const home = dirname(fileURLToPath(import.meta.url))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const env = {PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,GIT_CONFIG_NOSYSTEM:'1',
  GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}
const opts = {env,timeout:10000,maxBuffer:65536}
export function git(...args) {
  const p = spawnSync('git', ['--no-replace-objects','-c','core.fsmonitor=false',...args], opts)
  if (p.status!==0) {
    if (args[0]==='merge-tree' && p.status===1) throw Error('merge conflict')
    throw Error(p.error?.message || p.stderr.toString().slice(0,500) || 'git error')
  }
  return p.stdout
}
const str = (...args) => git(...args).toString().trim()
const commit = ref => str('rev-parse','--verify','--end-of-options',ref+'^{commit}')
function blobId(tree, path) {
  const p = spawnSync('git', ['--no-replace-objects','-c','core.fsmonitor=false','rev-parse','--verify','--quiet',tree+':'+path], opts)
  return p.status===0 ? p.stdout.toString().trim() : null
}
export function materializeTree(tree, destDir) {
  // A Git archive may silently omit files via export-ignore. Refuse differences.
  const listing=spawnSync('git',['--no-replace-objects','ls-tree','-rz',tree],{env,timeout:30000,maxBuffer:32*1024*1024})
  if(listing.status!==0)throw Error('Cannot inspect tree')
  const blobs=listing.stdout.toString().split('\0').filter(Boolean).map(entry=>{
    const match=/^100(?:644|755) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(entry)
    if(!match)throw Error('Unsupported symlink or submodule in workspace')
    return match.slice(1)
  })
  const tarPath = join(destDir, '.berm-archive.tar')
  try {
    const arch = spawnSync('git', ['--no-replace-objects','-c','core.fsmonitor=false','archive','--format=tar','--output='+tarPath,tree], {env,timeout:60000})
    if (arch.status!==0) throw Error(arch.error?.message || arch.stderr?.toString().slice(0,500) || 'git archive failed')
    const ex = spawnSync('tar', ['-xf', tarPath, '-C', destDir], {env,timeout:60000})
    if (ex.status!==0) throw Error(ex.error?.message || ex.stderr?.toString().slice(0,500) || 'tar extract failed')
    for(const [oid,path] of blobs){
      const bytes=readFileSync(join(destDir,path))
      const actual=createHash(oid.length===40?'sha1':'sha256').update('blob '+bytes.length+'\0').update(bytes).digest('hex')
      if(actual!==oid)throw Error('Archive content differs from Git tree: '+path)
    }
  } finally {
    rmSync(tarPath, {force:true})
  }
}
export function basis(name,ref,config,headRef='HEAD') {
  const recipe = config || JSON.parse(readFileSync(join(home,'checks.json'),'utf8'))[name]
  const mode = recipe?.mode || 'blobs'
  if (!recipe || (mode==='blobs' && !recipe.test) || (mode==='workspace' && !Array.isArray(recipe.steps))) throw Error('unknown check')
  if (str('status','--porcelain','--untracked-files=normal')) throw Error('dirty checkout: commit changes first')
  const head=commit(headRef), base=ref?commit(ref):null
  if (base) str('merge-base',base,head)
  const tree=base?str('merge-tree','--write-tree',base,head):str('rev-parse',head+'^{tree}')
  const coreHash=digest(readFileSync(fileURLToPath(import.meta.url)))
  const runtime=[process.version,process.platform,process.arch,str('--version')]
  if (mode==='workspace') {
    const watchPaths=Array.isArray(recipe.watchPaths)?recipe.watchPaths:[]
    const baseTree=base?str('rev-parse',base+'^{tree}'):null
    const watched=watchPaths.map(path=>[path,blobId(tree,path)])
    const criteriaChanged=baseTree?watchPaths.filter((path,i)=>watched[i][1]!==blobId(baseTree,path)):[]
    const identity={name,mode:'workspace',head,base,tree,watched,
      recipe:digest(JSON.stringify([recipe,coreHash])),runtime}
    return {identity,mode:'workspace',steps:recipe.steps,criteriaChanged,intent:recipe.intent}
  }
  const test=readFileSync(config?recipe.test:join(home,recipe.test))
  const files=recipe.inputs.map(path=>[path,git('cat-file','blob',tree+':'+path)])
  const identity={name,head,base,tree,inputs:files.map(([path,data])=>[path,digest(data)]),
    recipe:digest(JSON.stringify([{...recipe,test:'trusted-test'},digest(test),coreHash])),
    runtime}
  return {identity,mode:'blobs',test,files,criteriaChanged:[],intent:recipe.intent}
}
