import { feishu,pullDrafts } from './connectors.ts'
import { createHash, randomBytes } from 'node:crypto'
import { check, input } from './process.ts'
import { usage } from './meter.ts'
import { acceptanceDone } from './decisions.ts'
import { inspect,sensitive } from './git.ts'
import { id,type Batch } from './store.ts'
import { flow, busy, retryBarrier } from './flow.ts'
import type { Workbench } from './workbench.ts'

const token=()=>randomBytes(32).toString('base64url')
const ttl=60*60*1000
type Access = { key:string, head:string, project:string, engine:'codex'|'claude', until:number, remaining:number, control?:boolean,revise?:boolean }
type SlackOptions = { team:string, channel:string, user:string, credential:string }

export function slackConfig(env=process.env):SlackOptions|undefined {
  const {QZ_SLACK_TEAM:team,QZ_SLACK_CHANNEL:channel,QZ_SLACK_USER:user,QZ_SLACK_TOKEN:credential}=env
  if(team && channel && user && credential?.startsWith('xapp-')) return {team,channel,user,credential}
}
export function mention(frame:any,opt:SlackOptions) {
  const p=frame?.payload, e=p?.event
  if(frame?.type!=='events_api' || p?.type!=='event_callback' || p.team_id!==opt.team ||
    typeof p.event_id!=='string' || !/^[A-Za-z0-9]{2,80}$/.test(p.event_id) ||
    e?.type!=='app_mention' || e.channel!==opt.channel || e.user!==opt.user ||
    e.bot_id || e.subtype || typeof e.text!=='string' || !/^<@[A-Z0-9]+>/.test(e.text)) return
  const text=e.text.replace(/^<@[A-Z0-9]+>/,'').trim()
  if(text && text.length<=3000 && !sensitive(text)) return {text,event:p.event_id}
}
export class Inbox {
  w:Workbench
  inFlight=new Map<string,{text:string,result:Promise<{id:string}>}>()
  slack='off'
  grant?:Access
  pairing?:Access & {code:string,expire:number,ref:string}
  paired?:Access & {session:string,ref:string,lastView?:number,waiting?:number}
  constructor(w:Workbench){this.w=w}
  summary(){
    const now=Date.now()
    return {slack:this.slack,feishu:this.w.state.projects.find(p=>feishu(p))?.id,
      grant:this.grant && this.grant.until>now?{project:this.grant.project,engine:this.grant.engine,remaining:this.grant.remaining,until:this.grant.until}:undefined,
      phone:this.paired && this.paired.until>now?
        {project:this.paired.project,ref:this.paired.ref,until:this.paired.until,remaining:this.paired.remaining,
          contact:!this.paired.lastView?'waiting':now-this.paired.lastView<30000?'recent':'quiet',control:!!this.paired.control,revise:!!this.paired.revise}:
        this.pairing && this.pairing.expire>now?{pending:true,until:this.pairing.expire,ref:this.pairing.ref,
          project:this.pairing.project,engine:this.pairing.engine,remaining:this.pairing.remaining,
          control:this.pairing.control,revise:this.pairing.revise}:null}
  }
  configure(which:string,x:any){
    if(['pair','unlink'].includes(which)&&Object.hasOwn(x,'previous')){
      check(x.previous===(this.summary().phone?.ref??null),'配对已变化，请刷新后核对。')
    }
    if(which==='unlink'){this.paired=undefined;this.pairing=undefined;return {}}
    if(which==='lock'){this.grant=undefined;return {}}
    const p=this.w.project(x.project)
    check(['codex','claude'].includes(x.engine),'请选择编程工具。')
    const direct=x.direct===true
    check(!direct || (!p.lab && x.confirm===true && (x.engine==='codex'?this.w.tools.codex:this.w.tools.claude)),'请检查工具并确认远程派发。')
    const access={key:id(),head:p.head,project:p.id,engine:x.engine,until:Date.now()+ttl,remaining:direct?5:0}
    if(which==='grant'){
      check(direct && this.slack==='online','请先连接 Slack 并授权。')
      this.grant=access
      return {}
    }
    check(which==='pair','无效操作。')
    const control=x.control===true,revise=x.revise===true
    check(!revise||control&&direct&&x.confirm===true,'请单独授权手机返工，并启用直发和控制。')
    check(!control||x.confirm===true,'请确认手机控制权限。')
    this.paired=undefined
    this.pairing={...access,control,revise,ref:id(),code:token(),expire:Date.now()+300_000}
    return {code:this.pairing.code,ref:this.pairing.ref}
  }
  exchange(code:string) {
    check(this.pairing && this.pairing.expire>Date.now() && this.pairing.code===code,'配对链接已过期或已使用。')
    const {key,head,project,engine,remaining,control,revise,ref}=this.pairing
    this.pairing=undefined
    this.paired={key,head,project,engine,remaining,control,revise,ref,session:token(),until:Date.now()+ttl}
    return {session:this.paired.session}
  }
  private retryable(a:Access,b:Batch,index:number){
    const t=b.tasks[index]
    return a.revise&&a.control&&a.remaining>0&&b.project===a.project&&b.test==='node'&&
      b.head===a.head&&this.w.project(a.project).head===a.head&&!b.scenario&&!b.candidate&&!b.archived&&
      !busy(b)&&t?.stage==='failed'&&t.engine===a.engine&&!retryBarrier(b,index)&&!!b.controlKey
  }
  async mobile(name:string,x:any,key:string){
    const a=this.paired
    check(a && a.until>Date.now() && key===a.session,'手机授权已失效。')
    const project=this.w.project(a.project)
    if(name==='view') {
      a.lastView=Date.now()
      const {today,remaining}=usage(this.w.state,project.id)
      return {meter:{runs:today.runs,remaining},revise:!!a.revise,name:project.name,lab:project.lab,engine:a.engine,until:a.until,remaining:a.remaining,control:!!a.control,
        drafts:this.w.state.drafts.filter(d=>d.project===project.id&&d.pair===a.key&&d.text.startsWith('[手机] ')).map(d=>({text:d.text,lead:!!d.lead})),
        batches:this.w.state.batches.filter(b=>b.project===project.id && !b.archived).slice(0,20).map(b=>({
          id:b.id,goal:b.goal,created:b.created,scenario:b.scenario,state:flow(b).state,active:busy(b),
          merged:b.candidate?.rev?.sha,fromPhone:!!b.originDraft,held:!!b.held,controlKey:a.control&&busy(b)&&!b.candidate?.creating?b.controlKey:undefined,
          review:b.candidate?.review?{status:b.candidate.review.status,count:b.candidate.review.findings.length,
            accepted:!!b.candidate.review.accepted}:undefined,
          retest:b.candidate?.report?.status,
          acceptance:b.candidate&&!acceptanceDone(b)?'pending':undefined,
          rejected:Object.values(b.candidate?.evidence||{}).some(e=>e.type==='fail')||
            !!b.candidate?.preview?.frames.some((f,i)=>i%2&&f.outcome&&f.outcome!=='pass'),
          tasks:b.tasks.map((t,i)=>({
            reviseKey:remaining!==0&&this.retryable(a,b,i)?b.controlKey:undefined,attempt:t.attempt,text:t.text,stage:t.stage,engine:t.engine,rev:t.rev?{sha:t.rev.sha,plus:t.rev.plus,minus:t.rev.minus}:undefined,
            report:t.report?{status:t.report.status,count:t.report.count,reason:t.report.reason}:undefined,
            notes:t.notes,
            needs:t.after.filter(n=>b.tasks[n].stage!=='ready')})),
          delivered:!!b.candidate?.branch
        }))}
    }
    if(name==='submit') {
      const text=input(x.text,3000,'任务')
      check(!sensitive(text),'请移除疑似密钥。')
      const nonce=input(x.nonce,64,'提交标识')
      check(/^[a-z0-9-]{12,64}$/.test(nonce),'提交标识不正确。')
      if(x.direct===true) return this.direct(a,text,nonce)
      const event='phone-'+a.key+'-'+nonce
      if(!this.w.state.seen.includes(event))this.draft('手机',text,event,a.project,x.lead===true,a.key)
      return {received:true}
    }
    const b=this.w.batch(x.id)
    check(b.project===project.id && !b.archived,'当前项目不可用。')
    if(name==='revise'){
      const invalid='手机返工授权或任务版本已变化，请刷新后核对。'
      const checkRequest=()=>a===this.paired&&a.until>Date.now()&&x.confirm===true&&Number.isInteger(x.index)&&
        this.w.batch(x.id)===b&&this.retryable(a,b,x.index)&&x.reviseKey===b.controlKey&&
        b.tasks[x.index].attempt===x.attempt
      const pending='mobile-revise-'+b.id
      check(checkRequest()&&!this.w.pending.has(pending),invalid)
      this.w.pending.add(pending)
      try{
        const current=await inspect(project.root)
        check(checkRequest()&&current.head===a.head,invalid)
        // Freeze the engine, base and scope on the desktop. Never accept
        // downstream work, changes to the candidate or an engine from mobile.
        a.remaining--
        try{
          this.w.retry({id:b.id,index:x.index,attempt:x.attempt,engine:a.engine,confirm:true})
        }catch(e){if(this.w.batch(b.id).tasks[x.index].attempt===x.attempt)a.remaining++;throw e}
        return {accepted:true}
      }finally{this.w.pending.delete(pending)}
    }
    if(name==='control'){
      check(a.control&&x.confirm===true,'请确认手机控制权限。')
      return this.w.control({id:b.id,intent:x.intent,controlKey:x.controlKey})
    }
    check(name==='note'||name==='diff','手机端不支持此操作。')
    const value=await this.w.action(name,x)
    // A large diff may still be loading when the desktop revokes this session.
    if(name==='diff')check(this.paired===a&&a.until>Date.now(),'手机授权已失效。')
    return value
  }
  async direct(a:Access,text:string,request:string,draft?:string){
    const valid=()=>a.until>Date.now()&&(a===this.paired||a===this.grant)
    check(valid(),'本次派发授权已用完。')
    const nonce=createHash('sha256').update(a.key+'-'+request).digest('hex')
    const pending=this.inFlight.get(nonce)
    if(pending){
      check(text===pending.text,'同一提交标识对应不同内容，请刷新后重试。')
      return pending.result
    }
    if(Object.hasOwn(this.w.state.receipts,nonce)){
      const b=this.w.batch(this.w.state.receipts[nonce])
      check(b.project===a.project && b.goal===text,'同一提交标识对应不同内容，请刷新后重试。')
      return {id:b.id}
    }
    check(a.remaining>0,'本次派发授权已用完。')
    a.remaining--
    const result=this.w.start({project:a.project,head:a.head,goal:text,items:[{text,engine:a.engine}],
      nonce,draft,limit:1,confirm:true,test:'node'},false,valid)
    this.inFlight.set(nonce,{text,result})
    try{return await result}
    catch(e){
      if(!Object.hasOwn(this.w.state.receipts,nonce))a.remaining++
      throw e
    }finally{this.inFlight.delete(nonce)}
  }
  async importChat(x:any,fetcher:typeof fetch=fetch){
    const p=this.w.project(x.project),opt=feishu(p),key='feishu-import'
    check(x.confirm===true&&opt&&!this.w.pending.has(key),'请先检查连接设置并确认读取。')
    this.w.pending.add(key)
    try{
      const rows=await pullDrafts(opt,fetcher)
      let count=0
      const s=this.w.state
      const unseen=rows.filter(([event])=>!s.seen.includes(event))
      check(s.drafts.length+unseen.length<=100,'收件箱已满。')
      for(const [event,text] of unseen){this.draft('Feishu',text,event,p.id,true);count++}
      return {count}
    }finally{this.w.pending.delete(key)}
  }
  draft(source:string,text:string,event:string,project?:string,lead=false,pair?:string){
    const s=this.w.state
    check(s.drafts.length<100,'收件箱已满。')
    const seen=s.seen
    s.drafts.unshift({id:id(),project,lead,pair,text:'['+source+'] '+text,time:Date.now()})
    s.seen=[event,...seen].slice(0,2000)
    try{this.w.store.save()}
    catch(e){
      s.drafts.shift()
      s.seen=seen
      throw e
    }
  }
  async receive(frame:any,opt:SlackOptions,ack=()=>{}) {
    const item=mention(frame,opt)
    if(!item||this.w.state.seen.includes(item.event)){ack();return}
    // Persist intake before ack. No automatic replay after interruption.
    const grant=this.grant
    this.draft('Slack',item.text,item.event,grant&&grant.until>Date.now()?grant.project:undefined)
    const draftId=this.w.state.drafts[0].id
    ack()
    if(!grant || grant.until<=Date.now() || grant.remaining<1) return
    try {
      // Consume the draft in the same write as the dispatch receipt.
      await this.direct(grant,item.text,'slack-'+id(),draftId)
    }catch { /* intake remains available for local review */ }
  }
}

export function connectSlack(inbox:Inbox,opt=slackConfig()){
  if(!opt)return ()=>{}
  let closed=false, socket:WebSocket|undefined, retry:NodeJS.Timeout|undefined, attempts=0
  const reconnect=()=>{
    if(closed || retry)return
    inbox.slack='retry'
    retry=setTimeout(()=>{retry=undefined;void connect()},Math.min(300000,5000*2**Math.min(attempts++,6)))
  }
  async function connect(){
    inbox.slack='connecting'
    try {
      const res=await fetch('https://slack.com/api/apps.connections.open',{method:'POST',redirect:'error',
        headers:{Authorization:'Bearer '+opt!.credential},signal:AbortSignal.timeout(12000)})
      const data=await res.json() as {ok:boolean,url?:string}
      if(closed)return
      if(!data.ok || !data.url)return reconnect()
      const addr=new URL(data.url)
      if(addr.protocol!=='wss:' || !addr.hostname.endsWith('.slack.com'))return reconnect()
      const ws=socket=new WebSocket(addr)
      ws.onopen=()=>{attempts=0;inbox.slack='online'}
      ws.onerror=()=>ws.close()
      ws.onclose=reconnect
      ws.onmessage=async({data})=>{
        if(closed||typeof data!=='string'||data.length>200000)return
        try{
          const frame=JSON.parse(data)
          if(frame.type==='disconnect')return ws.close()
          if(typeof frame.envelope_id==='string'){
            await inbox.receive(frame,opt!,()=>ws.send(JSON.stringify({envelope_id:frame.envelope_id})))
          }
        }catch{ /* Never echo untrusted content or upstream diagnostics. */ }
      }
    }catch{reconnect()}
  }
  void connect()
  return ()=>{closed=true;clearTimeout(retry);socket?.close()}
}
