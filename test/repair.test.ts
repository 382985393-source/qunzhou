import { test, type TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { mkdtempSync, writeFileSync, readFileSync, appendFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { testDirectory } from './support.ts'
import { Workbench } from '../src/workbench.ts'
import { seed, example } from '../src/lab.ts'
import { Inbox } from '../src/inbox.ts'
import { busy } from '../src/flow.ts'
import { present } from '../src/locale.ts'
import { git } from '../src/git.ts'
import { loginState } from '../src/health.ts'
import { verify, locate, type ask } from '../src/process.ts'

const folder=()=>mkdtempSync(join(testDirectory(),'repair-'))
function make(t:TestContext,invoke:typeof ask=async()=>{throw Error('No live calls')}){
  const w=new Workbench(folder(),invoke)
  t.after(()=>w.store.db.close())
  return w
}
async function idle(w:Workbench,id:string){
  for(let n=0;n<750;n++){
    if(!busy(w.batch(id))&&!w.controllers.size)return w.batch(id)
    await wait(40)
  }
  assert.fail('Tasks never settled')
}
async function project(w:Workbench){
  const path=folder();await seed(path)
  return w.add(path)
}
test('a flagged candidate is repaired on its exact tree, retested, rechecked and kept for comparison',async t=>{
  const w=make(t)
  const b=await idle(w,(await w.start({scenario:'command',nonce:randomUUID()})).id)
  const c=b.candidate!
  const x={id:b.id,key:c.key,sha:c.rev!.sha,reviewKey:c.review!.key,engine:'lab',confirm:true}
  for(const bad of [{confirm:false},{key:'old'},{reviewKey:'old'},{sha:'old'},{engine:'codex'}]){
    await assert.rejects(w.follow({...x,...bad}))
  }
  const result=await w.follow(x,true)
  assert.deepEqual(await w.follow(x,true),result)
  const repaired=await idle(w,result.id)
  assert.equal(c.followId,repaired.id)
  assert.equal(c.review?.accepted,undefined)
  assert.equal(c.report?.count,4)
  assert.equal(repaired.source?.sha,c.rev!.sha)
  assert.equal(repaired.candidate?.report?.count,5)
  assert.equal(repaired.candidate?.review?.status,'clear')
  assert.equal(repaired.command?.calls,0)
  assert.equal(repaired.tasks[0].history[0].rev.sha,c.rev!.sha)
  const diff=await w.compare({id:repaired.id,left:{index:0,attempt:1,sha:x.sha},
    right:{index:0,attempt:2,sha:repaired.tasks[0].rev!.sha}})
  assert.match(diff.diff,/afterCoupon\(40, 40\)/)
  assert.doesNotMatch(diff.diff,/diff --git a\/shipping/)
  const candidate=repaired.candidate!
  assert.equal(candidate.branch,undefined)
  const branch=await w.deliver({id:repaired.id,key:candidate.key,sha:candidate.rev!.sha,confirm:true})
  assert.ok(branch.branch)
  assert.equal(await git(w.project(b.project).root,['branch','--show-current']),'main')
  assert.equal(w.state.batches.length,2)
})
test('real repository, mock executors only, repaired candidate contains all source changes plus new tests',async t=>{
  const calls:string[]=[]
  const w=make(t,async(engine,dir,prompt,signal,readOnly)=>{
    calls.push(engine)
    if(engine==='claude'){
      assert.equal(readOnly,true)
      return calls.length===3?'{"findings":[]}':'{"findings":[{"file":0,"line":2,"kind":"boundary"}]}'
    }
    assert.match(prompt,/shipping\.js/)
    assert.match(prompt,/boundary/)
    assert.match(readFileSync(join(dir,'shipping.js'),'utf8'),/>= 99/)
    appendFileSync(join(dir,'shipping.test.js'),"\ntest('lower bound',()=>assert.equal(shipping(98),8))\n")
    return ''
  })
  if(!w.tools.codex||!w.tools.claude)return t.skip('Requires both local launchers')
  const p=await project(w)
  await git(p.root,['switch','-c','shipping'])
  example(p.root,'checkout',0)
  await git(p.root,['add','.']);await git(p.root,['commit','-m','Shipping'])
  const sha=await git(p.root,['rev-parse','HEAD'])
  await git(p.root,['switch','main'])
  const x={nonce:randomUUID(),project:p.id,goal:'Check shipping',refs:[sha],head:p.head,confirm:true,test:'node'}
  const b=await idle(w,(await w.start(x)).id)
  w.integrate({id:b.id,selected:[0]});await idle(w,b.id)
  const c=b.candidate!
  const ref={id:b.id,key:c.key,sha:c.rev!.sha,confirm:true}
  w.review({...ref,engine:'claude'});await idle(w,b.id)
  assert.equal(c.review?.status,'issues')
  const repair={...ref,reviewKey:c.review?.key,engine:'codex'}
  await assert.rejects(w.follow({...repair,engine:'claude'}))
  const next=await idle(w,(await w.follow(repair,true)).id)
  assert.equal(next.candidate?.review?.status,'clear')
  assert.equal(next.candidate?.report?.count,3)
  assert.equal(next.command?.calls,2)
  assert.equal(next.candidate?.branch,undefined)
  assert.deepEqual(calls,['claude','codex','claude'])
  assert.equal(await git(p.root,['status','--porcelain']),'')
})
test('mobile drafts carry their project, reject stale or cross-project use and survive switching languages',async t=>{
  const w=make(t)
  const a=await project(w),b=await project(w)
  const box=new Inbox(w)
  const {session}=box.exchange(box.configure('pair',{project:a.id,engine:'codex'}).code!)
  const request={text:'Check pricing',nonce:randomUUID()}
  await box.mobile('submit',request,session)
  await box.mobile('submit',request,session)
  assert.equal(w.state.drafts.length,1)
  const draft=present('view',w.view,true).drafts[0]
  assert.equal(draft.project,a.id)
  assert.equal(draft.text,'[Mobile] Check pricing')
  const args={draft:draft.id,project:b.id,goal:'repair',test:'node',confirm:true,nonce:randomUUID(),items:[{engine:'codex',text:'repair'}]}
  await assert.rejects(w.start(args),/草稿/)
  await w.action('dismiss',{id:draft.id})
  await assert.rejects(w.start({...args,project:a.id}),/草稿/)
  assert.equal(w.state.batches.length,0)
})
test('remote double-submit spends one grant, rejections refund the reserved slot and revocation prevents dispatch',async t=>{
  const w=make(t)
  if(!w.tools.codex)return t.skip('Requires a local launcher')
  w.paused=true
  const p=await project(w),box=new Inbox(w)
  const pair=()=>box.exchange(box.configure('pair',{project:p.id,engine:'codex',direct:true,confirm:true}).code!).session
  const key=pair()
  const x={text:'Check checkout',direct:true,nonce:randomUUID()}
  const send=(data=x)=>box.mobile('submit',data,key)
  const [left,right]=await Promise.all([send(),send()])
  assert.deepEqual(left,right)
  assert.deepEqual(await send(),left)
  await assert.rejects(send({...x,text:'Something different'}))
  assert.equal(box.paired!.remaining,4)
  assert.equal(w.state.batches.length,1)
  const b=w.state.batches[0];w.cancel({id:b.id});await idle(w,b.id)
  const pending=send({...x,nonce:randomUUID()})
  const old=box.paired!
  box.configure('unlink',{})
  await assert.rejects(pending)
  assert.equal(old.remaining,4)
  const newKey=pair()
  await git(p.root,['commit','--allow-empty','-m','Changed base'])
  await assert.rejects(box.mobile('submit',x,newKey))
  assert.equal(box.paired!.remaining,5)
  assert.equal(w.state.batches.length,1)
})
test('Slack acknowledges only after persistence, with retries deduplicated',async t=>{
  const w=make(t), box=new Inbox(w)
  const opt={team:'T',user:'U',channel:'C',credential:'unused'}
  const frame={type:'events_api',payload:{type:'event_callback',team_id:'T',event_id:'Ev8',
    event:{type:'app_mention',user:'U',channel:'C',text:'<@BOT> test'}}}
  let count=0
  const save=w.store.save
  w.store.save=()=>{throw Error('Write refused')}
  await assert.rejects(box.receive(frame,opt,()=>count++))
  assert.equal(count,0)
  assert.equal(w.state.seen.length,0)
  assert.equal(w.state.drafts.length,0)
  w.store.save=save
  for(let i=0;i<100;i++)box.draft('Slack','draft','event'+i)
  const ack=()=>{count++;assert.ok(w.state.seen.includes('Ev8'))}
  await assert.rejects(box.receive(frame,opt,ack))
  assert.equal(count,0)
  await w.action('dismiss',{id:w.state.drafts[0].id})
  await box.receive(frame,opt,ack)
  await box.receive(frame,opt,ack)
  assert.equal(count,2)
  assert.equal(w.state.drafts.filter(d=>d.text==='[Slack] test').length,1)
})
test('Slack and desktop share one draft, with no lost or duplicate dispatch on a failed write',async t=>{
  const w=make(t),box=new Inbox(w)
  if(!w.tools.codex)return t.skip('Requires a local launcher')
  const p=await project(w)
  w.paused=true
  box.slack='online'
  box.configure('grant',{project:p.id,engine:'codex',direct:true,confirm:true})
  const opt={team:'T',user:'U',channel:'C',credential:'unused'}
  const send=(event_id:string)=>box.receive({type:'events_api',payload:{type:'event_callback',team_id:'T',
    event_id,event:{type:'app_mention',user:'U',channel:'C',text:'<@BOT> verify'}}},opt)
  const removed=send('Ev1')
  await w.action('dismiss',{id:w.state.drafts[0].id})
  await removed
  assert.equal(w.state.batches.length,0)
  assert.equal(box.grant!.remaining,5)
  const retry=send('Ev2')
  const save=w.store.save
  w.store.save=()=>{throw Error('Write refused')}
  await retry
  w.store.save=save
  assert.equal(w.state.batches.length,0)
  assert.equal(w.state.drafts.length,1)
  assert.deepEqual(w.state.receipts,{})
  assert.equal(box.grant!.remaining,5)
  await Promise.all([send('Ev3'),send('Ev3')])
  assert.equal(w.state.drafts.length,1)
  assert.equal(w.state.batches.length,1)
  assert.equal(box.grant!.remaining,4)
  const {id}=w.state.batches[0]
  w.cancel({id});await idle(w,id)
})
test('Python status counts pass, fail and skip separately, empty suites stay blocked',async t=>{
  if(!locate('python'))return t.skip('Python unavailable')
  const root=folder(),signal=new AbortController().signal
  assert.equal((await verify(root,'python',signal)).status,'fail')
  writeFileSync(join(root,'test_math.py'),'import unittest\nclass Math(unittest.TestCase):\n def test_a(self): pass\n def test_b(self): self.fail()\n @unittest.skip("later")\n def test_c(self): pass\n')
  const r=await verify(root,'python',signal)
  assert.deepEqual([r.status,r.total,r.count,r.failed,r.skipped],['fail',3,1,1,1])
})
test('login probes return only validated states',()=>{
  assert.equal(loginState('codex',0,'Logged in using a local session'),'signedIn')
  assert.equal(loginState('codex',1,'Not logged in'),'signIn')
  assert.equal(loginState('claude',1,'{"loggedIn":false}'),'signIn')
  assert.equal(loginState('claude',0,'{"loggedIn":true,"extra":"private detail"}'),'signedIn')
  assert.equal(loginState('claude',0,'fake output'),'unknown')
  assert.equal(loginState('codex',1,'private detail'),'unknown')
})

test('two ports cannot claim the same data folder and modify the live queue',async()=>{
  const {serve}=await import('../src/server.ts')
  const root=folder()
  const app=await serve(root,0,0)
  app.w.paused=true
  const {id}=await app.w.start({scenario:'checkout',nonce:randomUUID()})
  try{
    for(let n=0;n<250&&app.w.batch(id).preparing;n++)await wait(40)
    const snapshot=()=>app.w.store.db.prepare('SELECT data FROM state WHERE id=1').get()!.data
    const before=snapshot()
    await assert.rejects(serve(root,0,0),/数据目录已被占用/)
    assert.equal(snapshot(),before)
    assert.deepEqual(app.w.batch(id).tasks.map(t=>t.stage),['queued','queued'])
    app.w.cancel({id})
  }finally{await app.close()}
  const again=await serve(root,0,0)
  try{assert.ok(again.w.batch(id).tasks.every(t=>t.stage==='cancelled'))}
  finally{await again.close()}
})
test('a merged-only test failure can be revised without modifying either input branch',async t=>{
  const w=make(t,async(engine,dir,prompt)=>{
    if(prompt.includes('Part A'))writeFileSync(join(dir,'amount.js'),'export const price=100\n')
    else if(prompt.includes('Part B'))writeFileSync(join(dir,'limit.test.js'),[
      "import {existsSync} from 'node:fs'", "import test from 'node:test'", "import assert from 'node:assert/strict'",
      "test('combined limit',async()=>{if(existsSync('amount.js'))assert.ok((await import('./amount.js')).price<100)})"
    ].join('\n'))
    else{
      assert.match(prompt,/limit.test.js/)
      assert.match(readFileSync(join(dir,'amount.js'),'utf8'),/100/)
      writeFileSync(join(dir,'amount.js'),'export const price=99\n')
    }
    return ''
  })
  if(!w.tools.codex)return t.skip('Requires a local launcher')
  const p=await project(w)
  const b=await idle(w,(await w.start({nonce:randomUUID(),project:p.id,goal:'Verify limit',
    items:['Part A','Part B'].map(text=>({text,engine:'codex'})),confirm:true,test:'node',auto:true})).id)
  assert.deepEqual(b.tasks.map(t=>t.report?.status),['pass','pass'])
  const c=b.candidate!
  assert.equal(c.report?.status,'fail')
  const follow=await w.follow({id:b.id,key:c.key,sha:c.rev!.sha,engine:'codex',confirm:true},true)
  const next=await idle(w,follow.id)
  assert.equal(next.candidate?.report?.status,'pass')
  assert.equal(next.command?.calls,1)
  assert.equal(next.candidate?.branch,undefined)
  assert.equal(await git(p.root,['status','--porcelain']),'')
})
test('siblings share an inherited file, but changing it still requires a manual choice',async t=>{
  const w=make(t,async(_,dir,prompt)=>{
    const part=prompt.match(/part-[123]/)![0]
    writeFileSync(join(dir,part+'.js'),'export const value=1\n')
    if(part==='part-3'&&prompt.includes('edit shared'))writeFileSync(join(dir,'part-1.js'),'export const value=2\n')
    return ''
  })
  if(!w.tools.codex)return t.skip('Requires a local launcher')
  const p=await project(w)
  const run=async(goal:string)=>idle(w,(await w.start({project:p.id,goal,test:'node',confirm:true,auto:true,
    nonce:randomUUID(),items:[0,1,2].map(i=>({text:'part-'+(i+1),engine:'codex',after:i?[0]:[]}))})).id)
  const ok=await run('Parallel siblings')
  assert.deepEqual(w.view.batches[0].overlap,[])
  assert.equal(ok.candidate?.report?.status,'pass')
  assert.equal(ok.candidate?.rev?.files.length,3)
  const conflict=await run('Parallel siblings edit shared')
  assert.ok(conflict.tasks.every(t=>t.stage==='ready'))
  assert.deepEqual(w.view.batches[0].overlap,[{path:'part-1.js',indices:[1,2]}])
  assert.equal(conflict.candidate,undefined)
})
