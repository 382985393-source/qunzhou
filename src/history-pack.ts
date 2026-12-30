import { lstatSync,readFileSync,realpathSync } from 'node:fs'
import { join } from 'node:path'
import { HistoryZip } from './history-zip.ts'
import { patch,sensitive } from './git.ts'
import { check,type Report } from './process.ts'
import { present } from './locale.ts'
import type { Batch,Candidate,Preview } from './store.ts'
import type { Version } from './history.ts'

export type Selection={batch:Batch,versions:Version[]}
export type Options={patches:boolean,pictures:boolean,notes:boolean,hide:boolean}
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const stamp=(at:number)=>new Date(at).toISOString()
function tests(r?:Report){
  if(r)return {status:r.status,count:r.count,failed:r.failed,skipped:r.skipped,total:r.total}
}
function screenshot(home:string,key:string,index:number){
  const error='截图不可用，请检查文件或取消包含截图。'
  check(/^[a-f0-9]{16}$/.test(key)&&index>=0&&index<4,error)
  const file=join(realpathSync(home),'proofs',key,index+'.png')
  try{
    const stat=lstatSync(file)
    check(stat.isFile()&&stat.size<=6_000_000&&realpathSync(file)===file,error)
    const png=readFileSync(file)
    check(png.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),error)
    return png
  }catch{check(false,error)}
}

// Build a data-only record. Do not serialize the workbench, CLI responses,
// local repository roots, external bindings, session identifiers or logs.
export async function makePack(home:string,selected:Selection[],opt:Options,at:number,en:boolean){
  const zip=new HistoryZip(),groups=[],cards:string[]=[]
  const tr=(a:string,b:string)=>en?b:a
  const formatter=new Intl.DateTimeFormat(en?'en-GB':'zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'shortOffset'})
  const localTime=(date:string|number)=>esc(formatter.format(new Date(date)))
  let versions=0,patches=0,pictures=0
  const until=Date.now()+90000
  const files=new Map<string,string[]>()
  function frames(p?:Preview){
    if(!p)return
    if(opt.pictures&&!files.has(p.key)){
      check(p.frames.length===4,'截图不可用，请检查文件或取消包含截图。')
      files.set(p.key,p.frames.map((_,i)=>{
        const name='screens/'+(++pictures)+'.png'
        zip.add(name,screenshot(home,p.key,i))
        return name
      }))
    }
    return p.frames.map(({width,height,overflow,visible,missing,outcome,steps},i)=>({
      width,height,overflow,visible,missing,outcome,steps,file:files.get(p.key)?.[i]}))
  }
  for(const {batch:original,versions:history} of selected){
    check(Date.now()<until,'归档过大，请减少任务组、差异或截图。')
    const b:Batch=present('view',{batches:[original]},en).batches[0]
    const refs=new Map<string,string>()
    function link(sha?:string){
      if(!sha||!opt.patches)return
      if(!refs.has(sha))refs.set(sha,'patches/'+(++patches)+'.patch')
      return refs.get(sha)
    }
    function candidate(c?:Candidate){
      if(!c)return
      const r=c.review
      return {commit:c.rev?.sha,patch:link(c.rev?.sha),stage:c.stage,tests:tests(c.report),branch:c.branch,
        selected:c.selected,review:r?{status:r.status,engine:r.engine,accepted:r.accepted,
          findings:r.findings.map(f=>({file:f.file,line:f.line,kind:f.kind}))}:undefined,
        evidence:Object.entries(c.evidence||{}).map(([index,v])=>({index:Number(index),type:v.type,
          at:stamp(v.at),note:opt.notes?v.note:undefined})),frames:frames(c.preview)}
    }
    const tasks=b.tasks.map(t=>({text:t.text,stage:t.stage,engine:t.engine,attempt:t.attempt,tests:tests(t.report),
      commit:t.rev?.sha,patch:link(t.rev?.sha),notes:opt.notes?t.notes:undefined,
      earlier:t.history.map(v=>({attempt:v.attempt,commit:v.rev.sha,patch:link(v.rev.sha),tests:tests(v.report)}))}))
    const current=candidate(b.candidate)
    const timeline=history.map(v=>({at:stamp(v.at),kind:v.kind,candidate:candidate(v.candidate)}))
    versions+=timeline.length
    const group={goal:b.goal,base:b.head,created:stamp(b.created),criteria:b.criteria,tasks,current,timeline}
    groups.push(group)
    for(const [sha,path] of refs){
      check(Date.now()<until,'归档过大，请减少任务组、差异或截图。')
      check(/^[a-f0-9]{40,64}$/.test(sha)&&/^[a-f0-9]{40,64}$/.test(b.head),'无法读取改动。')
      const data=await patch(join(home,'runs',b.id,'base.git'),b.head,sha)
      check(data.length>0,'无法读取改动。')
      zip.add(path,data)
    }
    const attach=(path?:string)=>path?' · <a href="'+path+'">'+path+'</a>':''
    const summary=(r?:ReturnType<typeof tests>)=>r?.status==='pass'?tr('通过','Passed')+' '+(r.count??''):
      r?.status==='fail'?tr('未通过','Failed'):tr('未验证','Unverified')
    const kinds:Record<Version['kind'],string>={
      candidate:tr('合并复测','Integration'),web:tr('网页验收','Page check'),evidence:tr('验收记录','Acceptance'),
      review:tr('复核','Review'),report:tr('交付单','Report'),branch:tr('创建分支','Branch created'),
      restored:tr('恢复复测','Restored'),replaced:tr('替换前','Before change')}
    function evidence(c:ReturnType<typeof candidate>){
      if(!c)return ''
      const checks=c.evidence.map(e=>{
        const meaning={manual:tr('人工通过','Manual pass'),screen:tr('页面证据','Page evidence'),fail:tr('未通过','Failed'),
          interaction:tr('交互证据','Interaction evidence'),test:tr('测试证据','Test evidence')}[e.type]
        return '<li>'+esc(b.criteria?.[e.index]||'#'+(e.index+1))+' · '+meaning+(e.note?' · '+esc(e.note):'')+'</li>'
      })
      const sources=(c.frames||[]).map((f,i)=>f.file?'<a href="'+f.file+'">'+(i%2?tr('候选','Candidate'):tr('基线','Base'))+
        ' '+Number(f.width)+' × '+Number(f.height)+'</a>':'').filter(Boolean)
      return (checks.length?'<ul>'+checks.join('')+'</ul>':'')+(sources.length?'<p>'+sources.join(' · ')+'</p>':'')
    }
    cards.push('<article><h2>'+groups.length+'. '+esc(b.goal)+'</h2><small>'+localTime(b.created)+' · '+tr('基线','Base')+' '+esc(b.head.slice(0,10))+'</small>'+
      '<ol>'+tasks.map(t=>'<li>'+esc(t.text)+' · '+summary(t.tests)+attach(t.patch)+
        (t.notes||[]).map(note=>'<p>'+esc(note)+'</p>').join('')+'</li>').join('')+'</ol>'+
      (current?'<p>'+tr('当前合并','Current candidate')+' · '+summary(current.tests)+attach(current.patch)+'</p>'+evidence(current):'')+
      '<details><summary>'+tr('历史快照','Snapshots')+' · '+timeline.length+'</summary>'+
      timeline.map(t=>'<p>'+localTime(t.at)+' · '+esc(kinds[t.kind])+' · '+summary(t.candidate?.tests)+attach(t.candidate?.patch)+'</p>'+evidence(t.candidate)).join('')+
      '</details></article>')
  }
  // Filter strings before encoding so escaping cannot hide a secret marker.
  const manifest=JSON.stringify({format:'qunzhou-history-1',created:stamp(at),groups},(_k,value)=>{
    if(typeof value==='string')check(!sensitive(value),'发现疑似敏感信息，已阻止展示与导出。')
    return value
  },2)
  zip.add('manifest.json',manifest+'\n')
  const title=tr('群舟 · 项目历史','Qunzhou · Project history')
  zip.add('index.html','<!doctype html><html lang="'+(en?'en':'zh-CN')+'"><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>'+title+'</title>'+
    '<style>body{max-width:880px;margin:6vh auto;padding:0 22px 40px;background:#f3f7f7;color:#182f3b;font:16px/1.7 system-ui;overflow-wrap:anywhere}article{background:white;border:1px solid #d9e6e6;margin:18px 0;padding:22px;border-radius:12px}h1{font-size:clamp(24px,5vw,32px)}h2{margin:0;font-size:20px}a,summary{color:#067665}a{display:inline-block;max-width:100%}summary{cursor:pointer}small{color:#486078}</style>'+
    '<h1>'+title+'</h1><p>'+localTime(at)+' · '+tr('仅供核对，请妥善保管。','For review only. Keep this private.')+'</p>'+
    '<p><a href="manifest.json">'+tr('完整清单','Manifest')+'</a> · <a href="SHA256SUMS.txt">SHA-256</a></p>'+
    (opt.patches?'<p>'+tr('每份补丁相对该组基线生成，恢复前请单独核对。','Each patch is relative to its group base. Inspect it before applying.')+'</p>':'')+
    cards.join('')+'</html>')
  return {...zip.finish(new Date(at)),versions,patches,pictures}
}
