import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { testDirectory } from './support.ts'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { serve } from '../src/server.ts'
import { seed } from '../src/lab.ts'
const home=()=>mkdtempSync(join(testDirectory(),'pairing-'))
function request(root:string,op:string,data:any={},device='',origin=root){
  return fetch(root+'/api/'+op,{method:'POST',body:JSON.stringify(data),headers:{
    'Content-Type':'application/json','Origin':origin,'X-Qunzhou':'1','X-Device':device}})
}

test('pairing image is private to the creator and stale tabs cannot replace or unlink a new device',async t=>{
  const app=await serve(home(),0,0)
  t.after(()=>app.close())
  const path=home();await seed(path)
  const p=await app.w.add(path)
  const settings={project:p.id,engine:'codex'}
  const first=await (await request(app.origin,'pair',{...settings,previous:null})).json()
  const second=await (await request(app.origin,'pair',{...settings,previous:first.ref})).json()
  assert.notEqual(first.ref,second.ref)
  assert.ok(second.qr.startsWith('data:image/gif;base64,'))
  assert.ok(second.until>Date.now())
  const a=new URL(first.link),b=new URL(second.link)
  assert.equal((await request(a.origin,'exchange',{code:a.hash.slice(1)})).status,400)
  const summary=await (await request(app.origin,'view')).json()
  assert.equal(summary.links.phone.ref,second.ref)
  assert.equal(summary.links.phone.project,p.id)
  assert.ok(!JSON.stringify(summary).includes(b.hash.slice(1)))
  assert.ok(!JSON.stringify(summary).includes('data:image/'))
  for(const op of ['pair','unlink']){
    assert.equal((await request(app.origin,op,{...settings,previous:first.ref})).status,400)
  }
  const {session}=await (await request(b.origin,'exchange',{code:b.hash.slice(1)})).json()
  assert.ok(session)
  assert.equal((await request(b.origin,'exchange',{code:b.hash.slice(1)})).status,400)
  assert.equal((await request(b.origin,'pair',settings,session)).status,400)
  assert.equal((await request(app.origin,'unlink',{previous:second.ref})).status,200)
  const last=await (await request(app.origin,'pair',settings)).json()
  app.inbox.pairing!.expire=0
  assert.equal((await request(b.origin,'exchange',{code:new URL(last.link).hash.slice(1)})).status,400)
  assert.equal(app.inbox.summary().phone,null)
})

test('mobile wait observes only its project, returns a changed view and stops at revocation',async t=>{
  const app=await serve(home(),0,0)
  t.after(()=>app.close())
  const path=home();await seed(path)
  const p=await app.w.add(path)
  const {link}=await (await request(app.origin,'pair',{project:p.id,engine:'codex'})).json()
  const {origin,hash}=new URL(link)
  const {session}=await (await request(origin,'exchange',{code:hash.slice(1)})).json()
  const first=await (await request(origin,'view',{},session)).json()
  assert.ok(first.validFor>0&&first.validFor<=3600000)
  assert.ok(first.cursor)
  const waiting=async()=>{
    for(let i=0;i<100&&!app.inbox.paired?.waiting;i++)await wait(20)
    assert.equal(app.inbox.paired?.waiting,1)
  }
  const current=request(origin,'view',{since:first.cursor},session)
  await waiting()
  app.inbox.draft('Slack','other project example',randomUUID())
  await wait(400)
  assert.equal(app.inbox.paired?.waiting,1)
  assert.equal((await request(origin,'submit',{text:'Example',nonce:randomUUID()},session)).status,200)
  const changed=await (await current).json()
  assert.notEqual(changed.cursor,first.cursor)
  assert.equal(changed.drafts.length,1)
  assert.ok(!JSON.stringify(changed).includes('other project example'))
  assert.equal((await request(origin,'view',{since:changed.cursor},'')).status,400)
  const pending=request(origin,'view',{since:changed.cursor},session)
  await waiting()
  app.inbox.configure('unlink',{})
  const refused=await pending
  assert.equal(refused.status,400)
  assert.deepEqual(await refused.json(),{error:'手机授权已失效。'})
})

test('revocation while a mobile diff is being read discards the pending result',async t=>{
  const app=await serve(home(),0,0)
  t.after(()=>app.close())
  const {w,inbox}=app
  const {id}=await w.start({scenario:'web',nonce:randomUUID()})
  for(let n=0;n<400&&w.view.batches[0].busy;n++)await wait(50)
  const b=w.batch(id)
  assert.ok(b.candidate?.rev)
  const {session}=inbox.exchange(inbox.configure('pair',{project:b.project,engine:'codex'}).code!)
  const pending=inbox.mobile('diff',{id,index:'candidate',sha:b.candidate.rev.sha},session)
  inbox.configure('unlink',{})
  await assert.rejects(pending,/手机授权已失效/)
})
