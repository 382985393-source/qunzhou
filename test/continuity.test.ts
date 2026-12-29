import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { Workbench } from '../src/workbench.ts'
import { serve } from '../src/server.ts'
import { busy } from '../src/flow.ts'
import { git } from '../src/git.ts'
import { testDirectory } from './support.ts'

const folder=()=>mkdtempSync(join(testDirectory(),'continuity-'))
const start=()=>({nonce:randomUUID(),scenario:'checkout',auto:true,criteria:'Shipping stays free'})
const current=(w:Workbench,id:string)=>w.view.batches.find(b=>b.id===id)!.changeKey
async function idle(w:Workbench,id:string){
  for(let i=0;i<800;i++){
    if(!busy(w.batch(id))&&!w.controllers.size)return w.batch(id)
    await wait(35)
  }
  assert.fail('Task did not finish')
}

test('the same submission survives restart but edited content cannot claim its receipt',async()=>{
  const home=folder()
  let w=new Workbench(home)
  try{
    const x=start()
    assert.deepEqual(await w.action('receipt',x),{})
    const reply=await w.start(x)
    await idle(w,reply.id)
    w.store.db.close();w=new Workbench(home)
    const reordered=Object.fromEntries(Object.entries(x).reverse())
    assert.deepEqual(await w.action('receipt',reordered),reply)
    assert.deepEqual(await w.start(reordered),reply)
    for(const change of [{scenario:'command'},{criteria:'Different'},{auto:false},{refs:['other']},
        {project:'elsewhere'},{command:{max:4}},{items:[{text:'Other'}]},{head:'changed'}]){
      await assert.rejects(w.start({...x,...change}),/提交内容/)
      await assert.rejects(w.action('receipt',{...x,...change}),/提交内容/)
    }
    assert.equal(w.state.batches.length,1)
    assert.ok(!JSON.stringify(w.view).includes(w.state.requestHashes![x.nonce]))
    delete w.state.requestHashes
    await assert.rejects(w.start(x),/提交内容/)
    assert.equal(w.state.batches.length,1)
  }finally{w.store.db.close()}
})

test('a failed dispatch write leaves no successful receipt or orphaned signature',async()=>{
  const w=new Workbench(folder())
  try{
    const x=start(),log=w.store.log.bind(w.store)
    w.store.log=()=>{throw Error('write failed')}
    await assert.rejects(w.start(x),/write failed/)
    assert.deepEqual(w.state.batches,[])
    assert.deepEqual(w.state.receipts,{})
    assert.equal(w.state.requestHashes?.[x.nonce],undefined)
    w.store.log=log
    const reply=await w.start(x)
    await idle(w,reply.id)
    assert.deepEqual(w.receipt(x),reply)
  }finally{w.store.db.close()}
})

test('a stale tab cannot merge, rerun, archive or deliver over a new acceptance record',async()=>{
  const w=new Workbench(folder())
  try{
    const {id}=await w.start(start())
    const b=await idle(w,id),c=b.candidate!
    const ref={id,confirm:true,key:c.key,sha:c.rev!.sha}
    const old={...ref,changeKey:current(w,id)}
    await w.action('evidence',{...ref,index:0,type:'manual',note:'First observation'})
    const first={...ref,changeKey:current(w,id),evidenceKey:c.evidenceKey}
    await w.action('evidence',{...first,index:0,type:'test',note:'Latest observation'})
    for(const x of [old,first]){
      await assert.rejects(w.action('integrate',{...x,selected:[0,1]}),/已变化/)
      await assert.rejects(w.action('retry',{...x,index:0,attempt:1}),/已变化/)
      await assert.rejects(w.action('archive',{...x,archived:true}),/已变化/)
      await assert.rejects(w.action('deliver',{...x,evidenceKey:c.evidenceKey}),/已变化/)
    }
    assert.equal(b.candidate,c)
    assert.equal(c.evidence![0].note,'Latest observation')
    assert.equal(b.tasks[0].attempt,1)
    assert.ok(!b.archived&&!c.branch)
    const newKey=current(w,id)
    const result=await w.action('deliver',{...ref,evidenceKey:c.evidenceKey,changeKey:newKey}) as {branch:string}
    const repo=w.project(b.project).root
    assert.equal(await git(repo,['rev-parse',result.branch]),ref.sha)
    assert.equal(await git(repo,['rev-parse','HEAD']),b.head)
    await assert.rejects(w.action('deliver',{...ref,evidenceKey:c.evidenceKey,changeKey:newKey}))
  }finally{w.store.db.close()}
})

test('a stale stop cannot cancel the next attempt, and an up-to-date request works',async()=>{
  const w=new Workbench(folder())
  try{
    const {id}=await w.start(start())
    const b=await idle(w,id),prior=b.controlKey
    w.paused=true
    await w.action('retry',{id,changeKey:current(w,id),index:0,attempt:1})
    assert.notEqual(prior,b.controlKey)
    await assert.rejects(w.action('cancel',{id,controlKey:prior}))
    assert.equal(b.tasks[0].stage,'queued')
    await w.action('cancel',{id,controlKey:b.controlKey})
    assert.equal(b.tasks[0].stage,'cancelled')
  }finally{w.store.db.close()}
})

test('receipt lookup is read only, localized and never triggers an agent or duplicates a group',async()=>{
  const app=await serve(folder(),0,0)
  try{
    const call=async(op:string,x:unknown,lang='zh')=>fetch(app.origin+'/api/'+op,{method:'POST',
      headers:{Origin:app.origin,'Content-Type':'application/json','X-Qunzhou':'1','X-QZ-Lang':lang},body:JSON.stringify(x)})
    const x=start()
    assert.deepEqual(await (await call('receipt',x)).json(),{})
    assert.equal(app.w.state.batches.length,0)
    const {id}=await (await call('start',x)).json() as {id:string}
    await idle(app.w,id)
    const tick=app.w.store.tick
    for(const lang of ['zh','en']){
      assert.deepEqual(await (await call('receipt',x,lang)).json(),{id})
      for(const [op,body] of [['start',{...x,criteria:'private-change'}],['integrate',{id,selected:[0,1]}]] as const){
        const r=await call(op,body,lang)
        assert.ok(!r.ok)
        const data=await r.json() as {error:string}
        assert.deepEqual(Object.keys(data),['error'])
        assert.ok(!data.error.includes('private-change'))
        assert.equal(/[\u4e00-\u9fff]/.test(data.error),lang==='zh')
      }
    }
    assert.equal(app.w.store.tick,tick)
    assert.equal(app.w.state.batches.length,1)
  }finally{await app.close()}
})
