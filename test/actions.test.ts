import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { testDirectory } from './support.ts'
import { busy } from '../src/flow.ts'
import { decisions, acceptanceDone } from '../src/decisions.ts'
import { criteria, preflight } from '../src/acceptance.ts'
import { pullStatus,pullDrafts,github,feishu } from '../src/connectors.ts'
import { captureSite,previewEnabled,screen } from '../src/preview.ts'
import { Workbench } from '../src/workbench.ts'
import { Inbox } from '../src/inbox.ts'
import { git } from '../src/git.ts'
import { seed } from '../src/lab.ts'
import type { Batch,Task,Candidate } from '../src/store.ts'

const folder=()=>mkdtempSync(join(testDirectory(),'actions-'))
const task=(stage:Task['stage']='ready',after:number[]=[]):Task=>({engine:'lab',text:'One',stage,attempt:1,notes:[],history:[],after,
  ...(stage==='ready'?{report:{status:'pass',elapsed:1},rev:{sha:'test',files:[],plus:1,minus:0}}:{})})
const batch=(id:string,tasks=[task()]):Batch=>({id,tasks,head:'h',project:'project',branch:'main',goal:'same',created:1,limit:1,test:'node',events:[]})
const candidate=(sha:string):Candidate=>({stage:'ready',key:sha,rev:{sha,files:[],plus:1,minus:0},selected:[0],report:{status:'pass',count:1,elapsed:2}})
const chain=()=>{
  const parent=batch('a'),child=batch('b')
  parent.candidate={...candidate('old'),followId:'b'}
  child.source={id:'a',sha:'old'}
  child.candidate=candidate('new')
  return {parent,child}
}
const actions=(...b:Batch[])=>decisions(b,()=>false).rows
const kinds=(...b:Batch[])=>actions(...b).map(a=>a.kind)

test('A01-A04 one repair chain yields zero, one, one, zero decisions',()=>{
  const {parent,child}=chain()
  child.tasks=[task('working')];delete child.candidate
  assert.deepEqual(kinds(parent,child),[])
  child.tasks=[task('failed')]
  assert.deepEqual(kinds(parent,child),['failure'])
  child.tasks=[task()];child.candidate=candidate('new')
  assert.deepEqual(kinds(parent,child),['delivery'])
  assert.equal(actions(parent,child)[0].id,child.id)
  child.candidate.branch='created'
  assert.deepEqual(kinds(parent,child),[])
  assert.equal(parent.candidate!.rev!.sha,'old')
})
test('A05-A07 shared blockage, running groups, stable sort and competing variants',()=>{
  const a=batch('first',[task('failed'),task('failed'),task('blocked',[0,1])]),b=batch('b',[task('failed')])
  b.project='other'
  const copy=structuredClone(a)
  const list=actions(b,a)
  assert.deepEqual(list.map(x=>x.id),['first','first','b'])
  assert.deepEqual(list[0].affected,[2])
  assert.deepEqual(list[0].resume,[])
  assert.deepEqual(list,actions(a,b))
  assert.deepEqual(a,copy)
  a.tasks[1]=task('working')
  assert.deepEqual(kinds(a),[])
  a.tasks[1]=task()
  assert.deepEqual(actions(a)[0].resume,[2])
  const variants=batch('alt',[task(),task()])
  assert.equal(decisions([variants],()=>true).rows[0].kind,'choices')
  assert.deepEqual(kinds(variants),['integration'])
})
test('A08 A10 A14 prioritize review, distinguish holds, interruptions and untested results',()=>{
  const b=batch('one')
  b.candidate=candidate('g')
  b.candidate.review={engine:'lab',status:'failed',findings:[],key:'r'}
  assert.deepEqual(kinds(b),['decision'])
  b.candidate.review.accepted=true
  assert.deepEqual(kinds(b),['delivery'])
  b.candidate.report!.status='none'
  assert.deepEqual(kinds(b),['diff'])
  delete b.candidate;b.tasks=[task('cancelled')]
  assert.equal(actions(b)[0].priority,9)
  b.tasks[0].message='上次运行中断，未自动重试。'
  assert.deepEqual(kinds(b),['interrupted'])
  b.held=true;b.tasks[0].stage='queued'
  assert.equal(actions(b)[0].priority,9)
  b.archived=true
  assert.deepEqual(kinds(b),[])
})
test('A11 A12 exact links only, multi-hop, broken chain, archive, cycles and alternatives',()=>{
  const {parent,child}=chain(),tail=batch('c')
  tail.source={id:'b',sha:'new'};tail.candidate=candidate('last')
  child.candidate!.followId='c'
  assert.deepEqual(actions(parent,child,tail).map(x=>x.id),['c'])
  tail.candidate.followId='a';parent.source={id:'c',sha:'last'}
  assert.equal(decisions([parent,child,tail],()=>false).hidden.size,0)
  assert.deepEqual(kinds(tail,child,parent),['broken'])
  delete tail.candidate.followId;delete parent.source
  tail.archived=true
  assert.deepEqual(kinds(parent,child,tail),['broken'])
  tail.archived=false;tail.project='elsewhere'
  assert.deepEqual(kinds(parent,child,tail),['broken','delivery'])
  tail.project='project';tail.source.sha='stale'
  assert.deepEqual(kinds(parent,child,tail),['broken','delivery'])
  child.candidate=candidate('different')
  assert.deepEqual(kinds(parent,child,tail),['delivery','delivery'])
})
test('review from an older tab cannot change a superseded candidate or follow an invalid link',async()=>{
  const w=new Workbench(folder())
  try{
    const {parent,child}=chain()
    parent.candidate!.review={key:'r',status:'issues',engine:'lab',findings:[]}
    w.state.batches.push(parent,child)
    const x={id:'a',key:'old',reviewKey:'r',sha:'old',confirm:true,engine:'lab'}
    assert.throws(()=>w.acceptReview(x))
    assert.throws(()=>w.review(x))
    assert.equal((await w.follow(x)).id,'b')
    child.archived=true
    await assert.rejects(w.follow(x))
    assert.equal(w.view.batches[0].flow.lane,'attention')
    assert.deepEqual(w.view.actions.map(a=>a.kind),['broken'])
    assert.equal(w.controllers.size,0)
  }finally{w.store.db.close()}
})
async function idle(w:Workbench,id:string){
  for(let i=0;i<800;i++){
    if(!busy(w.batch(id))&&!w.controllers.size)return w.batch(id)
    await wait(40)
  }
  assert.fail('Timed out')
}
test('A09 criteria and delivery guard persist, clear on re-merge and reject stale writes',async()=>{
  const home=folder()
  let w=new Workbench(home)
  try{
    assert.throws(()=>criteria('x'.repeat(241)))
    assert.throws(()=>criteria(Array.from({length:13},(_,i)=>String(i)).join('\n')))
    const {id}=await w.start({nonce:randomUUID(),scenario:'checkout',auto:true,criteria:'Check shipping\nCheck coupon\nCheck coupon'})
    let b=await idle(w,id)
    assert.equal(b.criteria?.length,2)
    const ref=()=>({id,key:b.candidate!.key,sha:b.candidate!.rev!.sha,confirm:true,evidenceKey:b.candidate!.evidenceKey})
    const first={...ref(),index:0,type:'test',note:'shipping'}
    assert.equal(kinds(b)[0],'evidence')
    await assert.rejects(w.deliver(ref()))
    await w.action('evidence',first)
    await assert.rejects(w.action('evidence',first))
    await assert.rejects(w.action('evidence',{...ref(),index:1,type:'screen',note:'missing'}))
    await w.action('evidence',{...ref(),index:1,type:'fail',note:'bad'})
    await assert.rejects(w.deliver(ref()))
    await w.action('evidence',{...ref(),index:1,type:'manual',note:'seen'})
    assert.equal(acceptanceDone(b),true)
    w.store.db.close();w=new Workbench(home);b=w.batch(id)
    assert.equal(kinds(b)[0],'delivery')
    const old=ref()
    w.integrate({id,selected:[0,1]});await idle(w,id)
    assert.equal(acceptanceDone(b),false)
    await assert.rejects(w.action('evidence',{...old,index:1,type:'manual',note:'old'}))
    await assert.rejects(w.deliver(old))
  }finally{w.store.db.close()}
})
test('A15 phone draft stays in its project and cannot approve or read another project',async()=>{
  const w=new Workbench(folder())
  try{
    const a=folder(),other=folder()
    await seed(a);await seed(other)
    const p=await w.add(a),q=await w.add(other)
    const box=new Inbox(w)
    box.draft('Feishu','other content','other-event',q.id,true)
    const session=box.exchange(box.configure('pair',{project:p.id,engine:'codex'}).code!).session
    const x={nonce:randomUUID(),lead:true,text:'Draft A'}
    await box.mobile('submit',x,session);await box.mobile('submit',x,session)
    const summary=JSON.stringify(await box.mobile('view',{},session))
    assert.ok(summary.includes('Draft A'))
    assert.ok(!summary.includes('other content')&&!summary.includes(JSON.stringify(a)))
    assert.equal(w.state.drafts.length,2)
    assert.equal(w.state.drafts[0].lead,true)
    assert.equal(w.state.batches.length,0)
    await assert.rejects(box.mobile('evidence',{id:'x'},session))
    await assert.rejects(box.mobile('deliver',{id:'x'},session))
    box.configure('unlink',{});await assert.rejects(box.mobile('view',{},session))
  }finally{w.store.db.close()}
})
test('project checks use committed files and distinguish a changed HEAD',async()=>{
  const p=folder();await seed(p)
  const head=await git(p,['rev-parse','HEAD'])
  const report=await preflight(p,head,'node')
  assert.equal(report.current,true);assert.equal(report.found,true)
  writeFileSync(join(p,'package.json'),'{"scripts":{"test":"unused"},"dependencies":{"x":"1"}}')
  assert.equal((await preflight(p,head,'npm')).found,false)
  await git(p,['commit','-am','update'])
  const later=await preflight(p,head,'npm')
  assert.equal(later.current,false);assert.equal(later.script,true);assert.equal(later.dependencies,true)
})
test('preview captures real Git snapshots, checks clipping and selector, rejects invalid input',async t=>{
  if(!previewEnabled())return t.skip('Optional browser component unavailable')
  const repo=folder(),home=folder()
  await seed(repo)
  writeFileSync(join(repo,'index.html'),'<link rel="stylesheet" href="app.css"><button id="go">Continue</button>')
  writeFileSync(join(repo,'app.css'),'body{width:830px}#go{display:none}')
  await git(repo,['add','.']);await git(repo,['commit','-m','base'])
  const base=await git(repo,['rev-parse','HEAD'])
  writeFileSync(join(repo,'app.css'),'body{margin:0}#go{display:block}')
  await git(repo,['commit','-am','fix'])
  const sha=await git(repo,['rev-parse','HEAD'])
  await assert.rejects(captureSite(repo,home,base,sha,'../index.html',''))
  const result=await captureSite(repo,home,base,sha,'index.html','#go')
  assert.deepEqual(result.frames.map(f=>f.visible),[false,true,false,true])
  assert.deepEqual(result.frames.map(f=>f.overflow),[false,false,true,false])
  assert.ok(result.frames.every(f=>!f.missing))
  assert.match(screen(home,result,1).src,/^data:image\/png;base64,iVBOR/)
  assert.throws(()=>screen(home,result,9))
  await assert.rejects(captureSite(repo,home,base,sha,'absent.html',''))
})
const project={id:'p',root:testDirectory(),name:'sample',head:'head',branch:'main'}
test('GitHub requires matching branch and commit, accepts read-only data and ignores older reviews',async()=>{
  const repo='example/demo',sha='a'.repeat(40),branch='qunzhou/sample'
  const config=github(project,{QZ_GITHUB_ROOT:project.root,QZ_GITHUB_REPO:repo})!
  assert.equal(github(project,{QZ_GITHUB_ROOT:join(project.root,'x'),QZ_GITHUB_REPO:repo}),undefined)
  const response={number:4,base:{repo:{full_name:repo}},head:{repo:{full_name:repo},ref:branch,sha}}
  const run={status:'completed',conclusion:'failure',head_sha:sha,name:'private-meta'}
  const reviews=[{state:'CHANGES_REQUESTED',user:{id:1},body:'private-body',commit_id:'old'}]
  const mock:typeof fetch=async(url,opts)=>{
    assert.equal(opts?.method||'GET','GET')
    assert.equal(opts?.redirect,'error')
    const u=String(url)
    return Response.json(u.includes('/reviews?')?reviews:u.includes('/pulls/')?response:
      u.includes('/check-runs?')?{total_count:1,check_runs:[run]}:{sha,statuses:[]})
  }
  const loaded=await pullStatus(config,4,branch,sha,mock)
  assert.equal(loaded.status,'failed');assert.equal(loaded.failed,1)
  assert.ok(!JSON.stringify(loaded).includes('private-'))
  run.conclusion='success'
  assert.equal((await pullStatus(config,4,branch,sha,mock)).status,'ok')
  reviews[0].commit_id=sha
  assert.equal((await pullStatus(config,4,branch,sha,mock)).status,'changes')
  await assert.rejects(pullStatus(config,4,branch,'b'.repeat(40),mock))
  await assert.rejects(pullStatus(config,4,'other',sha,mock))
  await assert.rejects(pullStatus(config,4,branch,sha,async()=>new Response('private-body',{status:429})),/读取失败/)
  await assert.rejects(pullStatus(config,4,branch,sha,async()=>{throw Error('diagnostic')}),/读取失败/)
})
test('Feishu only accepts a matching sender and project, fresh text and an explicit task prefix',async()=>{
  const opts=feishu(project,{QZ_FEISHU_ROOT:project.root,QZ_FEISHU_APP_ID:'test',QZ_FEISHU_SECRET:'test',
    QZ_FEISHU_CHAT:'chat',QZ_FEISHU_SENDER:'sender'})!
  const row={message_id:'demo',chat_id:'chat',msg_type:'text',sender:{id:'sender',sender_type:'user',id_type:'open_id'},
    create_time:String(Date.now()),body:{content:JSON.stringify({text:'/qz fix cart'})}}
  const mock:typeof fetch=async(url,opts)=>{
    assert.equal(opts?.redirect,'error')
    if(opts?.method==='POST')return Response.json({code:0,tenant_access_token:'mock'})
    assert.ok(String(url).includes('container_id=chat'))
    return Response.json({code:0,data:{items:[row,row,...[{chat_id:'other'},{sender:{id:'unknown'}},{deleted:true},
      {create_time:'1'},{msg_type:'image'},{updated:true},{body:{content:'{"text":"chat only"}'}}].map((item,i)=>({...row,message_id:String(i),...item}))]}})
  }
  const drafts=await pullDrafts(opts,mock)
  assert.equal(drafts.length,1);assert.equal(drafts[0][1],'fix cart')
  assert.equal(drafts[0][0],(await pullDrafts(opts,mock))[0][0])
  assert.ok(!drafts[0][0].includes('demo'))
  await assert.rejects(pullDrafts(opts,async()=>Response.json({code:123,msg:'private-diagnostic'})),/读取失败/)
})

test('manual sync persists only verified summaries, and draft reads do not start tasks',async()=>{
  const home=folder(),root=folder()
  await seed(root)
  let w=new Workbench(home)
  const original=globalThis.fetch,env=process.env
  try{
    const p=await w.add(root),box=new Inbox(w),repo='example/fixture',branch='qunzhou/check'
    process.env={...env,QZ_FEISHU_ROOT:root,QZ_FEISHU_APP_ID:'test',QZ_FEISHU_SECRET:'test',
      QZ_FEISHU_CHAT:'chat',QZ_FEISHU_SENDER:'sender',QZ_GITHUB_ROOT:root,QZ_GITHUB_REPO:repo,QZ_GITHUB_TOKEN:''}
    const item={message_id:'msg',chat_id:'chat',msg_type:'text',sender:{id:'sender',sender_type:'user',id_type:'open_id'},
      create_time:String(Date.now()),body:{content:JSON.stringify({text:'/qz adjust mobile'})}}
    const chat:typeof fetch=async(u,opts)=>Response.json(opts?.method==='POST'?{code:0,tenant_access_token:'local-fixture'}:
      {code:0,data:{items:[item]}})
    const button={project:p.id,confirm:true}
    await assert.rejects(box.importChat({...button,confirm:false},chat))
    assert.equal((await box.importChat(button,chat)).count,1)
    assert.equal((await box.importChat(button,chat)).count,0)
    assert.equal(w.state.drafts.length,1)
    assert.equal(w.state.drafts[0].project,p.id)
    assert.equal(w.state.drafts[0].lead,true)
    assert.equal(w.state.batches.length,0)
    const b=batch('status')
    b.project=p.id;b.candidate={...candidate(p.head),branch}
    w.state.batches.push(b)
    const args={id:b.id,sha:p.head,key:p.head,number:8,confirm:true}
    const statuses=[{id:1,state:'failure',description:'private-diagnostic'},{id:1,state:'failure'},{id:2,state:'failure'}]
    const pr={number:8,head:{repo:{full_name:repo},ref:branch,sha:p.head},base:{repo:{full_name:repo}}}
    globalThis.fetch=async url=>{
      const u=String(url)
      return Response.json(u.includes('/reviews?')?[]:u.includes('/pulls/')?pr:u.includes('/check-runs?')?
        {total_count:0,check_runs:[]}:{sha:p.head,statuses})
    }
    await assert.rejects(w.action('syncPr',{...args,confirm:false}))
    await w.action('syncPr',args)
    assert.equal(w.view.actions[0].kind,'remote')
    assert.equal(b.candidate.remote?.failed,2)
    assert.equal(w.view.actions.length,2)
    const r=b.candidate.remote!
    const update={...args,problem:r.problems[0].key,at:r.at}
    await w.action('readFeedback',update)
    await assert.rejects(w.action('readFeedback',update))
    await w.action('syncPr',args)
    assert.equal(w.view.actions.length,1)
    statuses[0].id=3;statuses[1].id=3
    await w.action('syncPr',args)
    assert.equal(w.view.actions.length,2)
    pr.head.sha='changed'
    await assert.rejects(w.action('syncPr',args))
    w.store.db.close();w=new Workbench(home)
    assert.equal(w.batch(b.id).candidate?.remote?.offline,true)
    assert.equal(w.batch(b.id).candidate?.remote?.number,8)
    assert.ok(!/private-diagnostic|local-fixture/.test(JSON.stringify(w.state)))
  }finally{globalThis.fetch=original;process.env=env;w.store.db.close()}
})
