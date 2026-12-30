import {lstat,opendir,realpath} from 'node:fs/promises'
import {join,relative,isAbsolute,sep} from 'node:path'
import type {Model} from './store.ts'

const part=()=>({bytes:0,files:0})
const row=()=>({runs:part(),screens:part(),plans:part(),examples:part(),archives:part()})
type Category=keyof ReturnType<typeof row>
const roots={runs:'runs',proofs:'screens',plans:'plans',lab:'examples',trials:'examples',archives:'archives'} as const

// Only known local folders. Never walk a user's source path or follow links.
// Return logical sizes and counts; skip inaccessible paths and bound each scan.
export async function inventory(home:string,state:Model){
  const base=await realpath(home)
  const sizes=Object.fromEntries(state.projects.map(p=>[p.id,row()]))
  const shared=row(),database=part()
  const owners=new Map<string,string>(),groupOwner=new Map<string,string>()
  const groups=Object.fromEntries(state.batches.map(b=>[b.id,part()]))
  for(const b of state.batches){
    owners.set(join('runs',b.id),b.project)
    groupOwner.set(join('runs',b.id),b.id)
    const track=(key?:string)=>{
      if(!key)return
      owners.set(join('proofs',key),b.project)
      groupOwner.set(join('proofs',key),b.id)
    }
    track(b.candidate?.preview?.key)
    state.versions?.[b.id]?.forEach(v=>track(v.candidate.preview?.key))
  }
  for(const p of state.plans||[])if(p.folder){
    const folder=join('plans',p.folder)
    owners.set(folder,p.project)
    if(p.batch)groupOwner.set(folder,p.batch)
  }
  for(const p of state.projects){
    owners.set(join('archives',p.id),p.id)
    const path=relative(home,p.root).split(sep)
    if(path.length===2&&['lab','trials'].includes(path[0]))owners.set(path.join(sep),p.id)
  }
  let inspected=0,skipped=0,truncated=false
  const start=Date.now()
  async function scan(path:string,category?:Category,depth=0,owner?:string,group?:string){
    if(++inspected>60000||Date.now()-start>15000){truncated=true;return}
    if(depth>60){skipped++;return}
    const file=join(base,path)
    try{
      const stat=await lstat(file)
      if(stat.isSymbolicLink()){skipped++;return}
      if(stat.isFile()){
        const out=category?((owner&&sizes[owner])||shared)[category]:database
        out.bytes+=stat.size;out.files++
        if(group&&groups[group]){groups[group].bytes+=stat.size;groups[group].files++}
      }else if(category&&stat.isDirectory()){
        const rel=relative(base,await realpath(file))
        if(rel!==path||isAbsolute(rel)||rel.split(sep).includes('..')){skipped++;return}
        for await(const entry of await opendir(file)){
          if(truncated)break
          const child=join(path,entry.name)
          await scan(child,category,depth+1,depth===0?owners.get(child):owner,depth===0?groupOwner.get(child):group)
        }
      }else skipped++
    }catch(e){if(depth||(e as NodeJS.ErrnoException).code!=='ENOENT')skipped++}
  }
  for(const file of ['local.sqlite','local.sqlite-wal','local.sqlite-shm'])await scan(file)
  for(const [name,category] of Object.entries(roots))await scan(name,category)
  return {sizes,groups,shared,database,skipped,truncated,at:Date.now()}
}
