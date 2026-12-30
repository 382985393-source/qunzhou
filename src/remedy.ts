import { busy, followers, retryBarrier } from './flow.ts'
import type { Batch,Task } from './store.ts'

function cause(t:Task){
  const text=t.message||''
  if(t.stage==='blocked')return 'blocked'
  if(t.stage==='cancelled')return text==='上次运行中断，未自动重试。'?'interrupted':'stopped'
  if(/预算不足/.test(text))return 'budget'
  if(/未发现新改动|未修改代码|尚无文件变更/.test(text))return 'unchanged'
  if(/受保护|疑似敏感|用例数量减少|自动修复改动/.test(text))return 'protected'
  if(/执行超时/.test(text))return 'timeout'
  if(/冲突/.test(text))return 'conflict'
  if(/工具退出异常|启动失败|缺少所选编程工具/.test(text))return 'tool'
  if(t.report?.status==='fail')return t.report.findings?.some(f=>f.assertion)?'assertion':'tests'
  if(t.engine==='git')return 'branch'
  return 'unknown'
}

type Issue={kind:string,index?:number,next:number[],launches:number,eligible:boolean,gate?:string}
// Only retry failures with actionable evidence. Never reissue a stopped job,
// re-run an external test script or replace a candidate from this shortcut.
export function diagnose(b:Batch,baseline:boolean,tools:{codex:boolean,claude:boolean},remaining:number|null):Issue[]{
  const issues:Issue[]=[]
  if(b.archived||b.candidate?.branch||b.candidate?.followId||busy(b))return issues
  for(const [index,t] of b.tasks.entries()){
    if(!['failed','blocked','cancelled'].includes(t.stage))continue
    const kind=cause(t)
    if(kind==='blocked'&&retryBarrier(b,index))continue
    const next=followers(b,index)
    const lab=t.engine==='lab'
    const launches=lab?0:1+next.length
    const gate=!baseline?'snapshot':b.candidate||b.test!=='node'||retryBarrier(b,index)?'manual':
      lab&&b.scenario!=='recovery'?'manual':
      !['assertion','interrupted','blocked','budget'].includes(kind)?'manual':
      [index,...next].some(i=>{
        const e=b.tasks[i].engine
        return lab?e!=='lab':(e!=='codex'&&e!=='claude')||!tools[e]
      })?'tool':remaining!==null&&remaining<launches?'budget':undefined
    issues.push({kind,index,next,launches,eligible:!gate,gate})
  }
  const c=b.candidate,r=c?.review
  if(c&&['failed','cancelled'].includes(c.stage)){
    issues.push({kind:c.message?.includes('冲突')?'conflict':'integration',next:[],launches:0,eligible:false})
  }else if(r&&!r.accepted&&['failed','cancelled'].includes(r.status)){
    issues.push({kind:'review',next:[],launches:0,eligible:false})
  }
  return issues
}
