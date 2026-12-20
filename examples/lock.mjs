import {readFileSync} from 'node:fs'
const read=file=>JSON.parse(readFileSync(file,'utf8'))
try{
  const pkg=read('package.json'), root=read('package-lock.json').packages?.['']
  if(!root)throw Error('Requires a modern npm lock with a root packages entry')
  const mismatches=[]
  for(const field of ['dependencies','devDependencies','optionalDependencies','peerDependencies']){
    const expected=pkg[field]??{},actual=root[field]??{}
    for(const key of new Set([...Object.keys(expected),...Object.keys(actual)])){
      if(expected[key]!==actual[key])mismatches.push(field+'.'+key)
    }
  }
  if(mismatches.length){
    console.log('Declaration mismatch in '+mismatches.slice(0,10).join(', ')+'. Review the change and regenerate the lockfile if intended.')
    process.exitCode=1
  }else console.log('Direct dependency declarations match. Transitive resolution and installation were not tested.')
}catch(e){console.error(e.message);process.exitCode=2}
