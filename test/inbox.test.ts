import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { testDirectory } from './support.ts'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { serve } from '../src/server.ts'
import { Inbox,mention,slackConfig } from '../src/inbox.ts'
import { Workbench } from '../src/workbench.ts'
import { seed,example } from '../src/lab.ts'
const home=()=>mkdtempSync(join(testDirectory(),'inbox-'))
const options={team:'T1',user:'U1',channel:'C1',credential:'unused'}
const frame={type:'events_api',payload:{type:'event_callback',team_id:'T1',event_id:'Ev1',event:{type:'app_mention',user:'U1',channel:'C1',text:'<@B1> fix validation'}}}
function request(root:string,op:string,data:any={},device='',origin=root){
  return fetch(root+'/api/'+op,{method:'POST',body:JSON.stringify(data),headers:{
    'Content-Type':'application/json','Origin':origin,'X-Qunzhou':'1','X-Device':device}})
}
test('cross-origin, path, body and method boundaries',async t=>{
  const app=await serve(home(),0,0)
  t.after(()=>app.close())
  assert.equal((await request(app.origin,'view',{},'','https://unrelated.invalid')).status,403)
  assert.equal((await fetch(app.origin+'/api/view')).status,404)
  assert.equal((await fetch(app.origin+'/src/server.ts')).status,404)
  assert.equal((await request(app.origin,'project',{root:'//invalid/share'})).status,400)
  const bad=await request(app.origin,'invalid',{input:'private example data'})
  assert.equal(bad.status,400)
  assert.doesNotMatch(await bad.text(),/private example data|stack|Error:/)
  assert.equal((await request(app.origin,'view',{text:'a'.repeat(65000)})).status,400)
  const good=await request(app.origin,'view')
  assert.equal(good.status,200)
  assert.match(good.headers.get('content-security-policy')!,/frame-ancestors 'none'/)
  assert.equal((await good.json()).links.slack,'off')
})
test('mobile pairing, replay, limited data, drafts, revocation and project boundary',async t=>{
  const app=await serve(home(),0,0)
  t.after(()=>app.close())
  const path=home();await seed(path);const p=await app.w.add(path)
  const other=await app.w.start({nonce:randomUUID(),scenario:'checkout'})
  const r=await request(app.origin,'pair',{project:p.id,engine:'codex',direct:false})
  const url=new URL((await r.json()).link), code=url.hash.slice(1)
  const exchange=await request(url.origin,'exchange',{code})
  const {session}=await exchange.json()
  assert.ok(session)
  assert.equal((await request(url.origin,'exchange',{code})).status,400)
  const status=await request(url.origin,'view',{},session)
  const body=await status.json()
  assert.equal(body.batches.length,0)
  assert.equal(body.remaining,0)
  assert.equal(body.root,undefined)
  assert.equal((await request(url.origin,'diff',{id:other.id,index:0},session)).status,400)
  assert.equal((await request(url.origin,'project',{root:path},session)).status,400)
  assert.equal((await request(url.origin,'submit',{direct:true,text:'one',nonce:randomUUID()},session)).status,400)
  const item={text:'draft',nonce:randomUUID()}
  assert.equal((await request(url.origin,'submit',item,session)).status,200)
  assert.equal((await request(url.origin,'submit',item,session)).status,200)
  assert.equal(app.w.state.drafts.length,1)
  assert.equal((await request(app.origin,'unlink')).status,200)
  assert.equal((await request(url.origin,'view',{},session)).status,400)
  assert.equal((await request(url.origin,'view',{},'')).status,400)
})
test('Slack intake allowlist, duplicates, secrets and malformed events',async t=>{
  const w=new Workbench(home())
  t.after(()=>w.store.db.close())
  const box=new Inbox(w)
  assert.equal(slackConfig({}),undefined)
  for(const prop of ['team','user','channel'])assert.equal(mention(frame,{...options,[prop]:'x'}),undefined)
  for(const extra of [{bot_id:'bot'},{subtype:'edited'},{text:'<@B1> -----BEGIN PRIVATE KEY-----'},{text:'hello'}]){
    const f=structuredClone(frame);Object.assign(f.payload.event,extra);assert.equal(mention(f,options),undefined)
  }
  await box.receive(frame,options);await box.receive(frame,options)
  assert.equal(w.state.drafts.length,1)
  assert.equal(w.state.batches.length,0)
  assert.equal(w.state.drafts[0].text,'[Slack] fix validation')
})
test('time-limited direct dispatch uses fixed project, test mode and engine with mock executor',async t=>{
  const calls:string[]=[]
  const w=new Workbench(home(),async(engine,cwd)=>{calls.push(engine);example(cwd,'checkout',0);return ''})
  t.after(()=>w.store.db.close())
  if(!w.tools.codex){t.skip('Codex CLI discovery unavailable');return}
  const box=new Inbox(w)
  const root=home();await seed(root);const p=await w.add(root)
  const data={project:p.id,engine:'codex',direct:true,confirm:true}
  assert.throws(()=>box.configure('grant',data))
  box.slack='online'
  box.configure('grant',data)
  const access=box.grant!
  assert.equal(access.remaining,5)
  const msg=structuredClone(frame)
  await box.receive(msg,options);await box.receive(msg,options)
  assert.equal(access.remaining,4)
  assert.equal(w.state.drafts.length,0)
  assert.equal(w.state.batches[0].project,p.id)
  assert.equal(w.state.batches[0].test,'node')
  access.until=0
  msg.payload.event_id='Ev2';await box.receive(msg,options)
  assert.equal(w.state.drafts.length,1)
  for(let n=0;n<200 && w.view.batches[0].busy;n++)await wait(50)
  assert.deepEqual(calls,['codex'])
  assert.equal(w.state.batches[0].tasks[0].stage,'ready')
})
