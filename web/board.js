import { en, L } from './lang.js'
import { esc, icon, badge, engines, dates, elapsed, reportText } from './common.js'

const labels={all:L("全部","All"),active:L("进行中","In progress"),attention:L("待处理","Attention"),review:L("待审查","For review"),done:L("已交付","Delivered")}
export const numbers=indices=>indices.map(i=>'#'+(i+1)).join(en?', ':'、')
export const stateOf=b=>b.flow.state
export const pending=b=>!b.folded&&b.flow.lane==='review'
export function capacity(data){
  const {used,limit}=data.capacity
  return `<span class="capacity"><span class="slots" aria-hidden="true">${Array.from({length:limit},(_,i)=>'<i class="'+(i<used?'used':'')+'"></i>').join('')}</span>${L("执行中","Running")} ${used} / ${limit}</span>`
}
function reason(b) {
  if(b.flow.state==='followup')return L('修复已另开任务','Revision in a separate group')
  if(b.flow.state==='held')return L('已暂停后续派发','New work paused')
  if(b.flow.state==='reviewing')return L('正在只读复核','Read-only review')
  if(b.flow.state==='decision')return b.candidate.review.status==='issues'?
    L('复核待确认 · ','Review items · ')+b.candidate.review.findings.length:L('复核未完成','Review incomplete')
  if(b.candidate?.branch)return L("分支 ","Branch ")+b.candidate.branch
  if(b.candidate?.message)return b.candidate.message
  if(b.candidate?.stage==='ready')return L("合并结果 · ","Merged · ")+reportText(b.candidate.report)
  if(b.candidate?.stage==='testing')return L("正在复测合并结果","Retesting changes")
  if(b.candidate?.stage==='building')return L("正在合并所选改动","Merging changes")
  if(b.preparing)return L("正在准备独立工作区","Preparing workspace")
  const trouble=b.tasks.findIndex(t=>t.stage==='failed')
  const blocked=b.tasks.filter(t=>t.stage==='blocked').length
  if(trouble!==-1)return L("任务 ","Task ")+(trouble+1)+L(" 未通过"," failed")+(blocked?' · '+blocked+L(" 项阻塞"," blocked"):'')
  if(blocked)return blocked+L(" 项等待处理"," awaiting action")
  if(b.flow.stopped)return b.flow.stopped+L(" 项已停止"," stopped")
  if(b.flow.active||b.flow.waiting)return b.flow.active+L(" 项执行中 · "," running · ")+b.flow.waiting+L(" 项等待"," waiting")
  if(b.overlap.length)return b.overlap.length+L(" 个文件有重叠",b.overlap.length===1?" file overlaps":" files overlap")
  return b.tasks.every(t=>t.report?.status==='pass')?L("各项测试通过","Task tests passed"):L("请检查改动","Review changes")
}
export function board({groups,projects,lane,query,filters}){
  const filtered=groups.filter(b=>lane==='all'||(lane===b.flow.lane&&!b.folded))
  const names=new Map(projects.map(p=>[p.id,p.name]))
  return `<section class="sheet board">
    <div class="filters">${filters?`<div class="segmented" role="group" aria-label="${L("按状态筛选","Filter by status")}">${Object.entries(labels).map(([k,name])=>{
      const count=k==='all'?groups.length:groups.filter(b=>!b.folded&&b.flow.lane===k).length
      return `<button data-do="lane" data-lane="${k}" aria-pressed="${lane===k}">${name}<span>${count}</span></button>`
    }).join('')}</div>`:`<strong>${L("任务组 ·","Groups ·")} ${groups.length}</strong>`}
    <div class="search">${icon('search',15)}<input type="search" id="filter" aria-label="${L("搜索任务","Search tasks")}" value="${esc(query)}" placeholder="${L("项目、任务、工具","Search tasks")}"></div></div>
    ${filtered.map(b=>{
      const name=names.get(b.project)
      const search=[name,b.goal,...b.tasks.flatMap(t=>[t.text,engines[t.engine]])].join(' ')
      const issue=b.tasks.findIndex(t=>t.stage==='failed')
      const link='#detail/'+b.id+(!b.candidate&&issue>=0?'/'+issue:'')
      return `<a href="${link}" class="groupRow" data-search="${esc(search)}">
        <span class="picon ${b.scenario?'lab':''}">${icon(b.scenario?'flask':'folder',19)}</span>
        <div class="groupMain"><h3>${esc(b.goal)}</h3><div class="meta"><span>${esc(name)}</span>${b.command?'<span>'+(b.source?L('修复任务','Revision'):L('AI 总指挥','AI lead'))+'</span>':''}<span>${dates(b.created)}</span><span>${[...new Set(b.tasks.map(t=>engines[t.engine]))].join(' · ')}</span></div></div>
        <div class="progressBlock"><div class="segments" aria-label="${b.flow.ready} ${L("项完成，共"," completed out of ")} ${b.tasks.length} ${L("项","")}">${b.tasks.map((t,i)=>`<span class="${t.stage}" title="${L("任务","Task ")} ${i+1} · ${esc(t.text)}"></span>`).join('')}<small>${b.flow.ready}/${b.tasks.length}</small></div>
        <span class="groupReason ${b.flow.lane}">${esc(reason(b))}</span></div>
        ${badge(b.flow.state)}${icon('right',15)}
      </a>`
    }).join('')}
    <div id="nomatch" class="placeholder" hidden>${L("暂无匹配的任务组","No matching groups")}</div>
  </section>`
}
export function taskHelp(b,i){
  const t=b.tasks[i], {next,needs,retryBarrier}=b.flow.issues[i]
  if(t.stage==='blocked'||(t.stage==='queued'&&needs.length)){
    return `<div class="blockedHelp">${icon('branch',15)}${needs.length?L("等待 ","Waiting for ")+numbers(needs):L("前序已完成，可以继续","Ready to resume")}${needs.length?`<button data-do="task" data-i="${needs[0]}" class="jump">${L("查看前序","See prerequisite")}</button>`:''}</div>`
  }
  if(t.stage==='failed' && next.length&&!retryBarrier)return `<div class="blockedHelp">${icon('branch',15)}${L("影响后续","Blocks ")} ${numbers(next)}</div>`
  return ''
}
export function reportPanel(r,rev,mode,candidate){
  const fields=[[L("用例","Tests"),r?.total],[L("通过","Passed"),r?.count],[L("未通过","Failed"),r?.failed],[L("跳过","Skipped"),r?.skipped]].filter(([,v])=>v!==undefined)
  return `<div class="testbox">
    <h3>${icon(r?.status==='pass'?'pass':'terminal',20)} ${esc(reportText(r))}</h3>
    <p>${esc(mode)}${r?.elapsed?' · '+elapsed(r.elapsed):''}</p>
    ${fields.length?`<div class="reportGrid">${fields.map(([k,v])=>`<div><small>${k}</small><strong class="${v&&k===L("未通过","Failed")?'dangertext':''}">${v}</strong></div>`).join('')}</div>`:''}
    ${(r?.findings||[]).map(f=>`<button data-do="locate" data-file="${f.file}" data-line="${f.line}" class="finding">
      ${icon('code')}<span>${esc(rev.files[f.file]?.path)} ${L("· 第","· Line ")} ${f.line} ${L("行","")}</span>${f.assertion?L("断言失败","Assertion failed"):L("用例失败","Test failed")} ${icon('right',14)}</button>`).join('')}
    ${candidate?L("<p>已选任务与前序改动一起在独立目录中复测。</p>","<p>Selected changes and their prerequisites are retested in a clean workspace.</p>"):''}
    ${rev?`<div class="path">${rev.sha}</div>`:''}</div>`
}
export function retryOptions(b,index,tools){
  const t=b.tasks[index], issue=b.flow.issues[index]
  if(issue.retryBarrier||b.busy||b.archived||b.candidate?.branch||t.engine==='git')return ''
  const lab=t.engine==='lab'
  return `<div class="retryOptions">
    ${!lab?`<label>${L("执行工具","Run with")}<select id="retryTool">${['codex','claude'].map(k=>`<option value="${k}" ${k===t.engine?'selected':''} ${!tools[k]?'disabled':''}>${engines[k]}</option>`).join('')}</select></label>`:''}
    ${issue.next.length?`<label class="tick"><input id="resumeNext" type="checkbox" ${lab?'checked':''}>${L("通过后续跑","After success, resume ")} ${numbers(issue.next)}</label>`:''}
    ${b.tasks.length>1&&b.test==='node'?`<label class="tick"><input id="retryAuto" type="checkbox" ${lab?'checked':''}>${L("全部通过后自动试合并并复测","Automatically merge and retest once all tasks pass")}</label>`:''}
    <button class="primary" data-do="retry">${icon('refresh')}${lab&&b.scenario==='recovery'?L("运行修复示例","Run example fix"):t.stage==='blocked'?L("继续执行","Continue"):L("开始返工","Start revision")}</button></div>`
}
