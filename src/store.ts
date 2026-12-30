import type { Pack } from './archives.ts'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Report, TestMode } from './process.ts'
import type { Assignment } from './plan.ts'
import type { Revision } from './git.ts'
import type { Command, Review } from './command.ts'
import type { Meter } from './meter.ts'
import type { Version } from './history.ts'
import type { Scenario } from './lab.ts'

export const id=()=>randomUUID().replaceAll('-','').slice(0,16)
export type Project={test?:TestMode,id:string,root:string,name:string,branch:string,head:string,lab?:boolean}
export type Stage='queued'|'working'|'testing'|'ready'|'failed'|'blocked'|'cancelled'
export type Task=Assignment & { stage:Stage, attempt:number, started?:number, ended?:number,
  message?:string, rev?:Revision, report?:Report, feedback?:string, previous?:string, repairAttempt?:number, notes:string[],
  history:{rev:Revision,report?:Report,attempt:number,engine?:Assignment['engine']|'candidate'}[] }
export type Evidence={sha:string,type:'manual'|'test'|'screen'|'interaction'|'fail',note:string,at:number}
export type WebStep={field:string,result:string,expected:string,reload:boolean,value?:'test'|'invalid'|'empty',page?:string}
export type Interaction=WebStep&{more?:(WebStep&{button:string})[]}
export type Outcome='pass'|'field'|'control'|'unchanged'|'result'|'reload'|'blocked'|'navigation'
export type Preview={interaction?:Interaction,key:string,path:string,selector:string,at:number,frames:{outcome?:Outcome,steps?:Outcome[],width:number,height:number,overflow:boolean,visible?:boolean,missing:number}[]}
export type Feedback={key:string,type:'failed'|'changes'|'comment',category:'check'|'status'|'review',position:number,seen?:boolean}
export type Remote={problems:Feedback[],number:number,sha:string,binding:string,at:number,status:'failed'|'changes'|'comment'|'ok'|'pending'|'unknown',checks:number,failed:number,reviews:number,offline?:boolean}
export type Candidate={evidence?:Record<number,Evidence>,evidenceKey?:string,preview?:Preview,remote?:Remote,stage:'building'|'testing'|'ready'|'failed'|'cancelled', selected:number[], rev?:Revision,
  report?:Report, message?:string, branch?:string, creating?:boolean, key:string, review?:Review,followId?:string}
export type Batch={restored?:{id:string,entry:string,sha:string,authors:string[],reviewer?:Review['engine']},criteria?:string[],usage?:{runs:number,ms:number},originDraft?:string,id:string,project:string,head:string,branch:string,goal:string,created:number,
  test:TestMode,limit:number,scenario?:Scenario,tasks:Task[],events:{at:number,msg:string}[], candidate?:Candidate,
  source?:{id:string,sha:string},preparing?:boolean,archived?:boolean,archivedBy?:string,held?:boolean,controlKey?:string,command?:Command,autoPending?:boolean,englishExample?:boolean}
export type Draft={lead?:boolean,pair?:string,id:string,text:string,time:number,project?:string}
export type Planning={folder?:string,
  key:string,nonce:string,signature:string,created:number,project:string,head:string,goal:string,
  criteria?:string[],engine:'codex'|'claude',limit:number,ceiling:number,draft?:string,
  lead?:{max:number,repair:boolean,cross:boolean},items?:Assignment[],batch?:string,
  status:'planning'|'planned'|'dispatched'|'interrupted'|'failed'|'stopped'
}
export type Model={archives?:Pack[],meters?:Record<string,Meter>,versions?:Record<string,Version[]>,plans?:Planning[],projects:Project[],batches:Batch[],drafts:Draft[],seen:string[],receipts:Record<string,string>,requestHashes?:Record<string,string>}
export class Store {
  db:DatabaseSync
  state:Model
  tick=Date.now()
  constructor(home:string){
    mkdirSync(home,{recursive:true})
    this.db=new DatabaseSync(join(home,'local.sqlite'))
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
    const rec=this.db.prepare('SELECT data FROM state WHERE id=1').get()
    this.state=rec?JSON.parse(String(rec.data)):{projects:[],batches:[],drafts:[],seen:[],receipts:{}}
    for(const meter of Object.values(this.state.meters||{}))
      for(const entry of meter.entries)if(entry.status==='running')entry.status='interrupted'
    for(const plan of this.state.plans||[])if(plan.status==='planning')plan.status='interrupted'
    for(const b of this.state.batches) {
      b.preparing=false
      delete b.held
      const r=b.candidate?.review
      if(r&&(r.status==='queued'||r.status==='running')){
        r.status='cancelled'
        b.events.unshift({at:Date.now(),msg:'复核已中断，请手动检查。'})
      }
      if(b.autoPending){
        delete b.autoPending
        b.events.unshift({at:Date.now(),msg:'已取消中断前的自动复测，请手动选择结果。'})
      }
      const message='上次运行中断，未自动重试。'
      for(const t of b.tasks) if(['queued','working','testing'].includes(t.stage)){
        t.stage='cancelled'; t.message=message; t.ended=Date.now()
      }
      if(b.candidate){
        if(['building','testing'].includes(b.candidate.stage)){
          b.candidate.stage='cancelled'; b.candidate.message=message
        }
        if(b.candidate.creating) {
          b.candidate.creating=false; b.candidate.message='创建分支时中断，请先在原仓库核对。'
        }
      }
    }
    this.save()
  }
  save() {
    this.db.prepare('INSERT OR REPLACE INTO state VALUES (1,?)').run(JSON.stringify(this.state))
    this.tick++
  }
  log(b:Batch,msg:string) {
    b.events.unshift({at:Date.now(),msg})
    b.events.length=Math.min(120,b.events.length)
    this.save()
  }
}
