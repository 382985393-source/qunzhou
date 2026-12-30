import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,symlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {Workbench} from '../src/workbench.ts'
import {busy} from '../src/flow.ts'
import {git} from '../src/git.ts'
import {seed,example} from '../src/lab.ts'
import {Inbox} from '../src/inbox.ts'
import {inventory} from '../src/storage.ts'
import {usage,allowance,localDay,metered,setBudget} from '../src/meter.ts'
import {previewEnabled,captureSite} from '../src/preview.ts'
import {interaction,passedInteraction} from '../src/interaction.ts'
import {testDirectory} from './support.ts'
import {serve} from '../src/server.ts'
import type {ask} from '../src/process.ts'

const home=()=>mkdtempSync(join(testDirectory(),'ops-'))
async function setup(invoke:typeof ask=async()=>{throw Error('unplanned call')}){
  const dir=home(),w=new Workbench(dir,invoke)
  const root=join(dir,'user-repo')
  await seed(root)
  const p=await w.add(root)
  return {w,p,dir,x:{project:p.id,head:p.head,goal:'Fix the total',test:'node',confirm:true,
    engine:'codex',nonce:randomUUID()}}
}
async function idle(w:Workbench,id:string){
  for(let i=0;i<1000;i++){
    const b=w.batch(id)
    if(!busy(b)&&!w.controllers.size)return b
    await wait(35)
  }
  assert.fail('group still busy')
}
const limit=(w:Workbench,project:string,n:number|null)=>setBudget(w.store,project,
  {limit:n,key:usage(w.state,project).key,confirm:true})
const plan='{"tasks":[{"text":"Check the price"}]}'
const task=[{text:'Check the price',engine:'codex',after:[]}]

test('the last launch is atomic across concurrent requests and stays spent after restart',async()=>{
  let calls=0,release!:()=>void
  const gate=new Promise<void>(resolve=>release=resolve)
  const {w,p,dir}=await setup(async()=>{calls++;await gate;return 'ok'})
  limit(w,p.id,1)
  const run=()=>metered(w.store,w.invoke,p.id,'work',undefined,undefined,'codex',dir,'no live tool',new AbortController().signal)
  const first=run()
  await assert.rejects(run(),/预算/)
  assert.equal(calls,1)
  assert.equal(usage(w.state,p.id).today.running,1)
  release();await first
  assert.equal(usage(w.state,p.id).remaining,0)
  assert.doesNotThrow(()=>allowance(w.state,p.id,1,'2001-01-01'))
  assert.equal(localDay(new Date(2026,0,1,0,0)),'2026-01-01')
  w.store.db.close()
  const reopened=new Workbench(dir)
  try{
    assert.equal(usage(reopened.state,p.id).all.runs,1)
    assert.throws(()=>allowance(reopened.state,p.id,1),/预算/)
  }finally{reopened.store.db.close()}
})

test('a stale budget edit, invalid value or failed database write cannot launch or change the cap',async()=>{
  let calls=0
  const {w,p,dir}=await setup(async()=>{calls++;return plan})
  try{
    const x={project:p.id,confirm:true,key:'',limit:2}
    await w.action('budget',x)
    await assert.rejects(w.action('budget',{...x,limit:null}))
    for(const value of [-1,0.1,10001,undefined,'3',false])
      await assert.rejects(w.action('budget',{...x,key:usage(w.state,p.id).key,limit:value}))
    const before=usage(w.state,p.id)
    w.store.save=()=>{throw Error('write error')}
    assert.throws(()=>limit(w,p.id,null),/write/)
    await assert.rejects(metered(w.store,w.invoke,p.id,'plan',undefined,undefined,'codex',dir,'never sent',new AbortController().signal))
    assert.deepEqual(usage(w.state,p.id),before)
    assert.equal(calls,0)
  }finally{w.store.db.close()}
})

test('manual planning failures and resumed plans are metered, discarded output stays private',async()=>{
  let calls=0
  const {w,p,x}=await setup(async()=>{if(!calls++)throw Error('private tool output');return plan})
  try{
    limit(w,p.id,1)
    await assert.rejects(w.manualPlan(x,false))
    await assert.rejects(w.manualPlan({...x,nonce:randomUUID()},false),/预算/)
    assert.equal(usage(w.state,p.id).today.failed,1)
    assert.equal(w.state.batches.length,0)
    limit(w,p.id,2)
    const next={...x,nonce:randomUUID()}
    await w.manualPlan(next,true)
    await w.manualPlan(next,true)
    assert.equal(usage(w.state,p.id).today.plan,2)
    assert.equal(calls,2)
    assert.doesNotMatch(JSON.stringify(w.view),/private tool output|entries/)
  }finally{w.store.db.close()}
})

test('invalid planning output counts as a failed attempt without persisting raw prose',async()=>{
  const {w,p,x}=await setup(async()=>'malformed private response')
  try{
    await assert.rejects(w.manualPlan(x,true))
    assert.equal(usage(w.state,p.id).today.failed,1)
    assert.ok(!JSON.stringify(w.state).includes('malformed private response'))
  }finally{w.store.db.close()}
})

test('interrupted launches consume the cap and never silently replay',async()=>{
  const {w,dir,p}=await setup()
  limit(w,p.id,1)
  w.state.meters![p.id].entries.push({day:localDay(),at:Date.now(),ms:0,engine:'claude',purpose:'work',status:'running'})
  w.store.save();w.store.db.close()
  const next=new Workbench(dir)
  try{
    const u=usage(next.state,p.id)
    assert.equal(u.remaining,0)
    assert.equal(u.claude.interrupted,1)
    assert.equal(u.today.running,0)
    assert.equal(next.controllers.size,0)
  }finally{next.store.db.close()}
})

test('a three-call trial uses local Git, a simulated reviewer and stops before delivery',async t=>{
  const w=new Workbench(home(),async(engine,cwd,_prompt,_signal,readOnly)=>{
    if(readOnly)return engine==='claude'?'{"findings":[]}':plan
    example(cwd,'checkout',0,1,true)
    return ''
  })
  try{
    if(!w.tools.codex||!w.tools.claude)return t.skip('Local launchers unavailable')
    await assert.rejects(w.action('pilot',{}))
    const p=w.project((await w.action('pilot',{confirm:true}) as {id:string}).id)
    const x={nonce:randomUUID(),engine:'codex',project:p.id,goal:'Fix shipping',test:'node',head:p.head,confirm:true,
      command:{confirm:true,repair:false,cross:true,max:1}}
    assert.equal(usage(w.state,p.id).limit,3)
    await assert.rejects(w.start({...x,command:{...x.command,repair:true}}),/预算/)
    assert.equal(w.state.plans?.length||0,0)
    const b=await idle(w,(await w.start(x,true)).id)
    const m=usage(w.state,p.id)
    assert.deepEqual([m.today.plan,m.today.work,m.today.review,m.today.repair,m.remaining],[1,1,1,0,0])
    assert.equal(b.candidate?.review?.status,'clear')
    assert.ok(!b.candidate?.branch)
    assert.equal(b.command?.calls,3)
    await assert.rejects(w.start({...x,nonce:randomUUID()}),/预算/)
    assert.equal(usage(w.state,p.id).today.runs,3)
    const size=await inventory(w.home,w.state)
    assert.equal(size.groups[b.id].bytes,size.sizes[p.id].plans.bytes+size.sizes[p.id].runs.bytes)
    assert.ok(size.sizes[p.id].examples.files>0&&size.sizes[p.id].plans.files>0&&size.sizes[p.id].runs.files>0)
  }finally{w.store.db.close()}
})

test('suggestions respect health, load and cap, never launch a tool or change input',async()=>{
  const {w,p,x}=await setup()
  try{
    w.tools.codex=w.tools.claude=true
    const items=['Fix SQL backend','Translate the README','Refine','Check']
    const choose=async()=>((await w.action('recommend',{...x,items})) as {choices:{engine:string}[]}).choices.map(c=>c.engine)
    assert.deepEqual(await choose(),['codex','claude','codex','claude'])
    w.checked.codex='signIn'
    assert.deepEqual(await choose(),Array(4).fill('claude'))
    w.checked.claude='incompatible'
    await assert.rejects(choose())
    w.checked={}
    limit(w,p.id,3)
    await assert.rejects(choose(),/预算/)
    assert.equal(usage(w.state,p.id).today.runs,0)
    assert.equal(items[0],'Fix SQL backend')
  }finally{w.store.db.close()}
})

test('storage scan counts local files once, skips links and never enumerates source trees',async()=>{
  const {w,p,dir}=await setup()
  try{
    const path=join(dir,'proofs','unassigned')
    mkdirSync(path,{recursive:true})
    writeFileSync(join(path,'item.png'),'12345')
    symlinkSync(p.root,join(path,'other'),process.platform==='win32'?'junction':'dir')
    const snapshot=JSON.stringify(w.state)
    const stats=await inventory(dir,w.state)
    assert.equal(stats.shared.screens.bytes,5)
    assert.equal(stats.sizes[p.id].examples.bytes,0)
    assert.ok(stats.database.bytes>0&&stats.skipped>=1)
    assert.ok(!stats.truncated)
    assert.equal(JSON.stringify(w.state),snapshot)
    assert.doesNotMatch(JSON.stringify(stats),/user-repo|item.png|other/)
  }finally{w.store.db.close()}
})

test('paired phone retries only a matching failed version once, with fresh consent and shared allowance',async t=>{
  let launches=0
  const {w,p,x}=await setup(async(_engine,cwd)=>{
    launches++
    if(launches===1)throw Error('mock failure')
    example(cwd,'checkout',0,1,true)
    return ''
  })
  try{
    if(!w.tools.codex)return t.skip('Codex launcher discovery unavailable')
    const b=await idle(w,(await w.start({...x,items:task})).id)
    const box=new Inbox(w),opts={project:p.id,engine:'codex',confirm:true,control:true,direct:true,revise:true}
    const pair=(extra:Record<string,unknown>={})=>box.exchange(box.configure('pair',{...opts,...extra}).code!).session
    const request={id:b.id,index:0,attempt:1,reviseKey:b.controlKey,confirm:true}
    assert.throws(()=>pair({direct:false}))
    assert.throws(()=>pair({control:false}))
    const read=pair({revise:false})
    await assert.rejects(box.mobile('revise',request,read))
    const session=pair()
    const view=await box.mobile('view',{},session) as any
    assert.equal(view.batches[0].tasks[0].reviseKey,b.controlKey)
    assert.equal(view.name,p.name)
    assert.equal(view.root,undefined)
    assert.ok(!JSON.stringify(view).includes(JSON.stringify(p.root)))
    assert.doesNotMatch(JSON.stringify(view),/entries|mock failure|private tool/)
    await assert.rejects(box.mobile('revise',{...request,attempt:2},session))
    await assert.rejects(box.mobile('revise',{...request,confirm:false},session))
    limit(w,p.id,1)
    await assert.rejects(box.mobile('revise',request,session),/预算/)
    assert.equal(box.paired!.remaining,5)
    limit(w,p.id,2)
    const stale=box.mobile('revise',request,session)
    box.configure('unlink',{})
    await assert.rejects(stale)
    const approved=pair()
    const sent=box.mobile('revise',{...request,engine:'claude',auto:true},approved)
    await assert.rejects(box.mobile('revise',request,approved))
    await sent
    await idle(w,b.id)
    assert.equal(launches,2)
    assert.equal(b.tasks[0].engine,'codex')
    assert.equal(b.tasks[0].attempt,2)
    assert.equal(b.tasks[0].stage,'ready')
    assert.equal(box.paired!.remaining,4)
    await assert.rejects(box.mobile('revise',request,approved))
    assert.equal(usage(w.state,p.id).today.repair,1)
    assert.ok(!b.candidate)
  }finally{w.store.db.close()}
})

test('multi-step checks verify an error, correction, reload and declared local page navigation',async t=>{
  if(!previewEnabled())return t.skip('Optional browser unavailable')
  const dir=home()
  await seed(dir)
  writeFileSync(join(dir,'page.html'),`<input id="code"><button id="go" onclick="const out=document.querySelector('output');out.hidden=false;out.textContent=document.querySelector('input').value==='QZ-TEST'?'valid code':'bad code'">Next</button>
    <output hidden></output><a href="next.html">Continue</a>`)
  writeFileSync(join(dir,'next.html'),'<h1>Summary</h1>')
  await git(dir,['add','.']);await git(dir,['commit','-m','form'])
  const sha=await git(dir,['rev-parse','HEAD'])
  const first={confirm:true,field:'#code',result:'output',expected:'bad code',value:'invalid',reload:false}
  const again={...first,button:'#go',value:'test',expected:'valid code'}
  const next={field:'',button:'a',page:'next.html',result:'h1',expected:'Summary',reload:true}
  assert.throws(()=>interaction({...first,more:Array(5).fill(again)},'#go'))
  for(const page of ['https://other.invalid','/absolute.html','../other.html','data:text/html','query.html?no'])
    assert.throws(()=>interaction({...first,more:[{...next,page}]},'#go'))
  const proof=await captureSite(dir,home(),sha,sha,'page.html','#go',{...first,more:[again,next]})
  assert.deepEqual(proof.frames.map(f=>f.steps),Array(4).fill(['pass','pass','pass']))
  assert.ok(passedInteraction(proof))
  proof.frames[3].steps!.pop()
  assert.equal(passedInteraction(proof),false)
})

test('meter limits and storage are desktop only and localized, with stale tab protection',async()=>{
  const app=await serve(home(),0,0)
  try{
    const root=home();await seed(root)
    const p=await app.w.add(root)
    const send=async(origin:string,op:string,x:unknown,session='',lang='en')=>fetch(origin+'/api/'+op,{method:'POST',
      headers:{'X-Qunzhou':'1',Origin:origin,'Content-Type':'application/json','X-Device':session,'X-QZ-Lang':lang},body:JSON.stringify(x)})
    const result=await (await send(app.origin,'pair',{project:p.id,engine:'codex'})).json() as any
    const u=new URL(result.link)
    const device=await (await send(u.origin,'exchange',{code:u.hash.slice(1)})).json() as any
    const x={project:p.id,limit:0,key:'',confirm:true}
    for(const op of ['budget','inventory','pilot','recommend','packs','packPreview','packSave','packVerify','packRestore'])assert.equal((await send(u.origin,op,x,device.session)).status,400)
    assert.equal((await send(app.origin,'budget',x)).status,200)
    for(const lang of ['en','zh']){
      const result=await send(app.origin,'budget',{...x,limit:null},'',lang)
      assert.equal(result.status,400)
      const data=await result.json() as any
      assert.deepEqual(Object.keys(data),['error'])
      assert.equal(/[\u4e00-\u9fff]/.test(data.error),lang==='zh')
    }
    assert.equal(usage(app.w.state,p.id).remaining,0)
  }finally{await app.close()}
})
