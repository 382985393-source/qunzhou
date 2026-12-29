import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { Workbench } from '../src/workbench.ts'
import { seed,example } from '../src/lab.ts'
import { check, execute, environment, agentArgs, verify, type ask } from '../src/process.ts'
import { git, inspect, branches, sensitive } from '../src/git.ts'
import { readPlan,planItems } from '../src/plan.ts'

import { testDirectory } from './support.ts'
const root=()=>mkdtempSync(join(testDirectory(),'qunzhou-'))
const fake:typeof ask=async()=>{throw Error('unexpected model invocation')}
function make(t:any,fn=fake){
  const w=new Workbench(root(),fn)
  t.after(()=>w.store.db.close())
  return w
}
async function finished(w:Workbench,id:string){
  for(let n=0;n<500;n++){
    if(!w.view.batches.find(b=>b.id===id)?.busy)return w.batch(id)
    await wait(50)
  }
  assert.fail('timeout')
}
async function branchFixture(){
  const path=root()
  await seed(path)
  const {head}=await inspect(path)
  for(const [i,name] of ['fix/freight','fix/coupons'].entries()){
    await git(path,['switch','-c',name,head])
    example(path,'checkout',i)
    await git(path,['add','.'])
    await git(path,['commit','-m','example'])
  }
  await git(path,['switch','main'])
  writeFileSync(join(path,'private.local'),'local only\n')
  return path
}

test('independent worktrees, real tests, immutable diff and create-only branch delivery',async t=>{
  const w=make(t)
  const nonce=randomUUID()
  const {id}=await w.start({scenario:'checkout',nonce})
  assert.equal((await w.start({scenario:'checkout',nonce})).id,id)
  const b=await finished(w,id)
  assert.deepEqual(b.tasks.map(t=>t.report?.count),[2,2])
  assert.ok(b.tasks[1].started! < b.tasks[0].ended!)
  const p=w.project(b.project)
  const original=readFileSync(join(p.root,'shipping.js'),'utf8')
  assert.match(original,/ > 99/)
  assert.equal(w.view.batches[0].overlap.length,0)
  w.integrate({id,selected:[0,1]})
  await finished(w,id)
  const c=b.candidate!
  assert.equal(c.report?.count,3)
  assert.equal(c.stage,'ready')
  assert.equal(c.rev?.files.length,4)
  const sha=c.rev!.sha
  const result=await w.diff({id,index:'candidate',sha})
  assert.match(result.diff,/\+  return total >= 99/)
  assert.match(result.diff,/\+  return Math.max/)
  await assert.rejects(w.deliver({id,key:c.key,confirm:true,sha:b.head}))
  await assert.rejects(w.deliver({id,key:'stale',confirm:true,sha}))
  const delivery={id,key:c.key,confirm:true,sha}
  const {branch}=await w.deliver(delivery)
  await assert.rejects(w.deliver(delivery))
  assert.equal((await inspect(p.root)).head,b.head)
  assert.equal(readFileSync(join(p.root,'shipping.js'),'utf8'),original)
  assert.equal(await git(p.root,['rev-parse',branch]),sha)
  assert.equal(await git(p.root,['status','--porcelain']),'')
  assert.equal((await git(p.root,['worktree','list','--porcelain'])).match(/worktree /g)?.length,1)
})
test('overlap, rejection of conflicting changes, selection of one alternative',async t=>{
  const w=make(t)
  const {id}=await w.start({scenario:'conflict',nonce:randomUUID()})
  const b=await finished(w,id)
  assert.ok(w.view.batches[0].overlap.some(x=>x.path==='shipping.js'))
  w.integrate({id,selected:[0,1]})
  await finished(w,id)
  assert.equal(b.candidate?.stage,'failed')
  assert.match(b.candidate!.message!,/冲突/)
  await assert.rejects(w.deliver({id}))
  w.integrate({id,selected:[1]})
  await finished(w,id)
  assert.equal(b.candidate?.stage,'ready')
  assert.equal(b.candidate?.report?.count,2)
})
test('failed tests do not count as ready and retries preserve previous diffs',async t=>{
  const w=make(t)
  const {id}=await w.start({scenario:'failure',nonce:randomUUID()})
  const b=await finished(w,id)
  const first=b.tasks[0]
  assert.equal(first.report?.status,'fail')
  assert.throws(()=>w.integrate({id,selected:[0]}))
  const sha=first.rev!.sha
  w.retry({id,index:0,attempt:1})
  await finished(w,id)
  assert.equal(first.attempt,2)
  assert.match((await w.diff({id,index:0,attempt:1,sha})).diff,/afterCoupon/)
})
test('import committed branches only, no paid tool, block stale base at delivery',async t=>{
  const w=make(t), path=await branchFixture(), p=await w.add(path)
  const list=await branches(p.root,p.head)
  assert.deepEqual(list.map(r=>r.name).sort(),['fix/coupons','fix/freight'])
  const x={nonce:randomUUID(),goal:'review',project:p.id,refs:list.map(r=>r.sha),test:'node',head:p.head,confirm:true}
  await assert.rejects(w.start({...x,refs:[p.head]}))
  const {id}=await w.start(x)
  const b=await finished(w,id)
  assert.deepEqual(b.tasks.map(t=>t.stage),['ready','ready'])
  assert.ok(!existsSync(join(w.workspace(b,'check-1-v1'),'private.local')))
  w.integrate({id,selected:[0,1]})
  await finished(w,id)
  const c=b.candidate!
  assert.equal(c.report?.count,3)
  await git(path,['commit','--allow-empty','-m','advance'])
  await assert.rejects(w.deliver({id,key:c.key,sha:c.rev!.sha,confirm:true}),/基线/)
  assert.equal(await git(path,['status','--porcelain']),'?? private.local')
})
test('DAG validation, planner output and CLI permission profiles',()=>{
  const a=readPlan('{"tasks":[{"text":"one"},{"text":"two","after":[0]}]}','claude')
  assert.deepEqual(a[1].after,[0])
  assert.throws(()=>planItems([{text:'a',engine:'claude',after:[0]}],false,false))
  assert.throws(()=>readPlan('invalid','codex'))
  assert.throws(()=>planItems([{engine:'lab',text:'a'}]))
  assert.throws(()=>planItems([{engine:'other',text:'a'}]))
  assert.ok(agentArgs('codex',true).includes('read-only'))
  assert.ok(agentArgs('codex').includes('workspace-write'))
  assert.ok(agentArgs('claude').includes('--restricted'))
  assert.ok(agentArgs('claude').every(x=>!x.includes('Bash')))
  assert.ok(sensitive('-----BEGIN PRIVATE KEY-----'))
  const env=environment('test')
  for(const k of ['QZ_SLACK_TOKEN','NODE_OPTIONS','GIT_DIR','OPENAI_API_KEY'])assert.equal(env[k],undefined)
})
test('simulated adapters execute in dependency order; failure blocks followers, no silent replay',async t=>{
  const calls:string[]=[]
  const w=make(t,async(_engine,cwd,prompt,_signal,plan)=>{
    if(plan)return '{"tasks":[{"text":"A"},{"text":"B","after":[0]}]}'
    const first=prompt.includes('\nA\n')
    calls.push(first?'A':'B')
    if(!first) assert.match(readFileSync(join(cwd,'shipping.js'),'utf8'),/>= 99/)
    example(cwd,'checkout',first?0:1)
    return ''
  })
  // Dependency test uses a mock adapter; no CLI process is launched.
  if(!w.tools.codex){t.skip('Codex CLI discovery unavailable');return}
  const path=root();await seed(path)
  const p=await w.add(path)
  const args={project:p.id,engine:'codex',goal:'order',confirm:true}
  const plan=await w.plan(args)
  const {id}=await w.start({...args,items:plan.items,nonce:randomUUID(),test:'node'})
  const b=await finished(w,id)
  assert.deepEqual(calls,['A','B'])
  assert.equal(b.tasks[1].report?.count,3)
  w.integrate({id,selected:[0,1]})
  await finished(w,id)
  assert.equal(b.candidate?.report?.count,3)
  w.invoke=async()=>{throw Error('raw diagnostic must not escape')}
  const next=await w.start({...args,items:plan.items,nonce:randomUUID(),test:'node'})
  const failed=await finished(w,next.id)
  assert.deepEqual(failed.tasks.map(t=>t.stage),['failed','blocked'])
  assert.doesNotMatch(JSON.stringify(w.view),/raw diagnostic/)
})
test('paused queue can be cancelled; interrupted jobs are never replayed at startup',async()=>{
  const w=new Workbench(root(),fake)
  w.paused=true
  const {id}=await w.start({nonce:randomUUID(),scenario:'checkout'})
  while(w.batch(id).preparing)await wait(50)
  w.cancel({id,index:1})
  assert.equal(w.batch(id).tasks[1].stage,'cancelled')
  w.store.db.close()
  const reopened=new Workbench(w.home,fake)
  assert.deepEqual(reopened.batch(id).tasks.map(t=>t.stage),['cancelled','cancelled'])
  reopened.store.db.close()
})
test('protected files and no-test mode cannot create a branch',async t=>{
  const w=make(t,async(_engine,path)=>{
    writeFileSync(join(path,'.env.local'),'not a secret')
    return ''
  })
  if(!w.tools.codex){t.skip('Codex CLI discovery unavailable');return}
  const path=root();await seed(path)
  const p=await w.add(path)
  const args={project:p.id,goal:'review',confirm:true,test:'off',items:[{text:'a',engine:'codex'}]}
  const {id}=await w.start({...args,nonce:randomUUID()})
  const b=await finished(w,id)
  assert.equal(b.tasks[0].stage,'failed')
  assert.match(b.tasks[0].message!,/受保护/)
  assert.ok(!b.tasks[0].rev)
  w.invoke=async(_engine,cwd)=>{example(cwd,'checkout',0);return ''}
  const next=await w.start({...args,nonce:randomUUID()})
  const x=await finished(w,next.id)
  w.integrate({id:x.id,selected:[0]})
  await finished(w,x.id)
  const c=x.candidate!
  assert.equal(c.report!.status,'none')
  await assert.rejects(w.deliver({id:x.id,key:c.key,sha:c.rev!.sha,confirm:true}))
})
test('empty suites and aborted processes are rejected',async()=>{
  const dir=root(),ctrl=new AbortController()
  assert.equal((await verify(dir,'node',ctrl.signal)).status,'fail')
  const job=execute({bin:process.execPath,args:[]},['-e','setTimeout(()=>{},20000)'],{cwd:dir,role:'test',signal:ctrl.signal})
  setTimeout(()=>ctrl.abort(),110)
  await assert.rejects(job,/已停止/)
})
