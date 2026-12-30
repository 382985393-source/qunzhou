import type { Batch, Evidence } from './store.ts'
import { id } from './store.ts'
import { passedInteraction } from './interaction.ts'
import { busy } from './flow.ts'
import { git, inspect, raw, sensitive } from './git.ts'
import { check, input, locate, type TestMode } from './process.ts'

export function criteria(value:unknown){
  if(value===undefined||value==='')return
  check(typeof value==='string'&&value.length<=3000,'验收条件最多 12 条，每条不超过 240 字。')
  const lines=[...new Set(value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))]
  check(lines.length<=12&&lines.every(x=>x.length<=240&&!x.includes('\0')),'验收条件最多 12 条，每条不超过 240 字。')
  check(!lines.some(sensitive),'请移除疑似密钥。')
  return lines.length?lines:undefined
}
export function withCriteria(goal:string,items?:string[],en=false){
  return items?.length?goal+(en?'\nAcceptance criteria:\n':'\n验收条件如下\n')+items.map(t=>'- '+t).join('\n'):goal
}
export function evidence(b:Batch,x:Record<string,any>){
  const c=b.candidate
  check(!b.archived&&!busy(b)&&c?.rev&&!c.branch&&!c.followId&&c.stage==='ready'&&c.key===x.key&&
    c.rev.sha===x.sha&&x.evidenceKey===c.evidenceKey&&x.confirm===true,'当前结果已变，请重新打开合并审查。')
  check(Number.isInteger(x.index)&&b.criteria?.[x.index]&&['manual','test','screen','interaction','fail','clear'].includes(x.type),'请检查验收条件、证据和版本。')
  const items={...c.evidence}
  if(x.type==='clear')delete items[x.index]
  else{
    const note=input(x.note,600,'验收说明')
    check(!sensitive(note),'请移除疑似密钥。')
    if(x.type==='test')check(c.report?.status==='pass'&&(c.report.count??0)>0,'请检查验收条件、证据和版本。')
    if(x.type==='interaction')check(c.preview&&x.preview===c.preview.key&&passedInteraction(c.preview),'请检查验收条件、证据和版本。')
    if(x.type==='screen')check(c.preview&&x.preview===c.preview.key&&c.preview.frames.length===4,'请检查验收条件、证据和版本。')
    const record:Evidence={sha:c.rev.sha,type:x.type,note,at:Date.now()}
    items[x.index]=record
  }
  c.evidence=items
  c.evidenceKey=id()
}
export async function preflight(root:string,head:string,test:TestMode,engine?:string){
  const meta=await inspect(root)
  const files=(await git(root,['ls-tree','-r','-z','--name-only',meta.head])).split('\0')
  let dependencies=false,script=false
  if(files.includes('package.json')){
    const json=await raw(root,['show',meta.head+':package.json'])
    try{
      const pkg=JSON.parse(json.data.toString())
      script=!!pkg?.scripts?.test
      dependencies=!!(Object.keys(pkg?.dependencies||{}).length+Object.keys(pkg?.devDependencies||{}).length)
    }catch{}
  }
  return {current:meta.head===head,tool:!engine||!!locate(engine==='codex'?'codex':'claude'),
    runner:test==='node'||test==='off'||!!locate(test),dependencies,script,
    found:test==='node'?files.some(f=>/(^|\/)(test\/.*|test|.+[.-]test|test-.+)\.[mc]?[jt]s$/.test(f)):
      test==='python'?files.some(f=>/(^|\/)test[^/]*\.py$/.test(f)):test==='npm'?script:false}
}
