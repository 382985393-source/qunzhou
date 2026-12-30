import {test} from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,readFileSync,writeFileSync,mkdtempSync,mkdirSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {inflateRawSync,crc32} from 'node:zlib'
import {setTimeout as wait} from 'node:timers/promises'
import {testDirectory} from './support.ts'
import {Workbench} from '../src/workbench.ts'
import {id,type Batch} from '../src/store.ts'
import {busy} from '../src/flow.ts'
import {usage} from '../src/meter.ts'
import {digest,HistoryZip} from '../src/history-zip.ts'
import {inventory} from '../src/storage.ts'
import {message} from '../src/locale.ts'

const tmp=()=>mkdtempSync(join(testDirectory(),'history-'))
function fixture(){
  const w=new Workbench(tmp(),async()=>{throw Error('No live tools in tests')})
  const project=id(),root=join(w.home,'PRIVATE-ROOT')
  const p={id:project,head:'a'.repeat(40),branch:'main',root,name:'Sample'}
  w.state.projects.push(p)
  const b:Batch={id:id(),head:p.head,branch:'main',project,created:Date.now(),test:'node',limit:1,events:[],
    goal:'Checkout <script>example</script>',controlKey:id(),tasks:[{text:'Check',engine:'codex',stage:'failed',
      attempt:1,after:[],history:[],message:'raw diagnostic marker',notes:['private note'],feedback:'internal feedback'}]}
  w.state.batches.push(b)
  w.store.save()
  const options=()=>({project,selection:w.archives.catalog(project).groups,patches:false,pictures:false,hide:true,notes:false})
  const preview=()=>w.archives.preview(project,options(),true)
  return {w,b,p,project,options,preview}
}
function unpack(zip:Buffer){
  const contents=new Map<string,Buffer>()
  let off=0
  while(zip.readUInt32LE(off)===0x04034b50){
    const size=zip.readUInt32LE(off+18),len=zip.readUInt16LE(off+26)
    const name=zip.subarray(off+30,off+30+len).toString()
    const pos=off+30+len
    const data=zip.subarray(pos,pos+size)
    const raw=zip.readUInt16LE(off+8)===8?inflateRawSync(data):data
    assert.equal(raw.length,zip.readUInt32LE(off+22))
    assert.equal(crc32(raw),zip.readUInt32LE(off+14))
    contents.set(name,raw)
    off=pos+size
  }
  assert.equal(zip.readUInt32LE(off),0x02014b50)
  assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50)
  assert.equal(zip.readUInt16LE(zip.length-12),contents.size)
  return contents
}
test('preview is read only, explicit save is idempotent and reports contain only selected data',async()=>{
  const {w,b,p,project,preview}=fixture()
  try{
    const info=await preview()
    const path=join(w.archives.catalog(project).folder,info.name)
    assert.equal(existsSync(path),false)
    assert.equal(b.archived,undefined)
    assert.throws(()=>w.archives.save(project,info))
    const args={...info,confirm:true}
    const saved=w.archives.save(project,args)
    assert.equal(b.archived,true)
    assert.deepEqual(saved,w.archives.save(project,args))
    assert.equal(w.state.archives?.length,1)
    const zip=readFileSync(path)
    assert.equal(digest(zip),info.sha)
    const files=unpack(zip)
    assert.equal(files.size,3)
    assert.match(files.get('index.html')!.toString(),/&lt;script&gt;/)
    assert.doesNotMatch(files.get('index.html')!.toString(),/<script>/)
    assert.doesNotMatch(files.get('manifest.json')!.toString(),/raw diagnostic|internal feedback|private note|PRIVATE-ROOT|controlKey/)
    assert.equal((await inventory(w.home,w.state)).sizes[p.id].archives.bytes,zip.length)
    assert.equal(w.archives.inspect(project,args,false).verified,true)
  }finally{w.store.db.close()}
  const reopened=new Workbench(w.home)
  try{
    const p=reopened.archives.catalog(project).packs[0]
    assert.equal(p.restorable,1)
    assert.equal(reopened.archives.inspect(project,{...p,count:1,confirm:true},true).count,1)
    assert.equal(reopened.batch(b.id).archived,false)
    assert.equal(reopened.state.batches.length,1)
    assert.equal(reopened.state.plans,undefined)
    assert.throws(()=>reopened.archives.inspect(project,{...p,count:1,confirm:true},true))
  }finally{reopened.store.db.close()}
})
test('stale notes, mixed projects, duplicate and busy groups cannot be archived',async()=>{
  const {w,b,project,options,preview}=fixture()
  try{
    const info=await preview()
    const choice=options()
    await assert.rejects(w.archives.preview(id(),choice,false))
    await assert.rejects(w.archives.preview(project,{...choice,selection:[...choice.selection,...choice.selection]},false))
    b.tasks[0].notes.push('later')
    assert.throws(()=>w.archives.save(project,{...info,confirm:true}),/预览/)
    await assert.rejects(w.archives.preview(project,choice,false),/预览/)
    w.pending.add('preview-'+b.id)
    await assert.rejects(preview())
    w.pending.clear()
    b.tasks[0].stage='queued'
    await assert.rejects(preview())
    assert.equal(existsSync(w.archives.catalog(project).folder),false)
    assert.ok(!b.archived)
  }finally{w.store.db.close()}
})
test('selective restore never unhides a prior archive or a later manual change',async()=>{
  const {w,b,project,preview}=fixture()
  try{
    const old={...structuredClone(b),id:id(),archived:true}
    w.state.batches.push(old)
    const p=await preview()
    assert.equal(p.moved,1)
    w.archives.save(project,{...p,confirm:true})
    for(const archived of [false,true]){
      const changeKey=w.view.batches.find(x=>x.id===b.id)!.changeKey
      await w.action('archive',{id:b.id,changeKey,archived})
    }
    assert.throws(()=>w.archives.inspect(project,{...p,confirm:true,count:1},true))
    assert.ok(b.archived&&old.archived)
    assert.equal(w.archives.catalog(project).packs[0].restorable,0)
  }finally{w.store.db.close()}
})
test('failed writes preserve visibility, corrupt archives block bulk restore',async()=>{
  const {w,b,project,preview}=fixture()
  try{
    const p=await preview(),args={...p,confirm:true}
    const save=w.store.save.bind(w.store)
    w.store.save=()=>{throw Error('storage failure')}
    assert.throws(()=>w.archives.save(project,args),/未登记/)
    assert.ok(!b.archived&&!w.state.archives)
    w.store.save=save
    w.archives.save(project,args)
    const path=join(w.archives.catalog(project).folder,p.name)
    const zip=readFileSync(path)
    zip[0]^=1
    writeFileSync(path,zip)
    assert.throws(()=>w.archives.inspect(project,args,false),/完整性/)
    assert.throws(()=>w.archives.inspect(project,{...args,count:1},true))
    assert.ok(b.archived)
  }finally{w.store.db.close()}
})
test('archive writer rejects linked directories, missing images and unsafe names',async()=>{
  const {w,b,project,preview,options}=fixture()
  try{
    const p=await preview(),other=tmp()
    symlinkSync(other,join(w.home,'archives'),process.platform==='win32'?'junction':'dir')
    assert.throws(()=>w.archives.save(project,{...p,confirm:true}))
    assert.equal(existsSync(join(other,project)),false)
    b.candidate={key:id(),stage:'ready',selected:[0],preview:{path:'index.html',selector:'',at:1,key:id(),frames:[]}}
    await assert.rejects(w.archives.preview(project,{...options(),pictures:true},true),/截图/)
    assert.throws(()=>new HistoryZip().add('../go.txt','bad'))
    assert.ok(!b.archived)
  }finally{w.store.db.close()}
})
test('tool returning without edits is counted, never auto-retried or sent for review',async t=>{
  const w=new Workbench(tmp(),async(_engine,_cwd,_prompt,_signal,plan)=>plan?
    '{"tasks":[{"text":"Fix coupon","after":[]}]}':'raw response, no edits')
  try{
    if(!w.tools.codex||!w.tools.claude)return t.skip('Local launchers unavailable')
    const result=await w.action('pilot',{confirm:true}) as {id:string}
    const p=w.project(result.id)
    const run=await w.start({project:p.id,head:p.head,nonce:randomUUID(),test:'node',confirm:true,engine:'codex',
      goal:'Fix coupon',command:{max:1,confirm:true,repair:true,cross:false}},true)
    const b=w.batch(run.id)
    for(let n=0;n<600&&(busy(b)||w.controllers.size);n++)await wait(40)
    const m=usage(w.state,p.id)
    assert.equal(b.tasks[0].stage,'failed')
    assert.equal(b.candidate,undefined)
    assert.deepEqual([m.today.runs,m.today.failed,m.today.unchanged,m.today.repair,m.remaining],[2,1,1,0,1])
    assert.match(message(b.tasks[0].message!,true),/no new changes/)
    assert.doesNotMatch(JSON.stringify(w.view),/raw response/)
  }finally{w.store.db.close()}
})
