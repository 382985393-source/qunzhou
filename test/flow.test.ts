import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { testDirectory } from './support.ts'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { Workbench } from '../src/workbench.ts'
import { testReport } from '../src/process.ts'
import { flow, followers } from '../src/flow.ts'
import type { Batch,Task } from '../src/store.ts'

function make(t:any) {
  const w=new Workbench(mkdtempSync(join(testDirectory(),'flow-')),async()=>{throw Error('No live models')})
  t.after(()=>w.store.db.close())
  return w
}
async function idle(w:Workbench,id:string){
  for(let i=0;i<400;i++){
    const b=w.view.batches.find(b=>b.id===id)!
    if(!b.busy)return b
    await wait(50)
  }
  assert.fail('queue did not settle')
}
function ref(t:Task,index:number){return {index,attempt:t.attempt,sha:t.rev!.sha}}
test('partial failure, precise feedback, explicit dependency recovery, selection and fresh retest',async t=>{
  const w=make(t)
  const {id}=await w.start({scenario:'recovery',nonce:randomUUID(),auto:true})
  const first=await idle(w,id)
  assert.equal(first.flow.lane,'attention')
  assert.deepEqual(first.tasks.map(x=>x.stage),['failed','ready','blocked'])
  assert.equal(first.candidate,undefined)
  assert.deepEqual(first.flow.issues[0].next,[2])
  assert.deepEqual(first.flow.issues[2].needs,[0])
  const fault=first.tasks[0]
  const before=ref(fault,0)
  const stable=first.tasks[1].rev!.sha
  assert.equal(fault.report?.failed,1)
  assert.equal(fault.report?.total,2)
  assert.equal(fault.report?.findings?.[0].line,5)
  assert.throws(()=>w.retry({id,index:0,attempt:1,resume:[1,2]}))
  assert.equal(fault.attempt,1)
  w.retry({id,index:0,attempt:1,resume:[2],auto:true})
  const b=await idle(w,id)
  assert.equal(b.flow.state,'verified')
  assert.equal(b.tasks[1].rev?.sha,stable)
  assert.equal(b.tasks[1].attempt,1)
  assert.equal(b.tasks[2].started!>=b.tasks[0].ended!,true)
  assert.equal(b.candidate?.report?.count,4)
  assert.equal(b.candidate?.branch,undefined)
  assert.match(b.tasks[0].feedback!,/coupon\.test\.js 第 5 行/)
  const after=ref(b.tasks[0],0)
  const result=await w.compare({id,left:before,right:after})
  assert.match(result.diff,/Math.max/)
  await assert.rejects(w.compare({id,left:before,right:{...after,sha:stable}}))
  await assert.rejects(w.compare({id,left:after,right:after}))
  assert.throws(()=>w.retry({id,index:0,attempt:2}),/后续/)
})
test('automatic checks stop at competing variants and never overwrite a choice',async t=>{
  const w=make(t)
  const {id}=await w.start({scenario:'conflict',nonce:randomUUID(),auto:true})
  const b=await idle(w,id)
  assert.equal(b.candidate,undefined)
  assert.equal(b.flow.state,'ready')
  assert.match(b.events[0].msg,/相同文件/)
  const result=await w.compare({id,left:ref(b.tasks[0],0),right:ref(b.tasks[1],1)})
  assert.match(result.diff,/-  return total >= 99/)
  assert.match(result.diff,/\+  return total >= 88/)
  w.integrate({id,selected:[1]})
  const final=await idle(w,id)
  assert.equal(final.candidate?.report?.count,2)
  assert.deepEqual(final.candidate?.selected,[1])
})
test('retry of one task requires a matching version and keeps blocked follow-ups on hold without opt-in',async t=>{
  const w=make(t)
  const {id}=await w.start({scenario:'recovery',nonce:randomUUID()})
  await idle(w,id)
  w.retry({id,index:0,attempt:1})
  const b=await idle(w,id)
  assert.equal(b.tasks[2].stage,'blocked')
  assert.equal(b.tasks[2].started,undefined)
  assert.equal(b.candidate,undefined)
  assert.throws(()=>w.retry({id,index:0,attempt:1}),/版本/)
})
test('transitive recovery excludes cancelled, already run and independently blocked work',()=>{
  const task=(stage:Task['stage'],...after:number[]):Task=>({stage,after,history:[],engine:'lab',text:'test',notes:[],attempt:1})
  const b:Batch={id:'test',project:'test',head:'base',branch:'main',goal:'test',created:0,test:'node',limit:2,events:[],
    tasks:[task('failed'),task('blocked',0),task('cancelled',0),task('blocked',1),
    task('blocked',2,3),task('failed'),task('blocked',0,5)]}
  assert.deepEqual(followers(b,0),[1,3])
  assert.equal(flow(b).lane,'attention')
})
test('diagnostics contain only bounded counters and known changed-file offsets',()=>{
  const secret='private details'
  const out='not ok 1 - '+secret+"\n  location: '/other/x.test.js:5:1'\n  ...\n# tests 1\n# pass 0\n# fail 1\n"+secret
  const report=testReport('node','/cwd',[{path:'x.test.js'}],out,1,7)
  assert.deepEqual(report.findings,[])
  assert.doesNotMatch(JSON.stringify(report),/private|other|x\.test\.js/)
  assert.equal(testReport('node','.',[],'# pass 1\n# fail 1',0,1).status,'fail')
})
