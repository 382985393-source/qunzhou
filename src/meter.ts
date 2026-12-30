import { id, type Store, type Model, type Batch } from './store.ts'
import type { Coder, Command } from './command.ts'
import { check, type ask } from './process.ts'

export type Purpose='plan'|'work'|'repair'|'review'
export type Launch={day:string,at:number,engine:Coder,purpose:Purpose,ms:number,unchanged?:boolean,
  status:'running'|'ok'|'failed'|'stopped'|'interrupted'}
export type Meter={limit:number|null,key:string,entries:Launch[]}
export const localDay=(now=new Date())=>[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')
const empty=()=>({runs:0,failed:0,unchanged:0,stopped:0,interrupted:0,running:0,ms:0,plan:0,work:0,repair:0,review:0})
function totals(items:Launch[]){
  const out=empty()
  for(const e of items){
    out.runs++
    if(e.unchanged)out.unchanged++
    out.ms+=e.ms
    out[e.purpose]++
    if(e.status!=='ok')out[e.status]++
  }
  return out
}
export function usage(state:Model,project:string,day=localDay()){
  const m=state.meters?.[project]
  const rows=m?.entries||[],today=rows.filter(x=>x.day===day)
  const limit=m?.limit??null
  return {day,key:m?.key||'',limit,remaining:limit===null?null:Math.max(0,limit-today.length),
    today:totals(today),all:totals(rows),codex:totals(today.filter(e=>e.engine==='codex')),
    claude:totals(today.filter(e=>e.engine==='claude'))}
}
export function setBudget(store:Store,project:string,x:{limit:unknown,key:unknown,confirm:unknown}){
  const {limit,key,confirm}=x
  const current=store.state.meters?.[project]
  check(confirm===true&&key===(current?.key||'')&&(limit===null||typeof limit==='number'&&Number.isInteger(limit)&&
    limit>=0&&limit<=10000),'请刷新后确认每日上限，范围为 0 至 10000 次。')
  const meters=store.state.meters??={}
  const next={key:id(),limit,entries:current?.entries||[]}
  meters[project]=next
  try{store.save()}catch(e){if(current)meters[project]=current;else delete meters[project];throw e}
  return usage(store.state,project)
}
export function allowance(state:Model,project:string,count:number,day=localDay()){
  const meter=state.meters?.[project]
  if(!meter||meter.limit===null)return
  check(meter.entries.filter(row=>row.day===day).length+count<=meter.limit,
    '今日工具启动预算不足。请检查项目用量或调整上限。')
}

// No await between checking the cap and persisting the launch. All entry points
// share this gate, including manual plans, remote work, follow-ups and reviews.
export async function metered<T>(store:Store,invoke:(...args:Parameters<typeof ask>)=>Promise<T>,project:string,purpose:Purpose,
  group:Batch['usage'],command:Command|undefined,...args:Parameters<typeof ask>){
  const started=Date.now(),day=localDay(new Date(started))
  check(!args[3].aborted,'已停止。')
  allowance(store.state,project,1,day)
  if(command)check(command.calls<command.ceiling,'已达到本次调用上限。')
  const meters=store.state.meters??={}
  const m=meters[project]??={limit:null,key:'',entries:[]}
  const entry:Launch={day,at:started,engine:args[0],purpose,status:'running',ms:0}
  m.entries.push(entry)
  if(group)group.runs++
  if(command)command.calls++
  try{store.save()}catch(e){
    if(command)command.calls--
    if(group)group.runs--
    m.entries.pop()
    throw e
  }
  try{
    const value=await invoke(...args)
    entry.status=args[3].aborted?'stopped':'ok'
    return {value,entry}
  }catch(error){
    entry.status=args[3].aborted?'stopped':'failed'
    throw error
  }finally{
    entry.ms=Math.max(0,Date.now()-started)
    if(group)group.ms+=entry.ms
    store.save()
  }
}

export type Availability=Record<Coder,boolean>
export function recommend(state:Model,project:string,tools:Availability,items:string[],count:number){
  check(items.length>=1&&items.length<=8&&items.every(t=>typeof t==='string'&&t.trim()&&t.length<=3600),'每批可派发 1 至 8 项任务。')
  allowance(state,project,count)
  const available=(['codex','claude'] as const).filter(engine=>tools[engine])
  check(available.length,'请先安装所选编程工具。')
  const u=usage(state,project)
  const load={codex:u.codex.running,claude:u.claude.running}
  return items.map(text=>{
    const copy=/文案|排版|文档|翻译|样式|页面|视觉|\b(?:css|readme|docs?|documentation|writing|copy|layout|translate|translation|design)\b/i.test(text)
    const logic=/测试|修复|接口|脚本|数据库|算法|后端|\b(?:fix|tests?|debug|api|sql|backend|script|bug|database)\b/i.test(text)
    const preferred=copy===logic?undefined:copy?'claude':'codex'
    const score=(k:Coder)=>load[k]+(u[k].failed>=2&&u[k].failed*2>=u[k].runs?4:0)-(k===preferred?1.5:0)
    const engine=available.length===1?available[0]:score('claude')<score('codex')?'claude':'codex'
    load[engine]++
    return {engine,reason:available.length===1?'only':engine===preferred?(copy?'copy':'logic'):'balance'}
  })
}
