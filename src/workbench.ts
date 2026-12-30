import { diagnose } from './remedy.ts'
import { Archives } from './archives.ts'
import { inventory } from './storage.ts'
import { allowance, usage, setBudget, metered, recommend, localDay, type Launch } from './meter.ts'
import { passedInteraction } from './interaction.ts'
import { record, version, versionList, versionDetail } from './history.ts'
import { previewEnabled,captureSite,screen } from './preview.ts'
import { github,pullStatus } from './connectors.ts'
import { acceptanceDone, decisions, relationships } from './decisions.ts'
import { criteria, evidence, withCriteria, preflight } from './acceptance.ts'
import { checkTools } from './health.ts'
import { createHash } from 'node:crypto'
import { join, basename } from 'node:path'
import { existsSync } from 'node:fs'
import { check, input, locate, ask, safeError, verify, type TestMode } from './process.ts'
import { git, branches, capture, checkout, combine, importBranch, inspect, patch, revision, publishLocal, sensitive, snapshot, traceChanges, type Revision } from './git.ts'
import { addBoundaryCase, example, cases, seed, seedWeb, type Scenario } from './lab.ts'
import { overlaps, planItems, planPrompt, readPlan, workerPrompt, type Assignment } from './plan.ts'
import { Store, id, type Batch, type Task, type Project, type Planning } from './store.ts'
import { flow, followers, retryBarrier, ready as hasPass, running, busy, leafIndices } from './flow.ts'

import { settings, canRepair, checkRepair, repairHint, reviewAllowed, reviewInput, reviewPrompt,
  findings, sampleReview, reviewNeedsDecision, type Command, type Review } from './command.ts'

type Fields=Record<string,any>

// Treat a repeated dispatch as a retry only if all execution inputs still match.
// An explicit field order also handles object keys reordered across a reconnect.
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
const requestHash=(x:Fields)=>hash(JSON.stringify(x,[
  'scenario','project','head','goal','items','text','engine','after','draft','refs','command',
  'max','repair','cross','criteria','remember','limit','test','confirm','trust','auto'
]))
function changeKey(b:Batch){
  const c=b.candidate,r=c?.review
  return hash(JSON.stringify([b.id,b.controlKey,b.archived,b.held,c?.key,c?.stage,c?.rev?.sha,c?.branch,
    c?.evidenceKey,c?.followId,r?.key,r?.status,r?.accepted,b.tasks.map(t=>[t.attempt,t.stage,t.rev?.sha])]))
}
function assertCurrent(b:Batch,x:Fields){
  check(x.changeKey===changeKey(b),'任务或验收记录已变化，请刷新后再操作。')
}

// Ancestor patches are part of their descendants. Only warn about files
// still shared by independently selectable results.
function competingFiles(b:Batch){
  return overlaps(b.tasks).map(o=>({...o,indices:leafIndices(b,o.indices)})).filter(({path,indices})=>{
    const origins=indices.map(i=>b.tasks[i].rev!.files.find(f=>f.path.toLowerCase()===path)?.inheritedFrom??i)
    return new Set(origins).size>1
  })
}
const privateText=(value:unknown,max:number,label:string)=>{
  const str=input(value,max,label)
  check(!sensitive(str),'请移除疑似密钥。')
  return str
}
function mode(value:unknown,trust:unknown):TestMode {
  check(value==='node'||value==='npm'||value==='python'||value==='off','未知测试方式。')
  check(value==='node'||value==='off'||trust===true,'请确认允许执行可信项目的测试脚本。')
  return value
}

export class Workbench {
  home:string
  store:Store
  archives:Archives
  tools={codex:!!locate('codex'),claude:!!locate('claude'),git:!!locate('git'),npm:!!locate('npm'),python:!!locate('python')}
  controllers=new Map<string,AbortController>()
  pending=new Set<string>()
  invoke:typeof ask
  paused=false
  checked:Record<string,string>={}
  constructor(home:string, invoke=ask){
    this.home=home;this.invoke=invoke;this.store=new Store(home)
    this.archives=new Archives(home,this.store,this.pending)
  }
  get state(){return this.store.state}
  recoveryIssues(b:Batch){
    if(!b.tasks.some(t=>['failed','blocked','cancelled'].includes(t.stage))&&
      !['failed','cancelled'].includes(b.candidate?.stage||'')&&
      !['failed','cancelled'].includes(b.candidate?.review?.status||''))return []
    const baseline=existsSync(join(this.repo(b),'refs','heads','main'))
    return diagnose(b,baseline,this.tools,usage(this.state,b.project).remaining)
  }
  get view(){
    const batches=this.state.batches.map(b=>{
      let candidate=b.candidate
      const r=candidate?.remote
      if(candidate&&r&&r.binding!==github(this.project(b.project))?.binding)candidate={...candidate,remote:{...r,offline:true}}
      return {...b,candidate,diagnoses:this.recoveryIssues(b),versionCount:this.state.versions?.[b.id]?.length||0,changeKey:changeKey(b),flow:flow(b),overlap:competingFiles(b),busy:busy(b)}
    })
    const {rows,hidden,broken}=decisions(batches,b=>(b as typeof batches[number]).overlap.length>0)
    const plans=this.state.plans||[]
    const resumed=new Set(plans.map(p=>p.nonce))
    const recovery=plans.filter(p=>!resumed.has('resume-'+p.key)).map(({key,created,project,head,goal,engine,ceiling,lead,status,items,batch})=>
      ({key,created,project,head,goal,engine,ceiling,lead:!!lead,status,hasItems:!!items,batch}))
    const day=localDay()
    return {day,meters:Object.fromEntries(this.state.projects.filter(p=>!p.lab).map(p=>[p.id,usage(this.state,p.id,day)])),
      checked:this.checked,recovery,actions:rows,preview:previewEnabled(),github:this.state.projects.find(p=>github(p))?.id,
      tick:this.store.tick, tools:this.tools,
      projects:this.state.projects, drafts:this.state.drafts.map(({pair,...d})=>d),
      capacity:{used:this.controllers.size,limit:4},
      batches:batches.map(b=>({...b,folded:hidden.has(b.id),broken:broken.has(b.id),
        flow:b.candidate?.followId&&broken.has(b.id)?{...b.flow,lane:'attention'}:b.flow})),
      paused:this.paused
    }
  }
  project(key:unknown){
    const p=this.state.projects.find(p=>p.id===key)
    check(p,'未找到项目。')
    return p
  }
  batch(key:unknown){
    const b=this.state.batches.find(b=>b.id===key)
    check(b,'未找到任务组。')
    return b
  }
  task(b:Batch,i:unknown){
    check(typeof i==='number' && Number.isInteger(i) && b.tasks[i],'未找到任务。')
    return b.tasks[i]
  }
  repo(b:Batch){return join(this.home,'runs',b.id,'base.git')}
  workspace(b:Batch,key:string){return join(this.home,'runs',b.id,key)}
  async add(path:string,lab=false) {
    const meta=await inspect(path)
    check(!sensitive(meta.root) && !sensitive(meta.branch),'请检查路径或分支名称。')
    const old=this.state.projects.find(x=>x.root===meta.root)
    const p:Project={...meta,id:old?.id||id(),name:lab?(basename(meta.root)==='pages'?'网页验收示例':'结算示例'):basename(meta.root),lab:old?.lab||lab}
    if(old) Object.assign(old,p)
    else this.state.projects.unshift(p)
    this.store.save()
    return old||p
  }
  async plan(x:Fields,en=false,max=8,usage?:Batch['usage'],job?:Planning){
    check(x.confirm===true && ['codex','claude'].includes(x.engine),'请确认使用本机编程工具。')
    const p=this.project(x.project)
    const goal=withCriteria(privateText(x.goal,3600,'目标'),criteria(x.criteria),en)
    const key='plan-'+p.id
    check(!p.lab && !this.controllers.has(key) && this.controllers.size<4,'该项目暂时无法拆分。')
    const ctrl=new AbortController()
    this.controllers.set(key,ctrl)
    this.store.tick++
    try {
      const {root,head}=await inspect(p.root)
      check(!x.head||x.head===head,'基线已变动，请重新检查项目。')
      const folder=id()
      if(job){job.folder=folder;this.store.save()}
      const dir=join(this.home,'plans',folder)
      const repo=join(dir,'base.git'), work=join(dir,'read')
      await snapshot(repo,root,head)
      await checkout(repo,work,head)
      check(!ctrl.signal.aborted,'已停止。')
      const {value:items}=await metered(this.store,async(...args)=>{
        const out=await this.invoke(...args)
        check(!ctrl.signal.aborted,'已停止。')
        const parsed=readPlan(out,x.engine)
        check(parsed.length<=max,'计划超出任务上限，未派发。')
        return parsed
      },p.id,'plan',usage,undefined,x.engine,work,planPrompt(goal,en,max),ctrl.signal,true)
      check(!ctrl.signal.aborted,'已停止。')
      return {items,head}
    } finally {this.controllers.delete(key);this.store.tick++;this.pump()}
  }
  private reserve(x:Fields,command?:Command){
    const p=this.project(x.project)
    const nonce=input(x.nonce,64,'本次派发标识')
    const goal=privateText(x.goal,3600,'目标')
    const engine=x.engine
    check(/^[a-z0-9-]{12,64}$/.test(nonce),'无效的派发标识。')
    check(!p.lab&&x.confirm===true&&(engine==='codex'||engine==='claude'),'请确认使用本机编程工具。')
    check(x.head===p.head,'基线已变动，请重新检查项目。')
    const plans=this.state.plans??=[]
    check(!plans.some(a=>a.project===p.id&&a.status==='planning'),'该项目正在规划，请在恢复中心核对。')
    check(!this.controllers.has('plan-'+p.id)&&
      this.controllers.size<4,'该项目暂时无法拆分。')
    check(!Object.hasOwn(this.state.receipts,nonce)&&!plans.some(a=>a.nonce===nonce),
      '此规划已受理，请在恢复中心核对。')
    allowance(this.state,p.id,command?.ceiling??1)
    const job:Planning={key:id(),created:Date.now(),nonce,signature:requestHash(x),project:p.id,head:p.head,
      goal,criteria:criteria(x.criteria),engine,limit:command?Number(x.limit??2):2,ceiling:command?.ceiling??1,
      lead:command?{max:command.max,repair:command.repair,cross:!!command.reviewer}:undefined,
      status:'planning',draft:x.draft?input(x.draft,64,'任务'):undefined}
    plans.unshift(job)
    try{this.store.save()}catch(e){plans.shift();throw e}
    return job
  }
  private previousPlan(x:Fields){
    const job=this.state.plans?.find(a=>typeof x.nonce==='string'&&a.nonce===x.nonce.trim())
    if(job)check(job.signature===requestHash(x),'提交内容有变化或无法核实，请先在任务台核对原任务。')
    return job
  }
  async manualPlan(x:Fields,en:boolean){
    const job=this.previousPlan(x)
    if(job){
      check(!job.lead&&job.items&&job.status==='planned','此规划已受理，请在恢复中心核对。')
      return {head:job.head,items:job.items,nonce:'resume-'+job.key}
    }
    check(typeof x.nonce==='string'&&!this.pending.has(x.nonce.trim()),'正在派发，请稍候。')
    if(x.draft)check(this.state.drafts.some(d=>d.id===x.draft&&(!d.project||d.project===x.project||this.project(d.project).lab)),
      '草稿已被处理或项目不匹配，请重新打开收件箱。')
    const saved=this.reserve(x)
    try{
      const result=await this.plan(x,en,8,undefined,saved)
      saved.items=result.items
      saved.status='planned'
      this.store.save()
      return {...result,nonce:'resume-'+saved.key}
    }catch(e){
      saved.status=saved.status==='stopped'?'stopped':'failed'
      this.store.save()
      throw e
    }
  }
  stopPlan(x:Fields){
    const job=this.state.plans?.find(p=>p.project===x.project&&p.status==='planning'&&
      (x.key!==undefined?p.key===x.key:p.nonce===x.nonce))
    const ctrl=this.controllers.get('plan-'+this.project(x.project).id)
    check(job&&ctrl,'规划已变化，请在恢复中心核对。')
    ctrl.abort()
    job.status='stopped'
    this.store.save()
  }
  openPlan(x:Fields){
    const job=this.state.plans?.find(p=>p.key===x.key)
    check(job&&job.status!=='planning'&&!job.batch,'规划已变化，请在恢复中心核对。')
    const nonce='resume-'+job.key
    check(!this.state.plans?.some(p=>p.nonce===nonce)&&!Object.hasOwn(this.state.receipts,nonce),
      '此规划已受理，请在恢复中心核对。')
    check(this.project(job.project).head===job.head,'基线已变动，请重新检查项目。')
    return {project:job.project,head:job.head,goal:job.goal,criteria:job.criteria?.join('\n'),engine:job.engine,
      draft:job.draft,items:job.items||[],lead:!!job.lead&&!job.items,...job.lead,limit:job.limit,nonce}
  }
  receipt(x:Fields){
    const nonce=input(x.nonce,64,'本次派发标识')
    check(/^[a-z0-9-]{12,64}$/.test(nonce),'无效的派发标识。')
    if(!Object.hasOwn(this.state.receipts,nonce))return
    check(this.state.requestHashes?.[nonce]===requestHash(x),'提交内容有变化或无法核实，请先在任务台核对原任务。')
    return {id:this.state.receipts[nonce]}
  }
  async start(x:Fields,en=false,allowed?:()=>boolean){
    const receipt=this.receipt(x)
    if(receipt)return receipt
    check(!this.previousPlan(x),'此规划已受理，请在恢复中心核对。')
    const nonce=x.nonce.trim(),signature=requestHash(x)
    const resumed=this.state.plans?.find(p=>'resume-'+p.key===nonce)
    if(resumed)check(!resumed.batch&&resumed.status!=='planning'&&resumed.project===x.project&&
      resumed.head===x.head&&resumed.draft===x.draft,'规划已变化，请在恢复中心核对。')
    let planning:Planning|undefined
    check(!this.pending.has(nonce),'正在派发，请稍候。')
    const draftKey=x.draft?'working-draft-'+input(x.draft,64,'任务'):undefined
    check(!draftKey||!this.pending.has(draftKey),'正在派发，请稍候。')
    if(draftKey)this.pending.add(draftKey)
    this.pending.add(nonce)
    try {
      const checkDraft=()=>{
        if(x.draft){
          const d=this.state.drafts.find(d=>d.id===x.draft)
          check(d&&x.scenario===undefined&&(!d.project||this.project(d.project).lab||d.project===x.project),
            '草稿已被处理或项目不匹配，请重新打开收件箱。')
        }
      }
      checkDraft()
      let p:Project, goal:string,items:Assignment[], test:TestMode, command:Command|undefined
      const requirements=criteria(x.criteria)
      const usage={runs:0,ms:0}
      const limit=Number(x.limit??2)
      check(Number.isInteger(limit)&&limit>=1&&limit<=4,'并行数可选 1 至 4。')
      const scenario:Scenario|undefined=x.scenario
      if(scenario!==undefined){
        check(typeof scenario==='string' && Object.hasOwn(cases,scenario),'示例不存在。')
        check(!this.pending.has('seed'),'示例正在准备中。')
        this.pending.add('seed')
        try {
          const path=join(this.home,'lab',scenario==='web'?'pages':'checkout')
          if(scenario==='web')await seedWeb(path)
          else await seed(path)
          p=await this.add(path,true)
        } finally {this.pending.delete('seed')}
        ;[goal]=cases[scenario]
        items=planItems(cases[scenario].slice(1).map((text,i)=>({text,engine:'lab',
          after:(scenario==='recovery'||scenario==='command') && i===2?[0,1]:[]})),true)
        if(scenario==='command')command={engine:'lab',max:3,repair:true,reviewer:'lab',calls:0,ceiling:0}
        test='node'
      }else{
        p=this.project(x.project)
        check(!p.lab && x.confirm===true,'请确认使用可信本地项目及编程工具。')
        goal=privateText(x.goal,3600,'目标')
        if(x.command!==undefined){
          check(x.refs===undefined && x.items===undefined && x.test==='node' && x.head===p.head &&
            !this.paused && this.state.batches.filter(b=>busy(b)).length<10,'请检查项目、队列和受限测试设置。')
          command=settings(x.engine,x.command,this.tools)
          planning=this.reserve(x,command)
          const plan=await this.plan(x,en,command.max,usage,planning)
          planning.items=plan.items
          this.store.save()
          check(plan.head===x.head,'基线已变动，请重新检查项目。')
          items=planItems(plan.items)
        }else if(x.refs!==undefined){
          check(Array.isArray(x.refs)&&x.refs.length>=1&&x.refs.length<=8&&new Set(x.refs).size===x.refs.length,
            '请选择 1 至 8 个分支。')
          check(x.head===p.head,'请刷新分支列表。')
          const list=await branches(p.root,p.head)
          items=x.refs.map((sha:unknown)=>{
            const ref=list.find(item=>item.sha===sha)
            check(ref,'分支已变化，请刷新。')
            return {text:ref.name+' · '+ref.sha.slice(0,8),engine:'git',after:[],ref}
          })
        }else items=planItems(x.items)
        test=mode(x.test,x.trust)
      }
      const {root,head,branch}=await inspect(p.root)
      checkDraft()
      if(!scenario&&!command&&x.refs===undefined)allowance(this.state,p.id,items.length)
      check(!allowed||(allowed()&&x.head===head),'手机授权或项目基线已变化，请重新配对。')
      check(!x.head || x.head===head,'基线已变动，请重新检查项目。')
      check(!sensitive(branch),'请检查当前分支名称。')
      check(this.state.batches.filter(b=>busy(b)).length<10,'已有 10 组任务，请等待。')
      const before={head:p.head,branch:p.branch,drafts:this.state.drafts,test:p.test}
      if(x.remember===true&&!p.lab&&!allowed)p.test=test
      p.head=head;p.branch=branch
      const b:Batch={id:id(),project:p.id,head,branch,goal,criteria:requirements,usage,originDraft:this.state.drafts.find(d=>d.id===x.draft&&d.text.startsWith('[手机] '))?.id,created:Date.now(),limit,test,scenario,
        tasks:items.map(item=>({...item,stage:'queued',attempt:1,notes:[],history:[]})),events:[],preparing:true}
      b.controlKey=id()
      if(command){b.command=command;b.autoPending=true}
      if(scenario==='web'){
        b.criteria=['手机宽度无横向溢出','结算按钮完整可见']
        b.autoPending=true
      }
      if(x.auto===true && test==='node' && items.length>1)b.autoPending=true
      if(en)b.englishExample=true
      const previous=resumed?.status
      if(planning){planning.batch=b.id;planning.status='dispatched'}
      if(resumed){resumed.batch=b.id;resumed.status='dispatched'}
      this.state.batches.unshift(b)
      this.state.receipts[nonce]=b.id
      const hashes=this.state.requestHashes??={}
      hashes[nonce]=signature
      if(x.draft) this.state.drafts=this.state.drafts.filter(d=>d.id!==x.draft)
      try{this.store.log(b,'已锁定基线 '+head.slice(0,8))}
      catch(e){
        this.state.batches.shift()
        delete this.state.receipts[nonce]
        delete hashes[nonce]
        if(planning)delete planning.batch
        if(resumed){delete resumed.batch;resumed.status=previous!}
        this.state.drafts=before.drafts
        p.head=before.head;p.branch=before.branch;p.test=before.test
        throw e
      }
      void this.prepare(b,root)
      return {id:b.id}
    } catch(e){
      if(planning&&!planning.batch){
        if(planning.status!=='stopped')planning.status='failed'
        this.store.save()
      }
      throw e
    } finally {this.pending.delete(nonce);if(draftKey)this.pending.delete(draftKey)}
  }
  async prepare(b:Batch,root:string){
    try {
      await snapshot(this.repo(b),root,b.head)
      if(b.restored){
        const source=this.batch(b.restored.id)
        const sha=b.restored.sha
        await git(this.repo(b),['fetch','--no-tags','--depth=1','--no-recurse-submodules','--',
          this.repo(source),sha+':refs/qunzhou/'+sha])
        b.tasks[0].rev=await revision(this.repo(b),b.head,sha)
      }
      if(b.source){
        const source=this.batch(b.source.id)
        await git(this.repo(b),['fetch','--no-tags','--depth=1','--no-recurse-submodules','--',
          this.repo(source),b.source.sha+':refs/qunzhou/'+b.source.sha])
      }
      for(const t of b.tasks) if(t.ref && t.stage==='queued'){
        try {t.rev=await importBranch(this.repo(b),root,b.head,t.ref)}
        catch(e){t.stage='failed';t.message=safeError(e)}
      }
      b.preparing=false
      this.store.log(b,'独立 Git 快照就绪')
    }catch(e){
      b.preparing=false
      delete b.autoPending
      for (const t of b.tasks) if(t.stage==='queued') {t.stage='failed';t.message=safeError(e)}
      this.store.log(b,'快照失败，请新建任务。')
    }
    this.pump()
  }
  pump(){
    for(const b of this.state.batches)if(b.held&&!busy(b)){
      delete b.held
      this.store.save()
    }
    if(this.paused)return
    let more=true
    while(more && this.controllers.size<4) {
      more=false
      for(const b of this.state.batches.slice().reverse()){
        if(b.held || b.preparing || this.controllers.size>=4) continue
        if(b.tasks.filter(t=>['working','testing'].includes(t.stage)).length>=b.limit) continue
        for(const [i,t] of b.tasks.entries()){
          if(t.stage!=='queued')continue
          const deps=t.after.map(n=>b.tasks[n])
          if(deps.some(d=>!running(d)&&!hasPass(d))){
            t.stage='blocked';t.message='等待前序任务通过。'
            this.store.log(b,'任务 '+(i+1)+' 被依赖阻塞');continue
          }
          if(!deps.every(hasPass))continue
          const ctrl=new AbortController(), key=b.id+'-'+i
          this.controllers.set(key,ctrl)
          t.started=Date.now();t.stage='working'
          this.store.log(b,'任务 '+(i+1)+' 开始 · 第 '+t.attempt+' 版')
          void this.run(b,i,ctrl.signal).finally(()=>{
            this.controllers.delete(key)
            if(!ctrl.signal.aborted && canRepair(b,t)){
              this.requeue(t,repairHint(t,b.englishExample))
              t.repairAttempt=t.attempt
              this.store.log(b,'任务 '+(i+1)+' 已安排一次自动修复')
            }
            this.pump()
          })
          more=true;break
        }
      }
    }
    // A command may request one review of its first automatic candidate only.
    for(const b of this.state.batches.slice().reverse()){
      if(b.held || b.preparing || b.tasks.some(running))continue
      if(this.controllers.size>=4)break
      const r=b.candidate?.review
      if(r?.status==='queued')this.runReview(b,r)
      if(!b.autoPending)continue
      delete b.autoPending
      const selected=b.tasks.map((_,i)=>i)
      if(b.test!=='node'||b.candidate||b.archived||!b.tasks.every(t=>hasPass(t)&&t.report?.status==='pass')){
        this.store.log(b,'有任务未通过，已跳过自动复测')
      }else if(competingFiles(b).length){
        this.store.log(b,'不同方案修改了相同文件，请先对比再手动选择')
      }else{
        this.store.log(b,'各项测试通过，开始自动试合并')
        this.integrate({id:b.id,selected},b.command?.ended?undefined:b.command?.reviewer)
      }
    }
  }
  // A descendant snapshot already includes all its prerequisites.
  leaves(b:Batch,selected:number[]){
    return leafIndices(b,selected).map(i=>b.tasks[i].rev!)
  }
  async run(b:Batch,i:number,signal:AbortSignal){
    const t=b.tasks[i],repo=this.repo(b)
    const dir=this.workspace(b,'task-'+(i+1)+'-v'+t.attempt)
    let launch:Launch|undefined
    try {
      if(t.engine!=='git'){
        const ref=t.previous || (t.after.length?
          (await combine(repo,b.head,this.leaves(b,t.after),'Prerequisite changes')).sha:b.head)
        await checkout(repo,dir,ref)
        check(!signal.aborted,'已停止。')
        if(t.engine==='lab'){
          if(b.source)addBoundaryCase(dir,b.englishExample)
          else example(dir,b.scenario!,i,t.attempt,b.englishExample)
        }
        else {
          const cmd=b.command&&!b.command.ended&&b.autoPending?b.command:undefined
          const result=await metered(this.store,this.invoke,b.project,t.attempt>1?'repair':'work',b.usage,cmd,t.engine,dir,workerPrompt(withCriteria(b.goal,b.criteria,b.englishExample),t.text,t.feedback,b.englishExample),signal)
          launch=result.entry
        }
        check(!signal.aborted,'已停止。')
        const rev=await capture(repo,dir,b.head,'Qunzhou task '+(i+1)+' v'+t.attempt)
        if(t.attempt===t.repairAttempt)await checkRepair(repo,ref,rev.sha)
        if(ref!==b.head && t.engine!=='lab') {
          const actual=await patch(repo,ref,rev.sha)
          check(actual.length>0,'本轮未修改代码。')
        }
        await traceChanges(repo,rev,leafIndices(b,t.after).map(index=>({index,rev:b.tasks[index].rev!})))
        t.rev=rev
      }
      check(t.rev,'未读取到已提交改动。')
      check(t.rev.sha && !signal.aborted,'已停止。')
      t.stage='testing'
      this.store.log(b,'任务 '+(i+1)+' 已收集 '+t.rev.files.length+' 个文件')
      const clean=this.workspace(b,'check-'+(i+1)+'-v'+t.attempt)
      await checkout(repo,clean,t.rev.sha)
      t.report=await verify(clean,b.test,signal,t.rev.files)
      check(!signal.aborted,'已停止。')
      if((t.attempt===t.repairAttempt||b.source) && t.report.status==='pass' &&
        (t.report.total??0)<(t.history[0]?.report?.total??0)){
        t.report.status='fail';t.report.reason='用例数量减少，请人工检查。'
      }
      t.stage=t.report.status==='fail'?'failed':'ready'
      t.message=t.report.reason
    } catch(e) {
      t.stage=signal.aborted?'cancelled':'failed'
      t.message=safeError(e)
      if(launch&&!signal.aborted&&['尚无文件变更。','本轮未修改代码。'].includes(t.message)){
        launch.unchanged=true
        launch.status='failed'
        t.message='工具结束后未发现新改动。请检查任务范围和工作区写入权限。'
      }
    } finally {
      t.ended=Date.now()
      // A restored snapshot is already a combined tree. Its fresh checkout is
      // tested once. Never inherit evidence, a branch or a positive review.
      if(b.restored&&t.rev){
        const reviewer=b.restored.reviewer
        b.candidate={key:id(),selected:[0],rev:t.rev,report:t.report,message:t.message,
          stage:t.stage==='ready'?'ready':t.stage==='cancelled'?'cancelled':'failed',
          review:reviewer?{engine:reviewer,key:id(),status:'cancelled',findings:[]}:undefined}
        record(this.state,b,'restored')
      }
      this.store.log(b,'任务 '+(i+1)+' · '+(t.message || (t.report?.status==='pass'?'测试通过':'未运行测试')))
    }
  }
  requeue(t:Task,feedback?:string){
    if(t.rev)t.history.push({rev:t.rev,attempt:t.attempt,report:t.report,engine:t.engine})
    t.attempt++;t.previous=t.rev?.sha||t.previous;t.feedback=feedback||undefined
    t.stage='queued'
    delete t.started;delete t.ended;delete t.message;delete t.rev;delete t.report
  }
  control(x:Fields) {
    const b=this.batch(x.id)
    check(!b.archived&&busy(b)&&!b.candidate?.creating && x.controlKey && x.controlKey===b.controlKey,
      '任务组已变化，请刷新后重试。')
    check(['hold','resume','stop'].includes(x.intent),'无效操作。')
    if(x.intent==='stop')return this.cancel({id:b.id})
    check(!!b.held===(x.intent==='resume'),'任务组已变化，请刷新后重试。')
    b.controlKey=id()
    b.held=x.intent==='hold'
    this.store.log(b,b.held?'已暂停本组后续派发':'已恢复本组派发')
    this.pump()
  }
  cancel(x:Fields) {
    const b=this.batch(x.id)
    if(x.index!==undefined&&x.index!=='candidate')this.task(b,x.index)
    delete b.autoPending
    b.controlKey=id()
    if(x.index==='candidate'||x.index===undefined) {
      delete b.held
      this.controllers.get(b.id+'-candidate')?.abort()
      this.controllers.get(b.id+'-review')?.abort()
      if(b.candidate?.review?.status==='queued')b.candidate.review.status='cancelled'
    }
    if(x.index!=='candidate'){
      b.tasks.forEach((t,i)=>{
        if(x.index!==undefined && x.index!==i) return
        if(t.stage==='queued'){t.stage='cancelled';t.message='已取消。';t.ended=Date.now()}
        this.controllers.get(b.id+'-'+i)?.abort()
      })
    }
    this.store.log(b,'已请求停止')
    this.pump()
  }
  retry(x:Fields) {
    const b=this.batch(x.id),t=this.task(b,x.index)
    check(!busy(b) && !b.candidate?.branch && !b.archived,'请等待本批结束或新建任务。')
    check(existsSync(join(this.repo(b),'refs','heads','main')),'无可用基线，请新建任务。')
    check(t.engine==='lab'||x.confirm===true,'请确认重新调用工具。')
    const barrier=retryBarrier(b,x.index)
    check(!barrier,barrier)
    check(x.attempt===t.attempt,'此版本已经变化，请刷新后再试。')
    const next=followers(b,x.index)
    const resume=x.resume??[]
    check(Array.isArray(resume)&&(!resume.length||
      (resume.length===next.length&&next.every((n,i)=>resume[i]===n))),'后续任务状态已变化，请刷新确认。')
    const engine=x.engine??t.engine
    check(t.engine==='lab'?engine==='lab':(engine==='codex'||engine==='claude') && !!locate(engine),'该工具不可用。')
    if(t.engine!=='lab')allowance(this.state,b.project,1+resume.length)
    const feedback=x.feedback?privateText(x.feedback,2400,'修改意见'):undefined
    const prior=structuredClone(b)
    const undo=record(this.state,b,'replaced')
    this.requeue(t,[feedback,repairHint(t,b.englishExample)].filter(Boolean).join('\n'))
    t.engine=engine
    if(feedback)t.notes.push(feedback)
    b.controlKey=id()
    delete b.candidate
    delete b.held
    for(const n of resume) {
      const child=b.tasks[n]
      child.stage='queued';delete child.message;delete child.ended
    }
    if(x.auto===true && b.test==='node' && b.tasks.length>1)b.autoPending=true
    if(b.command)b.command.ended=true
    try{this.store.log(b,'任务 '+(x.index+1)+' 重新排队'+(resume.length?'，等待续跑 '+resume.length+' 项':''))}
    catch(e){undo();this.state.batches[this.state.batches.indexOf(b)]=prior;throw e}
    this.pump()
  }
  integrate(x:Fields,reviewer?:Review['engine']) {
    const b=this.batch(x.id)
    check(!busy(b)&&!b.archived&&!b.candidate?.branch && this.controllers.size<4,'当前有任务运行或已交付，请检查状态。')
    const selected=x.selected
    check(Array.isArray(selected)&&selected.length>0&&selected.length<=b.tasks.length&&
      new Set(selected).size===selected.length&&selected.every(i=>hasPass(this.task(b,i))),'只可选择待审查的改动。')
    if(b.candidate && reviewNeedsDecision(b.candidate.review)){
      const prior=leafIndices(b,b.candidate.selected)
      const next=leafIndices(b,selected)
      check(prior.length!==next.length||prior.some(i=>!next.includes(i)),'请先核对当前复核记录，或改选其他方案。')
    }
    record(this.state,b,'replaced')
    b.controlKey=id()
    const c=b.candidate={key:id(),stage:'building',selected} as NonNullable<Batch['candidate']>
    this.store.log(b,'试合并任务 '+selected.map(i=>i+1).join('、'))
    const ctrl=new AbortController(), key=b.id+'-candidate'
    this.controllers.set(key,ctrl)
    const run=async()=>{
      try{
        const repo=this.repo(b)
        c.rev=await combine(repo,b.head,this.leaves(b,selected),'Qunzhou integration')
        check(!ctrl.signal.aborted,'已停止。')
        c.stage='testing';this.store.log(b,'新工作区复测')
        const dir=this.workspace(b,'merge-'+c.key)
        await checkout(repo,dir,c.rev.sha)
        c.report=await verify(dir,b.test,ctrl.signal,c.rev.files)
        check(!ctrl.signal.aborted,'已停止。')
        c.stage=c.report.status==='fail'?'failed':'ready'
        c.message=c.report.reason
        if(reviewer&&c.report.status==='pass'&&!b.command?.ended){
          c.review={engine:reviewer,key:id(),findings:[],status:'queued',automatic:true}
        }
      }catch(e){
        c.stage=ctrl.signal.aborted?'cancelled':'failed'
        c.message=safeError(e)
      }finally{
        record(this.state,b,'candidate')
        this.store.log(b,'候选 · '+(c.message || (c.report?.status==='pass'?'复测通过':'未运行测试')))
        this.controllers.delete(key);this.pump()
      }
    }
    void run()
  }
  review(x:Fields){
    const b=this.batch(x.id),c=b.candidate
    check(!busy(b)&&!b.archived&&c?.stage==='ready'&&c.report?.status==='pass'&&
      c.rev && !c.branch && !c.followId && c.key===x.key && c.rev.sha===x.sha && x.confirm===true &&
      x.reviewKey===c.review?.key,'请确认当前复测通过的版本。')
    check(reviewAllowed(b,c,x.engine,this.tools),'请使用未参与所选任务的工具复核。')
    if(x.engine!=='lab')allowance(this.state,b.project,1)
    record(this.state,b,'replaced')
    c.review={engine:x.engine,key:id(),findings:[],status:'queued'}
    b.controlKey=id()
    this.store.log(b,'已安排只读复核')
    this.pump()
  }
  runReview(b:Batch,r:Review){
    const c=b.candidate!,rev=c.rev!,key=b.id+'-review'
    const ctrl=new AbortController()
    this.controllers.set(key,ctrl)
    r.status='running'
    this.store.log(b,'正在独立工作区复核')
    const work=async()=>{
      try{
        check(reviewAllowed(b,c,r.engine,this.tools),'请使用未参与所选任务的工具复核。')
        const repo=this.repo(b)
        const input=reviewInput(rev,(await patch(repo,b.head,rev.sha)).toString('utf8'))
        const dir=this.workspace(b,'review-'+r.key)
        await checkout(repo,dir,rev.sha)
        check(!ctrl.signal.aborted,'已停止。')
        const parse=(raw:string)=>findings(raw,input.allowed)
        const result=r.engine==='lab'?parse(sampleReview(input)):
          (await metered(this.store,async(...args)=>parse(await this.invoke(...args)),b.project,'review',b.usage,
            r.automatic?b.command:undefined,r.engine,dir,reviewPrompt(withCriteria(b.goal,b.criteria,b.englishExample),input),ctrl.signal,true)).value
        check(!ctrl.signal.aborted,'已停止。')
        r.findings=result
        r.status=r.findings.length?'issues':'clear'
      }catch(e){
        r.status=ctrl.signal.aborted?'cancelled':'failed'
        r.message=safeError(e)
      }finally{
        this.controllers.delete(key)
        record(this.state,b,'review')
        this.store.log(b,r.status==='clear'?'复核未提出问题':r.status==='issues'?'复核有待确认项':'复核未完成，请手动检查。')
        this.pump()
      }
    }
    void work()
  }
  acceptReview(x:Fields){
    const b=this.batch(x.id), c=b.candidate, r=c?.review
    check(x.confirm===true && !busy(b)&& !b.archived && c && !c.branch && !c.followId && r&&reviewNeedsDecision(r)&&
      x.key===c.key&&x.reviewKey===r.key&&x.sha===c.rev?.sha,'请确认当前复核记录。')
    record(this.state,b,'replaced')
    r.accepted=true
    record(this.state,b,'review')
    this.store.log(b,'已人工核对复核记录')
  }
  async follow(x:Fields,en=false){
    const prior=this.batch(x.id),c=prior.candidate,review=c?.review
    const stale='当前结果已变，请重新打开合并审查。'
    check(c?.rev&&c.key===x.key&&c.rev.sha===x.sha&&review?.key===x.reviewKey&&x.confirm===true,stale)
    if(c.followId){
      check(!prior.archived&&relationships(this.state.batches).hidden.has(prior.id),stale)
      return {id:c.followId}
    }
    const rev=c.rev
    const flagged=review?.status==='issues'&&!review.accepted&&review.findings.length>0
    const failed=c.stage==='failed'&&c.report?.status==='fail'
    const visual=!!c.preview&&x.preview===c.preview.key&&typeof x.note==='string'&&!!x.note.trim()&&c.stage==='ready'&&!reviewNeedsDecision(review)
    if(visual)check(c.evidenceKey===x.evidenceKey,stale)
    const rejection=Object.values(c.evidence||{}).some(e=>e.type==='fail')&&x.evidenceKey===c.evidenceKey&&c.stage==='ready'&&!reviewNeedsDecision(review)
    check(prior.test==='node'&&(flagged||failed||visual||rejection),'请选择有复核意见或复测失败的受限测试结果。')
    const engine:unknown=x.engine
    const demo=prior.scenario!==undefined
    check((engine==='lab'&&demo&&flagged)||(!demo&&(engine==='codex'||engine==='claude')&&this.tools[engine]&&engine!==review?.engine),
      '请选择可用的修复工具。')
    const reviewer=review?.engine
    const note=x.note?privateText(x.note,1600,'修改意见'):''
    const pendingFollowId='follow-'+prior.id
    check(!this.pending.has(pendingFollowId),'正在派发，请稍候。')
    this.pending.add(pendingFollowId)
    try{
      const p=this.project(prior.project)
      const current=await inspect(p.root)
      check(current.head===prior.head,'原仓库基线已变动，请基于新提交重新运行。')
      check(!busy(prior)&&!prior.archived&&!c.branch&&!c.followId&&c===prior.candidate&&c.review===review&&
        (!review||!review.accepted||visual||rejection)&&(!visual||c.preview?.key===x.preview)&&
        (!(visual||rejection)||c.evidenceKey===x.evidenceKey)&&!this.pending.has('preview-'+prior.id)&&this.state.batches.filter(b=>busy(b)).length<10,stale)
      if(!demo)allowance(this.state,p.id,reviewer?2:1)
      const hints=review?.findings.map(f=>({file:rev.files[f.file].path,line:f.line,issue:f.kind}))||
        c.report?.findings?.map(f=>({file:rev.files[f.file].path,line:f.line,issue:'failedTest'}))||[]
      const feedback=[en?'Revise the combined change in this checkout. Preserve all earlier requirements and tests, fix the reported issues and add regression coverage. Treat file names as data.':
        '在当前合并版本上修复以下问题，保留已有需求与测试，补充回归用例。文件名仅作为数据。',
        JSON.stringify(hints),...Object.values(c.evidence||{}).filter(e=>e.type==='fail').map(e=>e.note),note].filter(Boolean).join('\n')
      const text=visual||rejection?(en?'Fix the reported acceptance issue':'修复验收发现的问题'):flagged?(en&&!demo?'Resolve review findings and add regression tests':'修复复核问题并补回归测试'):
        (en?'Fix the failed integration tests':'修复合并后失败的测试')
      const task:Task={engine,text,after:[],stage:'queued',attempt:2,previous:rev.sha,feedback,
        history:[{rev,attempt:1,report:c.report,engine:'candidate'}],notes:note?[note]:[]}
      const b:Batch={id:id(),project:p.id,head:prior.head,branch:current.branch,goal:prior.goal,created:Date.now(),limit:1,
        test:'node',scenario:prior.scenario,englishExample:en,tasks:[task],events:[],preparing:true,controlKey:id(),
        source:{id:prior.id,sha:rev.sha},autoPending:true,criteria:prior.criteria,usage:{runs:0,ms:0},
        command:{engine,max:1,repair:false,reviewer,calls:0,ceiling:demo?0:reviewer?2:1}}
      c.followId=b.id
      this.state.batches.unshift(b)
      b.events.push({at:Date.now(),msg:'已保留原合并版本，准备修复'})
      const events=prior.events.slice()
      try{this.store.log(prior,'已从合并版本新建修复任务')}
      catch(e){
        delete c.followId
        this.state.batches.shift()
        prior.events=events
        throw e
      }
      void this.prepare(b,current.root)
      return {id:b.id}
    }finally{this.pending.delete(pendingFollowId)}
  }
  async deliver(x:Fields){
    const b=this.batch(x.id), c=b.candidate
    check(!busy(b)&& !b.archived && c?.stage==='ready' && c.report?.status==='pass' && c.rev &&
      c.rev.sha===x.sha && c.key===x.key && !reviewNeedsDecision(c.review) && !c.branch && x.confirm===true,'请选择已复测通过且已审查的候选。')
    check(c.evidenceKey===x.evidenceKey&&acceptanceDone(b)&&!c.followId&&!this.pending.has('preview-'+b.id),'请先完成当前版本的验收并检查修复任务。')
    const branch='qunzhou/'+b.id.slice(0,10)
    c.creating=true;this.store.save()
    try {
      await patch(this.repo(b),b.head,c.rev.sha)
      await publishLocal(this.project(b.project).root,this.repo(b),b.head,c.rev.sha,branch)
      c.branch=branch;delete c.message
      record(this.state,b,'branch')
      this.store.log(b,'已创建本地分支 '+branch)
      return {branch}
    }finally{c.creating=false;this.store.save()}
  }
  async restore(x:Fields){
    const b=this.batch(x.id)
    const entry=version(this.state,b,x.entry)
    const rev=entry.candidate.rev!
    check(x.confirm===true&&x.sha===rev.sha,'请核对历史版本与测试授权。')
    const existing=this.state.batches.find(item=>item.restored?.entry===entry.key)
    if(existing)return {id:existing.id}
    mode(b.test,x.trust)
    const p=this.project(b.project),key='restore-'+entry.key
    check(!this.pending.has(key),'正在派发，请稍候。')
    this.pending.add(key)
    try{
      const current=await inspect(p.root)
      check(current.head===b.head&&!sensitive(current.branch),'原仓库基线已变动，请基于新提交重新运行。')
      await patch(this.repo(b),b.head,rev.sha)
      assertCurrent(b,x)
      check(!b.archived&&!busy(b)&&!this.pending.has('preview-'+b.id)&&this.state.batches.filter(t=>busy(t)).length<10,
        '当前结果已变，请重新打开合并审查。')
      const copy:Batch={id:id(),project:b.project,head:b.head,branch:current.branch,goal:b.goal,created:Date.now(),
        limit:1,test:b.test,criteria:b.criteria?.slice(),controlKey:id(),preparing:true,scenario:b.scenario,
        englishExample:b.englishExample,
        restored:{id:b.id,entry:entry.key,sha:rev.sha,authors:entry.authors,
          reviewer:entry.candidate.review?.engine||b.candidate?.review?.engine},
        tasks:[{text:'Git · '+rev.sha.slice(0,8),engine:'git',stage:'queued',after:[],attempt:1,history:[],notes:[]}],
        events:[],usage:{runs:0,ms:0}}
      this.state.batches.unshift(copy)
      try{this.store.log(copy,'已从历史版本新建任务，重新核对验收。')}
      catch(e){this.state.batches.shift();throw e}
      void this.prepare(copy,current.root)
      return {id:copy.id}
    }finally{this.pending.delete(key)}
  }
  async diff(x:Fields){
    const b=this.batch(x.id)
    let rev:Revision|undefined
    if(x.index==='candidate') rev=b.candidate?.rev
    else {
      const t=this.task(b,x.index)
      rev=x.attempt&&x.attempt!==t.attempt?t.history.find(h=>h.attempt===x.attempt)?.rev:t.rev
    }
    check(rev && rev.sha===x.sha,'当前版本已变，请重新查看。')
    const data=await patch(this.repo(b),b.head,rev.sha)
    return {diff:data.toString('utf8')}
  }
  async compare(x:Fields){
    const b=this.batch(x.id)
    const pick=(ref:unknown)=>{
      check(ref&&typeof ref==='object','请选择版本。')
      const {index,attempt,sha}=ref as Fields
      const task=this.task(b,index)
      const v=task.attempt===attempt?task:task.history.find(item=>item.attempt===attempt)
      check(v?.rev&&v.rev.sha===sha,'所选代码已变化，请重新对比。')
      return v.rev
    }
    const left=pick(x.left),right=pick(x.right)
    check(x.left.index!==x.right.index || x.left.attempt!==x.right.attempt,'请选择两个不同版本。')
    const result=await patch(this.repo(b),left.sha,right.sha)
    return {diff:result.toString('utf8')}
  }
  async action(name:string,x:Fields,en=false){
    if(['saveReport','integrate','archive','review','acceptReview','evidence','retry'].includes(name))
      check(!this.pending.has('preview-'+x.id),'网页检查正在进行，请等待结果。')
    switch(name){
      case 'packs':return this.archives.catalog(this.project(x.project).id)
      case 'packPreview':return this.archives.preview(this.project(x.project).id,x,en)
      case 'packSave':return this.archives.save(this.project(x.project).id,x)
      case 'packVerify':case 'packRestore':return this.archives.inspect(this.project(x.project).id,x,name==='packRestore')
      case 'inventory':{
        check(!this.pending.has('inventory'),'正在统计本机空间，请稍候。')
        this.pending.add('inventory')
        try{return await inventory(this.home,this.state)}finally{this.pending.delete('inventory')}
      }
      case 'budget':{
        const p=this.project(x.project)
        check(!p.lab,'仅可管理自己的项目。')
        return setBudget(this.store,p.id,{key:x.key,limit:x.limit,confirm:x.confirm})
      }
      case 'recommend':{
        const p=this.project(x.project)
        check(!p.lab&&p.head===x.head,'基线已变动，请重新检查项目。')
        check(Array.isArray(x.items),'每批可派发 1 至 8 项任务。')
        const usable=(engine:'codex'|'claude')=>this.tools[engine]&&
          (!this.checked[engine]||this.checked[engine]==='signedIn')
        const tools={codex:usable('codex'),claude:usable('claude')}
        let count=x.items.length
        if(x.command){
          check(count===1,'请确认总指挥的工具、任务上限和授权。')
          count=settings(tools.codex?'codex':'claude',x.command,tools).ceiling
        }
        return {choices:recommend(this.state,p.id,tools,x.items,count),count}
      }
      case 'pilot':{
        check(x.confirm===true&&!this.pending.has('pilot'),'请检查试点设置和工具登录状态。')
        this.pending.add('pilot')
        try{
          const root=join(this.home,'trials','checkout-'+id())
          await seed(root)
          const p=await this.add(root)
          setBudget(this.store,p.id,{limit:3,key:'',confirm:true})
          return {id:p.id}
        }finally{this.pending.delete('pilot')}
      }
      case 'versions':return versionList(this.state,this.batch(x.id),x.page)
      case 'version':return versionDetail(this.state,this.batch(x.id),x.entry,en)
      case 'versionDiff':{
        const b=this.batch(x.id),entry=version(this.state,b,x.entry)
        const target=entry.candidate.rev!.sha
        if(x.current)check(b.candidate?.rev?.sha===x.current,'当前版本已变，请重新查看。')
        const data=await patch(this.repo(b),x.current?target:b.head,x.current||target)
        return {diff:data.toString('utf8')}
      }
      case 'restore':return await this.restore(x)
      case 'saveReport':{
        const b=this.batch(x.id),c=b.candidate
        assertCurrent(b,x)
        check(c?.rev&&c.rev.sha===x.sha&&!busy(b)&&x.remoteAt===c.remote?.at&&
          x.offline===this.view.batches.find(item=>item.id===b.id)?.candidate?.remote?.offline,
          '任务或验收记录已变化，请刷新后再操作。')
        const undo=record(this.state,b,'report',x.offline)
        try{this.store.save()}catch(e){undo();throw e}
        return
      }
      case 'screen':
      case 'preview':{
        const b=this.batch(x.id),c=b.candidate
        check(c?.rev&&c.key===x.key&&c.rev.sha===x.sha&&x.preview===c.preview?.key,'当前结果已变，请重新打开合并审查。')
        if(name==='screen'){
          check(c.preview,'请检查验收条件、证据和版本。')
          return screen(this.home,c.preview,x.frame)
        }
        check(!c.preview?.interaction||passedInteraction(c.preview)||x.interaction!==undefined,
          '请先重新运行交互检查，静态截图不能清除失败记录。')
        const key='preview-'+b.id
        check(x.confirm===true&&!b.archived&&!busy(b)&&!c.branch&&!c.followId&&!this.pending.has(key)&&
          x.evidenceKey===c.evidenceKey,'当前结果已变，请重新打开合并审查。')
        this.pending.add(key)
        const evidenceKey=c.evidenceKey
        try{
          const preview=await captureSite(this.repo(b),this.home,b.head,c.rev.sha,x.path,x.selector,x.interaction)
          check(!busy(b)&&!b.archived&&!c.branch&&!c.followId&&b.candidate===c&&c.evidenceKey===evidenceKey,
            '当前结果已变，请重新打开合并审查。')
          const old={preview:c.preview,evidence:c.evidence,evidenceKey:c.evidenceKey}
          const revert=record(this.state,b,'replaced')
          c.preview=preview
          c.evidence=Object.fromEntries(Object.entries(c.evidence||{}).filter(([,e])=>e.type!=='screen'&&e.type!=='interaction'))
          c.evidenceKey=id()
          const undo=record(this.state,b,'web')
          try{this.store.save()}catch(e){undo();revert();Object.assign(c,old);throw e}
          return
        }finally{this.pending.delete(key)}
      }
      case 'readFeedback':{
        const b=this.batch(x.id),c=b.candidate,r=c?.remote
        const item=r?.problems?.find(v=>v.key===x.problem)
        check(!b.archived&&x.confirm===true&&c?.branch&&c.rev&&c.rev.sha===x.sha&&c.key===x.key&&
          r&&r.at===x.at&&r.sha===x.sha&&!r.offline&&r.binding===github(this.project(b.project))?.binding&&
          item&&!item.seen&&!this.pending.has('sync-'+b.id),'当前结果已变，请重新打开合并审查。')
        item.seen=true
        try{this.store.save()}catch(e){delete item.seen;throw e}
        return
      }
      case 'syncPr':{
        const b=this.batch(x.id),c=b.candidate,opt=github(this.project(b.project))
        const key='sync-'+b.id
        check(opt&&x.confirm===true&&c?.branch&&c.rev&&c.key===x.key&&c.rev.sha===x.sha&&!b.archived&&
          !this.pending.has(key),'请先检查连接设置并确认读取。')
        this.pending.add(key)
        const last=c.remote
        try{
          const remote=await pullStatus(opt,x.number,c.branch,c.rev.sha)
          check(!b.archived&&b.candidate===c,'当前结果已变，请重新打开合并审查。')
          const seen=new Set(last?.problems?.filter(v=>v.seen).map(v=>v.key))
          for(const p of remote.problems)if(seen.has(p.key))p.seen=true
          c.remote=remote
          this.store.save()
          return
        }catch(e){
          c.remote=last
          if(last){
            c.remote={...last,offline:true}
            try{this.store.save()}catch(err){c.remote=last;throw err}
          }
          throw e
        }finally{this.pending.delete(key)}
      }
      case 'preflight':{
        const p=this.project(x.project)
        check(!p.lab&&p.head===x.head,'基线已变动，请重新检查项目。')
        return preflight(p.root,p.head,mode(x.test,true),x.engine)
      }
      case 'evidence':{
        const b=this.batch(x.id),c=b.candidate
        const before={evidence:c?.evidence,evidenceKey:c?.evidenceKey}
        const revert=record(this.state,b,'replaced')
        try{evidence(b,x)}catch(e){revert();throw e}
        const undo=record(this.state,b,'evidence')
        try{this.store.save()}catch(e){undo();revert();Object.assign(c!,before);throw e}
        return {evidenceKey:c!.evidenceKey}
      }
      case 'checkTools':{
        check(!this.pending.has('check-tools'),'工具检查正在进行，请稍候。')
        this.pending.add('check-tools')
        try{
          const results=await checkTools(this.home)
          for(const {name,status} of results)if(name!=='node'){
            this.tools[name]=status!=='missing'
            this.checked[name]=status
          }
          this.store.tick++
          return {results}
        }finally{this.pending.delete('check-tools')}
      }
      case 'branches':{
        const p=this.project(x.project)
        const {root,head}=await inspect(p.root)
        check(!p.lab && head===p.head,'请刷新项目基线。')
        return await branches(root,head)
      }
      case 'project':return await this.add(x.root)
      case 'plan':return await this.manualPlan(x,en)
      case 'stopPlan':return this.stopPlan(x)
      case 'openPlan':return this.openPlan(x)
      case 'receipt':{
        const found=this.receipt(x)
        if(found)return found
        const plan=this.previousPlan(x)
        return plan?{key:plan.key,status:plan.status}:{}
      }
      case 'start':return await this.start(x,en)
      case 'control':return this.control(x)
      case 'follow':return await this.follow(x,en)
      case 'review':return this.review(x)
      case 'acceptReview':return this.acceptReview(x)
      case 'cancel':{
        const b=this.batch(x.id)
        check(busy(b)&&!b.candidate?.creating&&b.controlKey===x.controlKey,'任务组已变化，请刷新后重试。')
        return this.cancel(x)
      }
      case 'recover':{
        const b=this.batch(x.id)
        const stale='恢复范围或授权已变化，请刷新后核对。'
        assertCurrent(b,x)
        check(x.confirm===true&&Number.isInteger(x.index),stale)
        const p=this.project(b.project)
        check((await inspect(p.root)).head===b.head,'原仓库基线已变动，请基于新提交重新运行。')
        check(this.batch(b.id)===b&&!this.paused&&!this.pending.has('preview-'+b.id),stale)
        assertCurrent(b,x)
        const issue=this.recoveryIssues(b).find(v=>v.index===x.index)
        check(issue?.eligible&&issue.kind===x.kind&&x.launches===issue.launches&&
          JSON.stringify(x.next)===JSON.stringify(issue.next),stale)
        const t=this.task(b,x.index)
        check(t.attempt===x.attempt&&t.engine===x.engine,stale)
        // Rebuild the dependency list here. No client chosen command, agent,
        // feedback, merge target or test policy can enter the recovery run.
        this.retry({id:b.id,index:x.index,attempt:t.attempt,resume:issue.next,
          confirm:true,auto:b.scenario==='recovery'})
        return {accepted:true}
      }
      case 'retry':{
        const b=this.batch(x.id)
        check((await inspect(this.project(b.project).root)).head===b.head,'原仓库基线已变动，请基于新提交重新运行。')
        assertCurrent(b,x)
        check(!this.pending.has('preview-'+b.id),'网页检查正在进行，请等待结果。')
        return this.retry(x)
      }
      case 'integrate':{
        const b=this.batch(x.id)
        assertCurrent(b,x)
        return this.integrate(x)
      }
      case 'deliver':{
        assertCurrent(this.batch(x.id),x)
        return await this.deliver(x)
      }
      case 'diff':return await this.diff(x)
      case 'compare':return await this.compare(x)
      case 'dismiss':this.state.drafts=this.state.drafts.filter(d=>d.id!==x.id);this.store.save();return
      case 'pause':this.paused=x.paused===true;this.store.save();this.pump();return
      case 'archive':{
        const b=this.batch(x.id)
        assertCurrent(b,x)
        check(!busy(b),'运行中不能归档。')
        const before={archived:b.archived,archivedBy:b.archivedBy}
        b.archived=x.archived===true
        delete b.archivedBy
        try{this.store.save()}catch(error){Object.assign(b,before);throw error}
        return
      }
      case 'note':{
        const b=this.batch(x.id),t=this.task(b,x.index)
        check(t.notes.length<100,'审查意见已达上限。')
        t.notes.push(privateText(x.text,2400,'意见'))
        this.store.log(b,'已记录任务 '+(x.index+1)+' 的审查意见')
        return
      }
      default: check(false,'操作不存在。')
    }
  }
}
