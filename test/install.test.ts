import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {createServer} from 'node:net'
import {bundle} from '../desktop/bundle.mjs'
import {install,offline,shortcuts} from '../desktop/install.mjs'
import {testDirectory} from './support.ts'

const win=process.platform==='win32'
test('Windows installs and updates offline with a stable data folder, bilingual entries and tamper checks',{skip:!win},()=>{
  const dir=mkdtempSync(join(testDirectory(),'windows-'))
  const source=join(dir,'distribution'),root=join(dir,'用户 文件 & Qunzhou'),desktop=join(dir,'Shortcuts')
  bundle(source)
  const release=JSON.parse(readFileSync(join(source,'package.json'),'utf8')).version
  assert.ok(!readdirSync(source).includes('preview.local'))
  assert.throws(()=>install(source,process.env.SystemRoot),/folder/)
  mkdirSync(desktop)
  writeFileSync(join(desktop,'other.txt'),'keep')
  assert.throws(()=>install(source,desktop),/folder/)
  assert.equal(install(source,root).status,'installed')
  assert.equal(install(source,root).status,'current')
  const record=join(root,'data','preserve.txt')
  writeFileSync(record,'saved')
  assert.equal(shortcuts(root,desktop),true)
  assert.equal(shortcuts(root,desktop),true)
  assert.deepEqual(readdirSync(desktop).sort(),['Qunzhou (English).lnk','other.txt','群舟.lnk'].sort())
  const other=join(dir,'update')
  bundle(other)
  // Only the synthetic installer fixture advances the version.
  const pkg=join(other,'package.json'),manifest=join(other,'manifest.json')
  const version='99.0.1'
  const meta=JSON.parse(readFileSync(manifest,'utf8'))
  const content=JSON.parse(readFileSync(pkg,'utf8'))
  content.version=meta.version=version
  writeFileSync(pkg,JSON.stringify(content))
  assert.throws(()=>install(other,root),/invalid/)
  assert.equal(JSON.parse(readFileSync(join(root,'current.json'),'utf8')).version,release)
  meta.files['package.json']=createHash('sha256').update(readFileSync(pkg)).digest('hex')
  writeFileSync(manifest,JSON.stringify(meta))
  assert.equal(install(other,root).status,'updated')
  assert.equal(readFileSync(record,'utf8'),'saved')
  assert.throws(()=>install(source,root),/older/)
  assert.equal(JSON.parse(readFileSync(join(root,'current.json'),'utf8')).previous,release)
  assert.equal(JSON.parse(readFileSync(join(root,'releases',release,'package.json'),'utf8')).version,release)
  for(const lang of ['zh','en']){
    const r=spawnSync(process.execPath,['launch.mjs',lang,'--check'],{cwd:root,encoding:'utf8',windowsHide:true})
    assert.equal(r.status,0)
    assert.equal(r.stdout.trim(),(lang==='en'?'Qunzhou':'群舟')+' '+version+' '+lang)
  }
  writeFileSync(join(root,'releases',version,'web','app.js'),'changed fixture')
  assert.throws(()=>install(other,root))
  assert.equal(readFileSync(record,'utf8'),'saved')
})
test('running local instance prevents switching packages',async t=>{
  const server=createServer()
  await new Promise<void>(done=>server.listen(0,'127.0.0.1',done))
  t.after(()=>server.close())
  const addr=server.address()
  assert.ok(addr&&typeof addr==='object')
  let ran=false
  await assert.rejects(offline(()=>{ran=true},addr.port),/busy/)
  assert.equal(ran,false)
  assert.equal(await offline(()=>true,0),true)
})
