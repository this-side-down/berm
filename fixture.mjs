import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const home=dirname(fileURLToPath(import.meta.url))
const cwd=mkdtempSync(join(process.argv[2],'fixture-'))
console.log(cwd)
const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,GIT_CONFIG_NOSYSTEM:'1',
 GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null',GIT_AUTHOR_NAME:'Fixture',
 GIT_AUTHOR_EMAIL:'fixture@example.invalid',GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid'}
function call(bin,args,expected=0,dir=cwd) {
  const p=spawnSync(bin,args,{cwd:dir,env,encoding:'utf8',timeout:20000})
  assert.equal(p.status,expected,p.error?.message||p.stderr||p.stdout)
  return p.stdout.trim()
}
const git=(...a)=>call('git',a)
const put=(file,value)=>writeFileSync(join(cwd,file+'.json'),JSON.stringify(value)+'\n')
const save=msg=>{git('add','--all');git('commit','-qm',msg)}
git('init','-q','-b','main')
put('delays',[2,4,8]);put('budget',30);save('Original')
git('branch','original')
git('switch','-qc','four-retries')
put('delays',[2,4,8,12]);save('Add retry')
git('switch','-q','main');put('budget',20);save('Lower budget')
git('switch','-q','four-retries')
