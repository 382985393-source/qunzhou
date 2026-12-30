import { passedInteraction } from './interaction.ts'
import { busy, followers, ready, retryBarrier } from './flow.ts'
import { reviewNeedsDecision } from './command.ts'
import type { Batch } from './store.ts'

type Kind='broken'|'interrupted'|'failure'|'mergeFailed'|'decision'|'choices'|'integration'|'evidence'|'delivery'|'diff'|'remote'|'held'|'stopped'|'blocked'
export type Decision={id:string,kind:Kind,task?:number,affected:number[],resume:number[],priority:number,version?:string,attempt?:number,problem?:number}
export function acceptanceDone(b:Batch){
  const c=b.candidate
  if(c?.preview?.interaction&&!passedInteraction(c.preview))return false
  return !b.criteria?.length||!!c?.rev&&b.criteria.every((_,i)=>{
    const item=c.evidence?.[i]
    return item&&item.sha===c.rev!.sha&&item.type!=='fail'
  })
}
// Follow only exact, mutual links. An old SHA or a cyclic chain cannot hide a result.
export function relationships(batches:Batch[]){
  const byId=new Map(batches.map(b=>[b.id,b]))
  const next=new Map<string,string>(),broken=new Set<string>(),warnings=new Set<string>(),hidden=new Set<string>()
  for(const b of batches){
    const c=b.candidate
    if(b.archived)continue
    if(c?.followId){
      const child=byId.get(c.followId)
      if(!child||child.archived||b.project!==child.project||!c.rev||child.source?.id!==b.id||
        child.source.sha!==c.rev.sha){broken.add(b.id);warnings.add(b.id)}
      else next.set(b.id,child.id)
    }
    if(b.source){
      const source=byId.get(b.source.id)
      if(!source||source.archived||source.project!==b.project||
        (source.candidate?.followId===b.id && source.candidate.rev?.sha!==b.source.sha)){
        broken.add(b.id)
        if(!source||source.archived||source.candidate?.followId!==b.id)warnings.add(b.id)
      }
    }
  }
  const visited=new Set<string>()
  for(const start of next.keys()){
    const path=new Set<string>()
    let key:string|undefined=start
    while(key&&next.has(key)&&!visited.has(key)){
      if(path.has(key)){
        for(const k of path)broken.add(k)
        warnings.add([...path].sort()[0])
        break
      }
      path.add(key);key=next.get(key)
    }
    for(const k of path)visited.add(k)
  }
  for(const [id] of next)if(!broken.has(id))hidden.add(id)
  return {hidden,broken,warnings}
}
export function decisions(batches:Batch[],overlap:(b:Batch)=>boolean){
  const {hidden,broken,warnings}=relationships(batches)
  const rows:Decision[]=[]
  const order=new Map(batches.map(b=>[b.id,b.created]))
  for(const b of batches){
    if(b.archived)continue
    const c=b.candidate
    const add=(kind:Kind,priority:number,task?:number,affected:number[]=[],resume:number[]=[],problem?:number)=>{
      const t=task===undefined?undefined:b.tasks[task]
      rows.push({id:b.id,task,kind,problem,priority,affected,resume,version:(t?t.rev:c?.rev)?.sha,attempt:t?.attempt})
    }
    if(warnings.has(b.id))add('broken',1)
    if(c?.branch){
      const remote=c.remote
      if(remote?.sha===c.rev?.sha)remote?.problems?.forEach((p,i)=>{
        if(!p.seen)add('remote',p.type==='failed'?1:2,undefined,[],[],i)
      })
      continue
    }
    if(b.held){add('held',9);continue}
    if(busy(b))continue
    const failed=b.tasks.map((t,i)=>t.stage==='failed'?i:-1).filter(i=>i>=0)
    for(const i of failed){
      const related=new Set([i])
      b.tasks.forEach((t,j)=>{if(t.stage==='blocked'&&t.after.some(n=>related.has(n)))related.add(j)})
      related.delete(i)
      add('failure',related.size?0:1,i,[...related],retryBarrier(b,i)?[]:followers(b,i))
    }
    if(hidden.has(b.id)||c?.followId)continue
    if(c){
      if(c.stage==='cancelled')add(c.message==='上次运行中断，未自动重试。'?'interrupted':'stopped',c.message==='上次运行中断，未自动重试。'?1:9)
      else if(c.stage==='failed')add('mergeFailed',1)
      else if(reviewNeedsDecision(c.review))add('decision',2)
      else if(c.stage==='ready'&&c.report?.status==='pass')add(acceptanceDone(b)?'delivery':'evidence',3)
      else add('diff',4)
    }else if(!failed.length){
      const interrupted=b.tasks.findIndex(t=>t.message==='上次运行中断，未自动重试。')
      const blocked=b.tasks.findIndex(t=>t.stage==='blocked'&&t.after.every(j=>ready(b.tasks[j])))
      if(interrupted>=0)add('interrupted',1,interrupted)
      else if(blocked>=0)add('blocked',1,blocked)
      else if(b.tasks.some(t=>t.stage==='cancelled'))add('stopped',9)
      else if(overlap(b))add('choices',2)
      else if(b.tasks.some(ready))add(b.test==='off'?'diff':'integration',3)
    }
  }
  rows.sort((a,b)=>a.priority-b.priority||b.affected.length-a.affected.length||
    order.get(a.id)!-order.get(b.id)!||a.id.localeCompare(b.id)||(a.task??-1)-(b.task??-1))
  return {rows,hidden,broken}
}
