import { check } from './process.ts'
import { present } from './locale.ts'
import { id, type Model, type Batch, type Candidate, type Task } from './store.ts'

export type Version={
  key:string,at:number,kind:'candidate'|'evidence'|'review'|'web'|'report'|'branch'|'replaced'|'restored',
  candidate:Candidate,authors:string[],usage?:Batch['usage'],
  tasks:Pick<Task,'text'|'attempt'|'engine'|'after'|'report'>[]
}

// Snapshots use Git object IDs, never duplicate diffs, workspaces or PNGs.
// They are stored in the same SQLite write as the state they describe.
export function record(state:Model,b:Batch,kind:Version['kind'],offline?:boolean){
  const c=b.candidate
  if(!c?.rev)return ()=>{}
  const list=(state.versions??={})[b.id]??=[]
  const candidate=structuredClone(c)
  delete candidate.creating
  if(candidate.remote&&offline)candidate.remote.offline=true
  const latest=list[0]
  if(latest&&(kind==='replaced'||kind==='report'&&latest.kind==='report')&&
    JSON.stringify(latest.candidate)===JSON.stringify(candidate))return ()=>{}
  const authors=new Set(b.restored?.authors)
  const visited=new Set<number>()
  const visit=(i:number)=>{
    if(visited.has(i))return
    visited.add(i)
    const task=b.tasks[i]
    authors.add(task.engine)
    task.after.forEach(visit)
  }
  c.selected.forEach(visit)
  const tasks=b.tasks.map(({text,attempt,engine,after,report})=>({text,attempt,engine,after,report}))
  list.unshift({key:id(),at:Date.now(),kind,candidate,authors:[...authors],tasks:structuredClone(tasks),usage:structuredClone(b.usage)})
  return ()=>{list.shift()}
}
export function version(state:Model,b:Batch,key:unknown){
  const v=state.versions?.[b.id]?.find(row=>row.key===key)
  check(v?.candidate.rev,'未找到历史版本。')
  return v
}
export function versionList(state:Model,b:Batch,page=0){
  const rows=state.versions?.[b.id]||[]
  check(Number.isSafeInteger(page)&&page>=0&&page<=Math.floor(rows.length/20),'未找到历史版本。')
  const copies=new Map(state.batches.map(t=>[t.restored?.entry,t.id]))
  return {total:rows.length,page,rows:rows.slice(page*20,page*20+20).map(({key,at,kind,candidate:c})=>({
    key,at,kind,sha:c.rev!.sha,stage:c.stage,status:c.report?.status,branch:c.branch,copy:copies.get(key),
    checked:Object.keys(c.evidence||{}).length,failed:Object.values(c.evidence||{}).filter(e=>e.type==='fail').length
  }))}
}
export function versionDetail(state:Model,b:Batch,key:unknown,en:boolean){
  const v=version(state,b,key)
  const item={id:b.id,goal:b.goal,head:b.head,scenario:b.scenario,criteria:b.criteria,test:b.test,
    tasks:v.tasks,candidate:v.candidate,usage:v.usage,at:v.at,kind:v.kind}
  // Use the same diagnostic allowlist and translations as the main view.
  const row=present('view',{batches:[item]},en).batches[0]
  if(row.candidate.remote)delete row.candidate.remote.binding
  return row
}
