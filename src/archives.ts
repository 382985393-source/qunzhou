import { existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { busy } from './flow.ts'
import { digest,maxBytes } from './history-zip.ts'
import { makePack } from './history-pack.ts'
import { check } from './process.ts'
import { id,type Batch,type Store } from './store.ts'

const invalid='请选择同一项目的 1 至 50 个空闲任务组。'
const stale='归档预览已变动或过期，请刷新后重新预览。'
const blocked='无法核验归档文件，请检查归档目录和文件完整性。'
const failed='归档未登记，请检查空间、权限和归档目录。原任务未移动。'
type Pick={id:string,stamp:string}
export type Pack={key:string,project:string,at:number,sha:string,bytes:number,files:number,versions:number,
  patches:number,pictures:number,groups:string[],moved:string[],notes:boolean}
type Draft={info:Pack,selection:Pick[],binary:Buffer}
const name=(p:Pack)=>'qunzhou-'+p.key+'.zip'
const summary=(p:Pack)=>({key:p.key,at:p.at,sha:p.sha,name:name(p),bytes:p.bytes,files:p.files,
  versions:p.versions,patches:p.patches,pictures:p.pictures,count:p.groups.length,moved:p.moved.length,notes:p.notes})
const valid=(s:string)=>/^[0-9a-f]{16}$/.test(s)
function safeFolder(home:string,project:string,create:boolean){
  check(valid(project),blocked)
  let dir=realpathSync(home)
  for(const part of ['archives',project]){
    dir=join(dir,part)
    if(create&&!existsSync(dir))mkdirSync(dir)
    const stat=lstatSync(dir)
    check(stat.isDirectory()&&!stat.isSymbolicLink()&&realpathSync(dir)===dir,blocked)
  }
  return dir
}
function verify(home:string,p:Pack){
  try{
    check(valid(p.key)&&p.bytes>0&&p.bytes<=maxBytes,blocked)
    const path=join(safeFolder(home,p.project,false),name(p))
    const meta=lstatSync(path)
    check(meta.isFile()&&!meta.isSymbolicLink()&&meta.size===p.bytes&&realpathSync(path)===path,blocked)
    check(digest(readFileSync(path))===p.sha,blocked)
  }catch{check(false,blocked)}
}

export class Archives {
  private draft?:Draft
  private expiry?:ReturnType<typeof setTimeout>
  private store:Store
  private home:string
  private pending:Set<string>
  constructor(home:string,store:Store,pending:Set<string>){
    this.home=home;this.store=store;this.pending=pending
  }
  private available(b:Batch){
    return !busy(b)&&!this.pending.has('preview-'+b.id)
  }
  private stamp(b:Batch){
    return digest(JSON.stringify([b,this.store.state.versions?.[b.id]||[]]))
  }
  private select(project:string,selection:Pick[]){
    check(Array.isArray(selection)&&selection.length>0&&selection.length<=50&&
      selection.every(x=>x&&typeof x.id==='string'&&typeof x.stamp==='string')&&
      new Set(selection.map(x=>x.id)).size===selection.length,invalid)
    const state=this.store.state
    return selection.map(({id,stamp})=>{
      const batch=state.batches.find(b=>b.id===id&&b.project===project)
      check(batch&&valid(batch.id)&&this.available(batch),invalid)
      check(this.stamp(batch)===stamp,stale)
      return {batch,versions:state.versions?.[id]||[]}
    })
  }
  private restorable(p:Pack){
    const keys=new Set(p.moved)
    return this.store.state.batches.filter(b=>b.project===p.project&&keys.has(b.id)&&b.archived&&b.archivedBy===p.key)
  }
  catalog(project:string){
    const state=this.store.state
    check(valid(project),'未找到项目。')
    const groups=state.batches.filter(b=>b.project===project).map(b=>{
      const rows=state.versions?.[b.id]||[]
      return {id:b.id,stamp:this.stamp(b),available:this.available(b),archived:!!b.archived,
        updated:Math.max(b.created,b.events[0]?.at||0,rows[0]?.at||0),versions:rows.length}
    })
    const packs=(state.archives||[]).filter(p=>p.project===project).map(p=>({
      ...summary(p),restorable:this.restorable(p).length,groups:p.groups}))
    return {groups,packs,folder:join(this.home,'archives',project)}
  }
  async preview(project:string,x:Record<string,any>,en:boolean){
    const {patches,pictures,hide,notes}=x
    check([patches,pictures,hide,notes].every(v=>typeof v==='boolean')&&!this.pending.has('pack'),invalid)
    const options={patches,pictures,hide,notes}
    const rows=this.select(project,x.selection)
    const selection:Pick[]=x.selection.map(({id,stamp}:Pick)=>({id,stamp}))
    this.pending.add('pack')
    try{
      const at=Date.now()
      const {binary,files,patches,pictures,versions}=await makePack(this.home,rows,options,at,en)
      this.select(project,selection)
      const info={project,at,files,patches,pictures,versions,key:id(),sha:digest(binary),bytes:binary.length,
        notes,groups:selection.map(r=>r.id),moved:rows.filter(r=>options.hide&&!r.batch.archived).map(r=>r.batch.id)}
      clearTimeout(this.expiry)
      this.draft={info,selection,binary}
      this.expiry=setTimeout(()=>{this.draft=undefined},600000).unref()
      return summary(info)
    }finally{this.pending.delete('pack')}
  }
  private record(project:string,x:Record<string,any>){
    const p=this.store.state.archives?.find(p=>p.project===project&&p.key===x.key)
    check(p&&p.sha===x.sha,stale)
    verify(this.home,p)
    return p
  }
  save(project:string,x:Record<string,any>){
    check(x.confirm===true,stale)
    const state=this.store.state
    if(state.archives?.some(p=>p.key===x.key))return summary(this.record(project,x))
    const d=this.draft
    check(d&&d.info.project===project&&d.info.key===x.key&&d.info.sha===x.sha&&Date.now()-d.info.at<600000,stale)
    const {info,binary,selection}=d
    const rows=this.select(project,selection)
    const changes=rows.map(({batch})=>batch).filter(b=>info.moved.includes(b.id))
    const before=changes.map(b=>({archived:b.archived,archivedBy:b.archivedBy}))
    const previous=state.archives
    // Exclusive create. Verify bytes before changing visibility. A failed save
    // leaves the original groups visible and never replaces an existing file.
    try{
      const path=join(safeFolder(this.home,project,true),name(info))
      if(!existsSync(path))writeFileSync(path,binary,{flag:'wx',flush:true,mode:0o600})
      verify(this.home,info)
      for(const b of changes){b.archived=true;b.archivedBy=info.key}
      state.archives=[info,...previous||[]]
      this.store.save()
    }catch{
      changes.forEach((b,i)=>Object.assign(b,before[i]))
      state.archives=previous
      check(false,failed)
    }
    clearTimeout(this.expiry)
    this.draft=undefined
    return summary(info)
  }
  inspect(project:string,x:Record<string,any>,restore:boolean){
    const p=this.record(project,x)
    const list=this.restorable(p)
    if(!restore)return {verified:true,count:list.length}
    check(x.confirm===true&&x.count===list.length&&list.length&&list.every(b=>this.available(b)),stale)
    for(const b of list){b.archived=false;delete b.archivedBy}
    try{this.store.save()}catch(err){
      for(const b of list){b.archived=true;b.archivedBy=p.key}
      throw err
    }
    return {verified:true,count:list.length}
  }
}
