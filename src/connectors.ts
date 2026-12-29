import { createHash } from 'node:crypto'
import { isAbsolute,resolve } from 'node:path'
import { sensitive } from './git.ts'
import { check } from './process.ts'
import type { Project,Remote,Feedback } from './store.ts'

type Getter=typeof fetch
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const bound=(p:Project,root?:string)=>!p.lab&&!!root&&isAbsolute(root)&&resolve(root)===resolve(p.root)
export function github(p:Project,env=process.env){
  const repo=env.QZ_GITHUB_REPO,token=env.QZ_GITHUB_TOKEN
  if(bound(p,env.QZ_GITHUB_ROOT)&&repo&&/^[\w-]+\/[\w.-]+$/.test(repo)&&!repo.endsWith('/..')&&!repo.endsWith('/.'))
    return {repo,token,binding:hash(repo.toLowerCase())}
}
export function feishu(p:Project,env=process.env){
  const {QZ_FEISHU_APP_ID:app,QZ_FEISHU_SECRET:secret,QZ_FEISHU_CHAT:chat,QZ_FEISHU_SENDER:sender}=env
  if(bound(p,env.QZ_FEISHU_ROOT)&&app&&secret&&chat&&sender)return {app,secret,chat,sender}
}
const unavailable='读取失败，请检查连接、项目和只读权限。'
async function read(getter:Getter,url:string,init:RequestInit){
  const r=await getter(url,{...init,redirect:'error',signal:AbortSignal.timeout(12000)})
  check(r.ok&&!r.headers.get('link')?.includes('rel="next"')&&r.body,unavailable)
  const reader=r.body.getReader()
  let total=0
  const bytes:Buffer[]=[]
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    total+=value.length
    if(total>4_000_000){await reader.cancel();check(false,unavailable)}
    bytes.push(Buffer.from(value))
  }
  return JSON.parse(Buffer.concat(bytes).toString('utf8'))
}
export async function pullStatus(config:NonNullable<ReturnType<typeof github>>,number:number,branch:string,sha:string,getter:Getter=fetch):Promise<Remote>{
  const {repo,token,binding}=config
  check(Number.isSafeInteger(number)&&number>0&&number<=999999999,'请输入有效的 PR 编号。')
  const get=(path:string)=>read(getter,'https://api.github.com/repos/'+repo+path,{headers:{
    Accept:'application/vnd.github+json',...(token?{Authorization:'Bearer '+token}:{})}})
  const pr='/pulls/'+number
  const validate=(p:any)=>check(p.number===number&&p.base?.repo?.full_name?.toLowerCase()===repo.toLowerCase()&&
    p.head?.repo?.full_name?.toLowerCase()===repo.toLowerCase()&&p.head?.ref===branch&&p.head?.sha===sha,
    '仓库、分支或提交不一致，请检查 PR。')
  try{
    validate(await get(pr))
    const base='/commits/'+sha
    const checks=await get(base+'/check-runs?per_page=100')
    const combined=await get(base+'/status?per_page=100')
    const reviews=await get(pr+'/reviews?per_page=100')
    validate(await get(pr))
    check(Array.isArray(checks.check_runs)&&checks.total_count===checks.check_runs.length&&
      checks.check_runs.every((v:any)=>v.head_sha===sha)&&combined.sha===sha&&
      Array.isArray(combined.statuses)&&Array.isArray(reviews),unavailable)
    check([reviews,checks.check_runs,combined.statuses].every(a=>a.length<=100),unavailable)
    const problems:Feedback[]=[]
    const unique=(items:any[])=>[...new Map(items.map((r,i)=>[r.id??'position-'+i,r])).values()]
    function flag(type:Feedback['type'],category:Feedback['category'],r:any,i:number){
      const key=hash(JSON.stringify([binding,number,sha,type,category,r.id??i,r.run_attempt,r.completed_at,r.submitted_at]))
      problems.push({key,type,category,position:i+1})
    }
    const states=new Map<number,number>()
    let reviewCount=0
    const history=unique(reviews)
    for(const [i,r] of history.entries())if(r.commit_id===sha&&r.state!=='PENDING'){
      reviewCount++
      if(r.state==='COMMENTED')flag('comment','review',r,i)
      else if(Number.isSafeInteger(r.user?.id))states.set(r.user.id,i)
    }
    for(const i of states.values())if(history[i].state==='CHANGES_REQUESTED')flag('changes','review',history[i],i)
    const outcomes:string[]=[]
    for(const category of ['check','status'] as const){
      const entries=unique(category==='check'?checks.check_runs:combined.statuses)
      for(const [i,r] of entries.entries()){
        const s=category==='status'?r.state:r.status==='completed'?r.conclusion:'pending'
        if(['failure','error','timed_out','cancelled','action_required','startup_failure','stale'].includes(s))flag('failed',category,r,i)
        outcomes.push(s)
      }
    }
    const failed=problems.filter(row=>row.type==='failed').length
    const pending=outcomes.some(s=>!['success','neutral','skipped'].includes(s))
    const status=failed?'failed':problems.some(row=>row.type==='changes')?'changes':
      problems.length?'comment':pending?'pending':outcomes.includes('success')?'ok':'unknown'
    return {number,sha,binding,at:Date.now(),status,checks:outcomes.length,failed,reviews:reviewCount,problems}
  }catch(e){
    if(e instanceof Error&&e.message==='仓库、分支或提交不一致，请检查 PR。')throw e
    check(false,unavailable)
  }
}
export async function pullDrafts(config:NonNullable<ReturnType<typeof feishu>>,getter:Getter=fetch){
  const {chat,app,secret,sender}=config
  const root='https://open.feishu.cn/open-apis/'
  const since=Math.floor(Date.now()/1000)-86400
  const accepted=new Map<string,string>()
  try{
    const auth=await read(getter,root+'auth/v3/tenant_access_token/internal',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({app_id:app,app_secret:secret})})
    check(auth.code===0&&typeof auth.tenant_access_token==='string'&&auth.tenant_access_token,unavailable)
    const query=new URLSearchParams({container_id_type:'chat',container_id:chat,page_size:'50',
      sort_type:'ByCreateTimeDesc',start_time:String(since)})
    const r=await read(getter,root+'im/v1/messages?'+query,{headers:{Authorization:'Bearer '+auth.tenant_access_token}})
    check(r.code===0&&Array.isArray(r.data?.items),unavailable)
    for(const item of r.data.items.slice(0,50)){
      if(item?.chat_id!==chat||item.msg_type!=='text'||item.sender?.id_type!=='open_id'||item.sender?.id!==sender||
        item.sender?.sender_type!=='user'||item.deleted||item.updated||typeof item.message_id!=='string'||!item.message_id||
        !(Number(item.create_time)>=since*1000&&Number(item.create_time)<=Date.now()+60000))continue
      try{
        const content=JSON.parse(item.body.content).text
        if(typeof content!=='string'||!/^\/qz\s+/.test(content))continue
        const text=content.slice(3).trim()
        if(!text||sensitive(text)||text.length>3000||/[\0]/.test(text))continue
        accepted.set('feishu-'+hash(JSON.stringify([app,chat,item.message_id])),text)
      }catch{}
    }
    return [...accepted].reverse()
  }catch{check(false,unavailable)}
}
