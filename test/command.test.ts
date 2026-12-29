import { test, type TestContext } from 'node:test'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { testDirectory } from './support.ts'
import { Workbench } from '../src/workbench.ts'
import { sampleReview, reviewInput, findings, settings } from '../src/command.ts'
import { seed, example } from '../src/lab.ts'
import { Inbox } from '../src/inbox.ts'
import { busy } from '../src/flow.ts'
import { present } from '../src/locale.ts'
import { git } from '../src/git.ts'
import type { ask } from '../src/process.ts'

const home=()=>mkdtempSync(join(testDirectory(),'command-'))
function make(t:TestContext,invoke:typeof ask=async()=>{throw Error('Unexpected live call')}){
  const w=new Workbench(home(),invoke)
  t.after(()=>w.store.db.close())
  return w
}
async function idle(w:Workbench,id:string){
  for(let n=0;n<600;n++){
    const b=w.batch(id)
    if(!busy(b)&&!w.controllers.size)return b
    await wait(40)
  }
  assert.fail('work did not finish')
}
async function real(t:TestContext,invoke:typeof ask){
  const w=make(t,invoke)
  if(!w.tools.codex||!w.tools.claude){t.skip('Requires both local launchers for discovery');return}
  const path=home()
  await seed(path)
  const p=await w.add(path)
  return {w,path,x:{project:p.id,goal:'Fix checkout',head:p.head,nonce:randomUUID(),engine:'codex',
    confirm:true,test:'node',command:{max:2,repair:true,cross:true,confirm:true}}}
}
const plan=JSON.stringify({tasks:[{text:'Fix the price floor',after:[]}]})
test('scripted command fixes the assertion once, reuses passed work and requires a review decision',async t=>{
  const w=make(t)
  const {id}=await w.start({scenario:'command',nonce:randomUUID()})
  const b=await idle(w,id)
  assert.deepEqual(b.tasks.map(t=>t.attempt),[2,1,1])
  assert.equal(b.tasks[0].history[0].report?.status,'fail')
  assert.equal(b.candidate?.report?.count,4)
  assert.equal(b.command?.calls,0)
  const c=b.candidate!,r=c.review!
  assert.equal(r.status,'issues')
  assert.equal(r.findings[0]?.kind,'missingTest')
  assert.equal(c.rev?.files[r.findings[0].file].path,'coupon.js')
  assert.equal(w.view.batches[0].flow.state,'decision')
  assert.deepEqual(w.view.batches[0].overlap,[])
  assert.throws(()=>w.integrate({id,selected:[2]}),/复核记录/)
  const request={id,key:c.key,sha:c.rev!.sha,reviewKey:r.key,confirm:true}
  await assert.rejects(w.deliver(request))
  assert.throws(()=>w.acceptReview({...request,reviewKey:'prev'}))
  assert.throws(()=>w.acceptReview({...request,confirm:false}))
  w.acceptReview(request)
  assert.equal(w.view.batches[0].flow.state,'verified')
  assert.throws(()=>w.acceptReview(request))
  assert.ok((await w.deliver(request)).branch)
  assert.throws(()=>w.review({...request,engine:'lab'}))
})
test('confirmed command pins the base, counts every invocation, preserves tests, uses the other CLI read-only',async t=>{
  const calls:string[]=[]
  const model=await real(t,async(engine,dir,prompt,_,readOnly)=>{
    calls.push(engine+(readOnly?' read':' write'))
    if(engine==='claude'){
      assert.match(prompt,/independent read-only/)
      assert.ok(dir.includes('review-'))
      assert.match(readFileSync(join(dir,'coupon.js'),'utf8'),/Math.max/)
      return '{"findings":[]}'
    }
    if(readOnly){assert.match(prompt,/1 to 2/);return plan}
    if(existsSync(join(dir,'coupon.test.js'))){
      assert.match(prompt,/coupon.test.js line 5/)
      example(dir,'command',0,2,true)
    }else example(dir,'failure',0,1,true)
    return ''
  })
  if(!model)return
  const {w,path,x}=model
  const reply=await w.start(x,true)
  assert.deepEqual(await w.start(x,true),reply)
  const b=await idle(w,reply.id)
  assert.equal(b.candidate?.review?.status,'clear')
  assert.equal(b.command?.calls,4)
  assert.equal(b.command?.ceiling,6)
  assert.deepEqual(calls,['codex read','codex write','codex write','claude read'])
  assert.equal(b.candidate?.branch,undefined)
  assert.equal(await git(path,['status','--porcelain']),'')
  assert.equal(await git(path,['rev-parse','HEAD']),x.head)
  const c=b.candidate!
  assert.throws(()=>w.review({id:b.id,engine:'codex',key:c.key,sha:c.rev!.sha,reviewKey:c.review!.key,confirm:true}))
})
test('invalid permissions, project drift, forbidden test modes and excess plans never run workers',async t=>{
  let planned=0
  const model=await real(t,async(_,dir,prompt,s,readOnly)=>{
    assert.equal(readOnly,true);planned++
    return JSON.stringify({tasks:[{text:'1'},{text:'2'},{text:'3'}]})
  })
  if(!model)return
  const {w,x}=model
  for(const bad of [{confirm:false},{head:'old'},{items:[]},{test:'npm',trust:true},
        {command:{...x.command,confirm:false}},{command:{...x.command,max:9}}])
    await assert.rejects(w.start({...x,...bad}))
  assert.equal(planned,0)
  await assert.rejects(w.start(x),/超出任务上限/)
  assert.equal(planned,1)
  assert.equal(w.state.batches.length,0)
  assert.equal(w.controllers.size,0)
  assert.throws(()=>settings('codex',x.command,{codex:true,claude:false}))
})
test('automatic repair cannot weaken a test and never retries after the second failure',async t=>{
  let writes=0
  const model=await real(t,async(_,dir,p,s,readOnly)=>{
    if(readOnly)return plan
    writes++
    if(writes===1)example(dir,'failure',0)
    else writeFileSync(join(dir,'coupon.test.js'),'//removed assertion')
    return ''
  })
  if(!model)return
  const {w,x}=model
  const b=await idle(w,(await w.start(x)).id)
  assert.equal(writes,2)
  assert.equal(b.tasks[0].stage,'failed')
  assert.match(b.tasks[0].message!,/改动了测试/)
  assert.equal(b.candidate,undefined)
  assert.equal(b.tasks[0].history.length,1)
  assert.equal(b.tasks[0].history[0].report?.status,'fail')
})
test('review only accepts known candidate locations and codes, never saves model prose',async t=>{
  const model=await real(t,async(engine,dir,p,s,readOnly)=>{
    if(engine==='claude')return '{"findings":[{"file":100,"line":1,"kind":"boundary","text":"private diagnostic"}]}'
    if(readOnly)return plan
    example(dir,'checkout',0)
    return ''
  })
  if(!model)return
  const {w,x}=model
  const b=await idle(w,(await w.start(x)).id)
  assert.equal(b.candidate?.review?.status,'failed')
  assert.equal(w.view.batches[0].flow.state,'decision')
  assert.doesNotMatch(JSON.stringify(w.state),/private diagnostic/)
  assert.match(present('view',w.view,true).batches[0].candidate.review.message,/Invalid review/)
  const input=reviewInput(b.candidate!.rev!,(await w.diff({id:b.id,index:'candidate',sha:b.candidate!.rev!.sha})).diff)
  assert.deepEqual(findings(sampleReview(input),input.allowed),[])
  const raw=JSON.stringify({findings:[{file:0,line:3,kind:'boundary',description:'private diagnostic'}]})
  assert.deepEqual(findings(raw,new Set(['0:3'])),[{file:0,line:3,kind:'boundary'}])
  assert.throws(()=>findings(raw,new Set()))
  assert.throws(()=>findings('{"findings":[],"error":"bad"}',new Set()))
})
test('mobile control is separately granted, project-scoped and stale or revoked actions fail',async t=>{
  const w=make(t)
  w.paused=true
  const {id}=await w.start({scenario:'command',nonce:randomUUID()})
  const b=w.batch(id)
  const box=new Inbox(w)
  const grant={project:b.project,engine:'codex',direct:false}
  const pair=(control=false,project=b.project)=>{
    const issued=box.configure('pair',{...grant,project,confirm:true,control})
    return box.exchange(issued.code!).session
  }
  const key=pair()
  const action={id,intent:'hold',controlKey:b.controlKey,confirm:true}
  const phone=await box.mobile('view',{},key)
  assert.ok(phone&&'batches' in phone&&phone.batches)
  assert.equal(phone.batches[0].controlKey,undefined)
  await assert.rejects(box.mobile('control',action,key))
  assert.throws(()=>box.configure('pair',{...grant,control:true}))
  const another=home();await seed(another)
  const foreign=pair(true,(await w.add(another)).id)
  await assert.rejects(box.mobile('control',action,foreign))
  const good=pair(true)
  await assert.rejects(box.mobile('control',{...action,confirm:false},good))
  await box.mobile('control',action,good)
  assert.equal(b.held,true)
  await assert.rejects(box.mobile('control',{...action,intent:'resume'},good))
  await w.action('pause',{paused:false})
  await wait(200)
  assert.equal(b.tasks[0].stage,'queued')
  await box.mobile('control',{...action,intent:'resume',controlKey:b.controlKey},good)
  assert.equal(b.held,false)
  await box.mobile('control',{...action,intent:'stop',controlKey:b.controlKey},good)
  await idle(w,id)
  assert.ok(b.tasks.every(t=>t.stage==='cancelled'))
  assert.equal(b.candidate,undefined)
  assert.equal(b.autoPending,undefined)
  box.configure('unlink',{})
  await assert.rejects(box.mobile('view',{},good))
})
test('a queued review is cleared on restart without a call or a silent pass',async t=>{
  const w=make(t)
  const b=await idle(w,(await w.start({scenario:'checkout',auto:true,nonce:randomUUID()})).id)
  w.paused=true
  const c=b.candidate!
  w.review({id:b.id,engine:'lab',key:c.key,sha:c.rev!.sha,confirm:true})
  assert.equal(c.review?.status,'queued')
  w.store.db.close()
  const after=new Workbench(w.home,async()=>{assert.fail('no replay')})
  w.store=after.store
  after.pump()
  assert.equal(after.batch(b.id).candidate?.review?.status,'cancelled')
  assert.equal(after.view.batches[0].flow.state,'decision')
  assert.equal(after.controllers.size,0)
})
