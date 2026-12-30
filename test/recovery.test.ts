import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {setTimeout as wait} from 'node:timers/promises'
import {Workbench} from '../src/workbench.ts'
import {testDirectory} from './support.ts'
import {locate} from '../src/process.ts'
import {seed} from '../src/lab.ts'
import {busy} from '../src/flow.ts'
import {previewEnabled,captureSite} from '../src/preview.ts'
import {acceptanceDone} from '../src/decisions.ts'
import {git} from '../src/git.ts'
import type {ask} from '../src/process.ts'
import type {Batch} from '../src/store.ts'
import {passedInteraction} from '../src/interaction.ts'

const home=()=>mkdtempSync(join(testDirectory(),'resume-'))
const current=(w:Workbench,b:Batch)=>w.view.batches.find(item=>item.id===b.id)!.changeKey
const ref=(w:Workbench,b:Batch)=>({id:b.id,key:b.candidate?.key,sha:b.candidate?.rev?.sha,
  confirm:true,evidenceKey:b.candidate?.evidenceKey,changeKey:current(w,b),preview:b.candidate?.preview?.key})
async function idle(w:Workbench,id:string){
  for(let i=0;i<800;i++){
    if(!busy(w.batch(id))&&!w.controllers.size)return w.batch(id)
    await wait(40)
  }
  assert.fail('Group still active')
}
const output='{"tasks":[{"text":"fix totals","after":[]}]}'
async function setup(invoke:typeof ask){
  const dir=home()
  const w=new Workbench(dir,invoke)
  const path=join(dir,'repo')
  await seed(path)
  const p=await w.add(path)
  w.tools.codex=true
  return {w,dir,x:{project:p.id,head:p.head,goal:'Check total',criteria:'One sale',nonce:randomUUID(),
    engine:'codex',test:'node',confirm:true,command:{max:2,cross:false,repair:true,confirm:true}}}
}

test('a read-only plan survives dropped responses, deduplicates and reopens without fresh consent',async()=>{
  let calls=0
  const {w,x}=await setup(async()=>{calls++;return output})
  try{
    const args={...x,command:undefined}
    const plan=await w.manualPlan(args,false)
    assert.deepEqual(await w.manualPlan(args,false),plan)
    const key=w.view.recovery[0].key
    const draft=w.openPlan({key})
    assert.deepEqual(draft.items,plan.items)
    assert.equal(draft.nonce,plan.nonce)
    assert.ok(!('confirm' in draft))
    assert.equal(w.state.batches.length,0)
    assert.equal(calls,1)
    await assert.rejects(w.manualPlan({...args,goal:'other'},false))
    await assert.rejects(w.start({...x,nonce:args.nonce}))
    assert.doesNotMatch(JSON.stringify(w.view),new RegExp(x.nonce+'|'+w.state.plans![0].signature))
  }finally{w.store.db.close()}
})

test('planning is durable before an answer, restart does not replay and a stale stop is refused',async()=>{
  let calls=0,open!:()=>void,release!:()=>void
  const entered=new Promise<void>(r=>open=r),done=new Promise<void>(r=>release=r)
  const {w,x,dir}=await setup(async()=>{calls++;open();await done;throw Error('private diagnostic')})
  const run=w.start(x).catch(()=>{})
  try{
    await entered
    const {key,ceiling}=w.view.recovery[0]
    assert.equal(ceiling,5)
    assert.deepEqual(await w.action('receipt',x),{key,status:'planning'})
    await assert.rejects(w.action('stopPlan',{project:x.project,nonce:randomUUID()}))
    assert.equal(w.controllers.get('plan-'+x.project)!.signal.aborted,false)
    await assert.rejects(w.start(x))
    await assert.rejects(w.start({...x,nonce:randomUUID()}))
    const duplicate=home()
    const db=new DatabaseSync(join(dir,'local.sqlite'),{readOnly:true})
    const data=String(db.prepare('SELECT data FROM state').get()!.data)
    db.close()
    const copy=new DatabaseSync(join(duplicate,'local.sqlite'))
    copy.exec('CREATE TABLE state(id INTEGER PRIMARY KEY,data TEXT)')
    copy.prepare('INSERT INTO state VALUES(1,?)').run(data)
    copy.close()
    const restarted=new Workbench(duplicate,async()=>{calls++;throw Error()})
    try{
      assert.equal(restarted.view.recovery[0].status,'interrupted')
      assert.equal(restarted.openPlan({key}).goal,x.goal)
      await assert.rejects(restarted.start(x))
      assert.equal(restarted.controllers.size,0)
      assert.equal(restarted.state.batches.length,0)
    }finally{restarted.store.db.close()}
    await w.action('stopPlan',{project:x.project,key})
    assert.ok(w.controllers.get('plan-'+x.project)!.signal.aborted)
    release();await run
    assert.equal(w.view.recovery[0].status,'stopped')
    await assert.rejects(w.start(x))
    assert.equal(calls,1)
  }finally{release();await run;w.store.db.close()}
})

test('failure recording a reservation never launches an agent',async()=>{
  let calls=0
  const {w,x}=await setup(async()=>{calls++;return output})
  try{
    w.store.save=()=>{throw Error('write')}
    await assert.rejects(w.start(x),/write/)
    assert.equal(calls,0)
    assert.equal(w.view.recovery.length,0)
    assert.equal(w.pending.size,0)
  }finally{w.store.db.close()}
})

test('candidate history survives a rerun and restart, restores exact code without old passes or automatic delivery',async()=>{
  const dir=home()
  let w=new Workbench(dir)
  try{
    const {id}=await w.start({scenario:'checkout',nonce:randomUUID(),auto:true,criteria:'Check price'})
    let b=await idle(w,id)
    await w.action('evidence',{...ref(w,b),index:0,type:'manual',note:'first pass'})
    const saved=ref(w,b)
    await w.action('saveReport',saved)
    const entry=w.state.versions![id][0]
    await w.action('evidence',{...ref(w,b),index:0,type:'fail',note:'later failure'})
    await assert.rejects(w.action('saveReport',saved))
    assert.equal(entry.candidate.evidence![0].note,'first pass')
    await w.action('integrate',{...ref(w,b),selected:[0]})
    await idle(w,id)
    const other=b.candidate!.rev!.sha
    assert.notEqual(other,saved.sha)
    const diff=await w.action('versionDiff',{id,entry:entry.key,current:other}) as {diff:string}
    assert.match(diff.diff,/coupon/)
    await assert.rejects(w.action('restore',{...saved,entry:entry.key}))
    w.store.db.close()
    w=new Workbench(dir,async()=>{throw Error('unexpected call')})
    b=w.batch(id)
    const args={...ref(w,b),entry:entry.key,sha:saved.sha}
    await assert.rejects(w.action('restore',{...args,confirm:false}))
    await assert.rejects(w.action('restore',{...args,sha:other}))
    const result=await w.restore(args)
    const copy=await idle(w,result.id)
    assert.deepEqual(await w.restore(args),result)
    assert.equal(w.state.batches.length,2)
    assert.equal(copy.candidate?.rev?.sha,saved.sha)
    assert.equal(copy.candidate?.report?.status,'pass')
    assert.equal(copy.candidate?.evidence,undefined)
    assert.equal(copy.candidate?.branch,undefined)
    assert.ok(!acceptanceDone(copy))
    assert.equal(b.candidate?.rev?.sha,other)
    assert.equal(copy.usage?.runs,0)
    await assert.rejects(w.action('deliver',ref(w,copy)))
    const view=await w.action('version',{id,entry:entry.key},true)
    assert.match(JSON.stringify(view),/first pass/)
    assert.doesNotMatch(JSON.stringify(view),/later failure|feedback|signature/)
    assert.ok(!JSON.stringify(w.view).includes('first pass'))
    await assert.rejects(w.action('version',{id:copy.id,entry:entry.key}))
  }finally{w.store.db.close()}
})

test('failed evidence write rolls back both new snapshot and live record',async()=>{
  const w=new Workbench(home())
  try{
    const b=await idle(w,(await w.start({scenario:'checkout',nonce:randomUUID(),auto:true,criteria:'check'})).id)
    const prior=structuredClone(w.state.versions)
    w.store.save=()=>{throw Error('write refused')}
    await assert.rejects(w.action('evidence',{...ref(w,b),index:0,type:'fail',note:'test'}),/write refused/)
    assert.equal(b.candidate?.evidence,undefined)
    assert.deepEqual(w.state.versions,prior)
  }finally{w.store.db.close()}
})

test('interactive checks need explicit consent and a new result at both widths, including reload',async t=>{
  if(!previewEnabled())return t.skip('Optional preview component unavailable')
  const w=new Workbench(home())
  try{
    const b=await idle(w,(await w.start({scenario:'web',nonce:randomUUID()})).id)
    const interaction={field:'#code',result:'#result',expected:'测试码有效',reload:true,confirm:true}
    const options={...ref(w,b),path:'index.html',selector:'#checkout'}
    await assert.rejects(w.action('preview',{...options,interaction:{...interaction,confirm:false}}))
    await assert.rejects(w.action('preview',{...options,selector:'',interaction}))
    const pending=w.action('preview',{...options,interaction})
    await assert.rejects(w.action('saveReport',options),/网页检查正在进行/)
    await assert.rejects(w.action('integrate',{...options,selected:[0]}),/网页检查正在进行/)
    await pending
    const p=b.candidate!.preview!
    assert.deepEqual(p.frames.filter((_,i)=>i%2).map(f=>f.outcome),['pass','pass'])
    assert.ok(p.frames.filter((_,i)=>!(i%2)).every(f=>f.outcome!=='pass'))
    assert.ok(passedInteraction(p))
    await w.action('evidence',{...ref(w,b),index:0,type:'manual',note:'layout'})
    await w.action('evidence',{...ref(w,b),index:1,type:'interaction',note:'keyboard'})
    assert.ok(acceptanceDone(b))
    p.frames[3].outcome='reload'
    assert.ok(!acceptanceDone(b))
    await assert.rejects(w.action('preview',{...ref(w,b),path:'index.html',selector:'#checkout'}),/静态截图/)
    await assert.rejects(w.action('evidence',{...ref(w,b),index:1,type:'interaction',note:'cannot pass'}))
    await assert.rejects(w.action('deliver',ref(w,b)))
  }finally{w.store.db.close()}
})

test('a static success label and a blocked connection are not successful interactions',async t=>{
  if(!previewEnabled())return t.skip('Optional preview component unavailable')
  const path=home()
  await seed(path)
  writeFileSync(join(path,'index.html'),'<button id="go">Go</button><span>OK</span>')
  await git(path,['add','.']);await git(path,['commit','-m','static'])
  const base=await git(path,['rev-parse','HEAD'])
  writeFileSync(join(path,'index.html'),'<button id="go">Go</button><span hidden>OK</span><script src="app.js"></script>')
  writeFileSync(join(path,'app.js'),"document.querySelector('button').onclick=()=>{fetch('https://blocked.invalid').catch(()=>{});document.querySelector('span').hidden=false}")
  await git(path,['add','.']);await git(path,['commit','-m','blocked'])
  const sha=await git(path,['rev-parse','HEAD'])
  const flow={field:'',result:'span',expected:'OK',reload:false,confirm:true}
  const p=await captureSite(path,home(),base,sha,'index.html','#go',flow)
  assert.deepEqual(p.frames.map(f=>f.outcome),['unchanged','blocked','unchanged','blocked'])
  assert.ok(!passedInteraction(p))
})

test('failed planning can reopen once as a fresh, consent-bound draft with no duplicate charge',async t=>{
  let calls=0
  const {w,x}=await setup(async(_engine,cwd,_prompt,_signal,planning)=>{
    calls++
    if(calls===1)throw Error('test diagnostic')
    if(planning)return output
    writeFileSync(join(cwd,'coupon.js'),'export function afterCoupon(price, coupon) {return Math.max(0,price-coupon)}\n')
    return ''
  })
  try{
    await assert.rejects(w.start(x))
    const first=w.view.recovery[0]
    assert.equal(first.status,'failed')
    const draft=w.openPlan({key:first.key})
    assert.equal(draft.max,2)
    assert.equal(draft.repair,true)
    assert.equal(draft.lead,true)
    assert.notEqual(draft.nonce,x.nonce)
    await assert.rejects(w.start({...x,nonce:draft.nonce,confirm:false}))
    assert.equal(calls,1)
    if(!w.tools.git||!locate('codex'))return t.skip('Local tool discovery unavailable')
    const next={...x,nonce:draft.nonce}
    const result=await w.start(next)
    const b=await idle(w,result.id)
    assert.deepEqual(await w.start(next),result)
    assert.equal(w.view.recovery.length,1)
    assert.equal(w.view.recovery[0].batch,b.id)
    assert.equal(w.view.recovery[0].status,'dispatched')
    assert.equal(calls,3)
    assert.throws(()=>w.openPlan({key:first.key}))
    assert.ok(!JSON.stringify(w.view).includes('test diagnostic'))
  }finally{w.store.db.close()}
})

test('historical responses localize unknown diagnostics and omit connection bindings',async()=>{
  const w=new Workbench(home())
  try{
    const b=await idle(w,(await w.start({scenario:'checkout',nonce:randomUUID(),auto:true})).id)
    const entry=w.state.versions![b.id][0]
    const marker='private-diagnostic'
    entry.candidate.message=marker
    entry.tasks[0].report!.reason=marker
    entry.candidate.remote={status:'failed',number:2,sha:entry.candidate.rev!.sha,binding:marker,at:1,
      problems:[],checks:1,failed:1,reviews:0}
    for(const en of [false,true]){
      const item=await w.action('version',{id:b.id,entry:entry.key},en) as Batch
      assert.doesNotMatch(JSON.stringify(item),/private-diagnostic|binding/)
      assert.equal(/[\u4e00-\u9fff]/.test(item.candidate!.message!),!en)
    }
  }finally{w.store.db.close()}
})
