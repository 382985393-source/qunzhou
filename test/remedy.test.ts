import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {testDirectory} from './support.ts'
import {Workbench} from '../src/workbench.ts'
import {diagnose} from '../src/remedy.ts'
import type {Batch,Task} from '../src/store.ts'

test('recovery binds the failed version, keeps independent success and resumes only eligible children',async t=>{
  const w=new Workbench(mkdtempSync(join(testDirectory(),'diagnosis-')),async()=>{throw Error('unexpected AI')})
  t.after(()=>w.store.db.close())
  const {id}=await w.start({scenario:'recovery',nonce:randomUUID()})
  const idle=async()=>{for(let i=0;i<500&&w.view.batches[0].busy;i++)await wait(60);assert.ok(!w.view.batches[0].busy)}
  await idle()
  const b=w.view.batches[0],keep=b.tasks[1].rev!.sha
  const [issue]=b.diagnoses
  assert.equal(issue.kind,'assertion')
  assert.equal(issue.eligible,true)
  assert.deepEqual(issue.next,[2])
  const req={id,changeKey:b.changeKey,index:0,kind:issue.kind,attempt:b.tasks[0].attempt,engine:'lab',
    launches:0,next:[2],confirm:true}
  for(const wrong of [{next:[1,2]},{confirm:false},{changeKey:'stale'},{attempt:2},{engine:'codex'},{launches:1}])
    await assert.rejects(w.action('recover',{...req,...wrong}))
  assert.equal(w.batch(id).tasks[0].attempt,1)
  const both=await Promise.allSettled([w.action('recover',req),w.action('recover',req)])
  assert.equal(both.filter(x=>x.status==='fulfilled').length,1)
  await idle()
  const after=w.view.batches[0]
  assert.equal(after.tasks[0].attempt,2)
  assert.equal(after.tasks[1].rev!.sha,keep)
  assert.equal(after.tasks[1].attempt,1)
  assert.equal(after.tasks[2].stage,'ready')
  assert.equal(after.candidate?.report?.status,'pass')
  assert.equal(after.diagnoses.length,0)
  assert.equal(w.state.meters?.[b.project],undefined)
})
test('diagnoses distinguish interruptions, guards, and quota without exposing tool output',()=>{
  const task={engine:'codex',stage:'failed',after:[],history:[],attempt:1} as unknown as Task
  const b={test:'node',tasks:[task]} as Batch
  const read=(remaining:number|null=null)=>diagnose(b,true,{codex:true,claude:false},remaining)[0]
  for(const [msg,kind] of [['private detail','unknown'],['受保护','protected'],['执行超时','timeout'],['本轮未修改代码。','unchanged']]){
    task.message=msg
    assert.equal(read().kind,kind)
    assert.ok(!read().eligible)
    assert.ok(!JSON.stringify(read()).includes(msg))
  }
  task.stage='cancelled';task.message='已停止。'
  assert.equal(read().eligible,false)
  task.message='上次运行中断，未自动重试。'
  assert.equal(read().kind,'interrupted')
  assert.equal(read().launches,1)
  assert.equal(read(0).eligible,false)
  assert.equal(read(1).eligible,true)
  b.test='npm'
  assert.equal(read().eligible,false)
})
