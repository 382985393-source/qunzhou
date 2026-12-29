import type { Batch, Task } from './store.ts'

import { reviewOpen, reviewNeedsDecision } from './command.ts'

export const running=(t:Task)=>['queued','working','testing'].includes(t.stage)
export const busy=(b:Batch)=>!!(b.preparing || b.autoPending || reviewOpen(b.candidate?.review) || b.tasks.some(running) ||
  ['building','testing'].includes(b.candidate?.stage||'') || b.candidate?.creating)
export const ready=(t:Task)=> t.stage==='ready' && !!t.rev && (t.report?.status==='pass'||t.report?.status==='none')

// Inputs are topologically sorted by planItems. Only unblock descendants whose
// *other* prerequisites have already passed or are in this exact recovery plan.
export function followers(b:Batch,index:number) {
  const available=new Set([index])
  const result:number[]=[]
  for(let i=index+1;i<b.tasks.length;i++){
    const t=b.tasks[i]
    if(t.stage!=='blocked'||t.rev||t.previous||t.engine==='git') continue
    if(t.after.some(j=>available.has(j)) && t.after.every(j=>available.has(j)||ready(b.tasks[j]))){
      result.push(i)
      available.add(i)
    }
  }
  return result
}
export function retryBarrier(b:Batch,index:number){
  const task=b.tasks[index]
  if (b.archived || b.candidate?.branch || task.engine==='git')return '不能在当前任务组返工。'
  if(!task.after.every(j=>ready(b.tasks[j])))return '请先处理未完成的前序任务。'
  if(b.tasks.some(t=>t.after.includes(index)&&(t.rev||t.previous||t.history.length)))return '后续任务已使用此版本，请新建任务组。'
  return ''
}
export function leafIndices(b:Batch,selected:number[]){
  const skip=new Set<number>()
  function visit(i:number){
    for(const j of b.tasks[i].after)if(!skip.has(j)){skip.add(j);visit(j)}
  }
  selected.forEach(visit)
  return selected.filter(i=>!skip.has(i))
}
export function flow(b:Batch) {
  const tasks=b.tasks
  const active=tasks.filter(t=>t.stage==='working'||t.stage==='testing').length
  const waiting=tasks.filter(t=>t.stage==='queued').length
  const stopped=tasks.filter(t=>['failed','blocked','cancelled'].includes(t.stage)).length
  const c=b.candidate
  const state=c?.branch?'delivered':c?.creating?'building':
    b.held&&busy(b)?'held':c?.followId?'followup':reviewOpen(c?.review)?'reviewing':reviewNeedsDecision(c?.review)?'decision':
    c?.stage==='testing'||c?.stage==='building'?c.stage:
    c?.stage==='ready'?(c.report?.status==='pass'?'verified':'untested'):
    c?.stage==='failed'||c?.stage==='cancelled'?c.stage:
    tasks.some(t=>t.stage==='failed')?'failed':
    tasks.some(t=>t.stage==='blocked')?'blocked':
    active?'working':b.preparing?'preparing':waiting||b.autoPending?'queued':
    tasks.some(t=>t.stage==='cancelled')?'cancelled':
    b.test==='off'?'untested':'ready'
  const lane=state==='delivered'?'done':['failed','blocked','cancelled','decision','held'].includes(state)?'attention':
    ['ready','verified','untested','followup'].includes(state)?'review':'active'
  const issues=tasks.map((t,i)=>({
    needs:t.after.filter(n=>!ready(tasks[n])),
    next:followers(b,i), retryBarrier:retryBarrier(b,i)
  }))
  return {state,lane,waiting,active,stopped,ready:tasks.filter(ready).length,issues}
}
