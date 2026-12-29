import { $, $$, UiError, esc, icon, dates, time, elapsed, engines, badge, stage, stats, reportText, api, notify, diffHTML } from './common.js'
import { en, L, switchURL } from './lang.js'
import { board, capacity, pending, stateOf, taskHelp, retryOptions, reportPanel, numbers } from './board.js'
import { versions, comparison, startPair, loadComparison } from './compare.js'
import { commandForm, journey, leadEntry, needsDecision, question, reviewBox, reviewReport } from './command.js'
import { confirmFix, followPanel, sourceLink, toolsPanel } from './assist.js'
import { editNotice, recordEdit, savedEdit, guardEdits, updateEdits, discardEdits } from './checks.js'
import { decisionList, tasksDue, requirements, complete, acceptanceReport, identity, evidenceView, renderScreens, markScreen } from './actions.js'
let checkingTools=false,toolResult,connectionProject='',connectionEngine=''
let lane='all', query='', pair=null,planningProject=''
let data, route={}, tab='diff', focus='candidate', attempt, draft, selection=new Set(), busy=false, pairURL='', planning=false, menu=false
let diffKey='',diffText='',renderSerial=0, stopped=false
const project=id=>data.projects.find(p=>p.id===id)
const batch=()=>data.batches.find(b=>b.id===route.id)
const active=b=>b.tasks.some(t=>['working','testing','queued'].includes(t.stage))
const bstage=stateOf
const pickTask=b=>focus==='candidate'?b.candidate:b.tasks[focus]
const reviewable=t=>t.stage==='ready'
const modeNames={node:L("Node.js · 受限测试","Node.js · restricted"),npm:'npm test',python:'Python unittest',off:L("仅收集差异","Diff only")}
const btn=(act,name,ico='',css='',attrs='')=>`<button type="button" class="${css}" data-do="${act}" ${attrs}>${ico?icon(ico):''}${name}</button>`
const attr=(k,v)=>`data-${k}="${esc(v)}"`
const chip=(ico,label)=>`<span class="inline">${icon(ico,15)}${esc(label)}</span>`
const repoMark=p=>`<span class="picon ${p?.lab?'lab':''}">${icon(p?.lab?'flask':'folder',16)}</span>`
const engineMark=e=>`<span class="engine ${e}">${icon(e==='lab'?'flask':'terminal',14)}${engines[e]}</span>`
const realProjects=()=>data.projects.filter(p=>!p.lab)
const option=(v,label,chosen,disabled=false)=>`<option value="${esc(v)}" ${chosen===v?'selected':''} ${disabled?'disabled':''}>${esc(label)}</option>`
const engineOptions=chosen=>['codex','claude'].map(k=>option(k,engines[k]+(data.tools[k]?'':L(" · 未检测到"," · not detected")),chosen,!data.tools[k])).join('')
function setRoute(){
  lane='all';query='';pair=null
  const [name,id,idx,from,scope,kind,problem]=location.hash.slice(1).split('/')
  route={name:name||'list',id,from,scope}
  menu=false
  $('#notice').hidden=true
  if(route.name==='detail'){
    const b=batch()
    if(b){
      const issue=b.tasks.findIndex(t=>t.stage==='failed')
      focus=b.tasks[+idx]?+idx:b.candidate?'candidate':issue>=0?issue:0
      attempt=undefined;tab=pickTask(b)?.report?.status==='fail'?'test':'diff'
      if(b.scenario==='web'&&focus==='candidate'&&b.candidate?.rev)tab='proof'
      if(from==='actions'&&focus==='candidate'&&b.candidate?.rev&&['remote','evidence'].includes(kind))tab='proof'
      if(from==='actions'&&kind==='choices'&&versions(b).length>1)pair=startPair(b,focus)
      selection=new Set(b.candidate?.selected||b.tasks.map((_,i)=>i).filter(i=>reviewable(b.tasks[i])))
    }else route={name:'list'}
  }
  if(route.name==='new') {
    const item=data.drafts.find(d=>d.id===id)
    const bound=realProjects().find(p=>p.id===item?.project)
    const p=bound||realProjects().find(p=>p.id===id)||realProjects()[0]
    const e=data.tools.codex?'codex':'claude'
    draft={goal:item?.text.replace(/^\[(手机|Mobile|Slack|Feishu)\]\s*/,'')||'',draft:item?.id,pinned:!!bound,project:p?.id,engine:e,
      lead:idx==='lead'||!!item?.lead,max:3,repair:false,cross:false,items:[],limit:2,test:item?.lead||idx==='lead'?'node':p?.test||'node',trust:false,confirm:false,nonce:crypto.randomUUID(),path:'',head:p?.head}
  }
  render();window.scrollTo(0,0)
  if(kind==='remote'&&/^[a-f0-9]{64}$/.test(problem))$('[data-problem="'+problem+'"]')?.focus()
}
function go(path){
  if(location.hash==='#'+path)setRoute()
  else location.hash=path
}
function rail(){
  const count=data.batches.filter(b=>!b.archived).length
  const ready=data.batches.filter(b=>!b.archived && pending(b)).length
  const path=route.name==='detail'||route.name==='home'?'list':route.name
  const nav=(key,name,ico,n)=>`<a href="#${key}" class="nav ${path===key?'current':''}">${icon(ico,18)}${name}${n?`<span>${n}</span>`:''}</a>`
  return `<aside class="rail ${menu?'shown':''}">
    <a href="#list" class="brand"><img src="/mark.svg" width="35" height="35" alt="">${en?'<strong>Qunzhou</strong>':'<strong>群舟</strong><small>QUNZHOU</small>'}</a>
    <div class="navblock">${nav('list',L("任务台","Tasks"),'board',count)}${nav('actions',L("待我处理","Needs my input"),'check',tasksDue(data).length)}${nav('review',L("待审查","For review"),'review',ready)}${nav('inbox',L("收件箱","Inbox"),'inbox',data.drafts.length)}${nav('archive',L("已归档","Archived"),'archive')}</div>
    <div class="projects"><div class="railtitle">${L("项目","Projects")} ${btn('addProject','','plus','plain',L("aria-label=\"添加项目\"","aria-label=\"Add project\""))}</div>
    ${data.projects.map(p=>`<a class="nav project ${route.name==='project'&&route.id===p.id?'current':''}" href="#project/${p.id}">${icon(p.lab?'flask':'folder')}<strong>${esc(p.name)}</strong></a>`).join('')||L("<small>尚未添加项目</small>","<small>No projects yet</small>")}</div>
    <div class="railbottom"><div class="railtitle">${L("编程工具","Coding tools")}</div>
    ${['codex','claude'].map(k=>`<div class="tool">${icon('terminal',15)}${engines[k]} <small class="${data.tools[k]?'found':''}">${data.tools[k]?L("已检测","Detected"):L("未安装","Not found")}</small></div>`).join('')}
    ${nav('links',L("设备与连接","Connections"),'link')}
    </div></aside>${menu?L("<button class=\"shade\" data-do=\"menu\" aria-label=\"关闭导航\"></button>","<button class=\"shade\" data-do=\"menu\" aria-label=\"Close navigation\"></button>"):''}`
}
const titles={actions:L('待我处理','Needs my input'),home:L("任务台","Tasks"),list:L("任务台","Tasks"),detail:L("任务详情","Task details"),review:L("待审查","For review"),links:L("设备与连接","Connections"),inbox:L("收件箱","Inbox"),archive:L("已归档","Archived"),new:L("新建任务","New task"),add:L("添加项目","Add project"),project:L("项目","Projects")}
function top(){
  const linked=route.name==='detail'||route.name==='new'||route.name==='project'
  const p=project(batch()?.project||route.id)
  return `<header class="top">
    ${btn('menu','','menu','plain mobile',L("aria-label=\"导航\"","aria-label=\"Navigation\""))}
    <div class="crumb">${linked?`<a href="#list">${L("任务台","Tasks")}</a>${icon('right',14)}`:''}${route.name==='detail'&&p?`<a href="#project/${p.id}">${esc(p.name)}</a>${icon('right',14)}`:''}<strong>${titles[route.name]||L("任务台","Tasks")}</strong></div>
    <div class="topactions"><a class="switchLang" href="${switchURL()}" aria-label="${en?'简体中文':'English'}">${en?'中文':'EN'}</a><span id="online" class="online"><i></i>${L("本机运行","Local")}</span>
    ${route.name==='new'?btn('list',L("返回","Back"),'back'):btn('new',L("新建任务","New task"),'plus','primary')}</div></header>`
}
function labControls(){
  return `<section class="labs"><div><h3>${icon('flask',18)} ${L("本地示例","Local examples")}</h3><p class="muted">${L("用固定脚本改代码，运行 Git 和测试。无需订阅。","Runs Git and tests with fixed scripts. No subscription needed.")}</p></div>
    <div class="row">${btn('lab',L('网页验收','Web review'),'compare','',attr('key','web'))}${btn('lab',L("订单修复","Checkout"),'play','',attr('key','checkout'))}${btn('lab',L("合并冲突","Merge conflict"),'','',attr('key','conflict'))}${btn('lab',L("测试失败","Failed test"),'','',attr('key','failure'))}${btn('lab',L("故障续跑","Recovery"),'refresh','',attr('key','recovery'))}</div></section>`
}
function list(){
  const {name,id}=route
  if(name==='actions')return decisionList(data,id)
  const p=name==='project'?project(id):undefined
  const batches=data.batches.filter(b=>(name==='archive'?b.archived:!b.archived) && (!p||b.project===p.id) &&
    (name!=='review'||pending(b)))
  const title=p?.name||titles[name]||L("任务台","Tasks")
  const count=batches.filter(b=>!b.folded&&b.flow.lane==='attention').length
  return `<div class="heading"><div><h1>${esc(title)}</h1>
    <p class="meta">${p?chip('branch',p.branch)+'<span class="mono">'+p.head.slice(0,8)+'</span>':capacity(data)+'<span>'+(en?'Needs attention · '+count:count+' 组待处理')+'</span>'}</p></div>
    <div class="row">${p&&!p.lab?btn('refreshProject',L("刷新基线","Update base"),'refresh','',attr('id',p.id)):''}${btn('pause',data.paused?L("继续派发","Resume queue"):L("暂停派发","Pause queue"),data.paused?'play':'pause')}</div></div>
    ${p?`<div class="path">${esc(p.root)}</div>`:''}
    ${['home','list'].includes(name)?leadEntry():''}
    ${['home','list','project'].includes(name)?`<a href="#actions/${p?.id||''}" class="actionLink">${icon('check',18)}<strong>${L('待我处理','Needs my input')}</strong><span>${tasksDue(data).filter(a=>!p||batches.some(b=>a.id===b.id)).length}</span>${icon('right',16)}</a>`:''}
    ${batches.length?board({groups:batches,projects:data.projects,lane,query,filters:name==='list'||!!p}):
    `<div class="empty"><div class="art">${icon(name==='archive'?'archive':name==='review'?'review':'branch',38)}</div><h2>${name==='review'?L("没有待审查的任务","Nothing to review"):name==='archive'?L("还没有归档","No archived tasks"):L("从一个 Git 项目开始","Start with a Git project")}</h2>
    ${['list','home','project'].includes(name)?btn('new',L("新建任务","New task"),'plus','primary'):''}</div>`}
    ${['home','list'].includes(name)||p?.lab?labControls():''}`
}
function runCard(t,i,b){
  const selected=focus===i, can=reviewable(t)&&!b.candidate?.branch&&!b.archived
  const desc=t.after.length?L("依赖 ","Needs ")+t.after.map(a=>'#'+(a+1)).join(en?', ':'、'):''
  return `<div class="task ${selected?'selected':''}">
    <div class="tasktop">${can?`<input type="checkbox" data-choose="${i}" aria-label="${L("纳入任务","Include task ")} ${i+1}" ${selection.has(i)?'checked':''}>`:icon('terminal',16)}<span class="num">${L("任务","Task ")} ${String(i+1).padStart(2,'0')}</span>${badge(t.stage)}</div>
    <button data-do="task" data-i="${i}" class="taskname">${esc(t.text)}</button>
    <div class="taskinfo">${engineMark(t.engine)}${desc?`<small>${desc}</small>`:''}${stats(t.rev)}</div>
    ${taskHelp(b,i)}
    ${t.stage!=='blocked'&&(t.report||t.message)?`<div class="result ${t.report?.status==='pass'?'success':''}">${icon(t.report?.status==='pass'?'pass':'dot',14)}${esc(t.message||reportText(t.report))}</div>`:''}
  </div>`
}
function sidebar(b){
  const c=b.candidate,can=!b.busy&&!b.archived&&!c?.branch
  return `<div class="worklist"><div class="sectionlabel"><h2>${L("任务分工","Assignments")} <small>${b.tasks.length}</small></h2><span>${L("并行上限","Parallel limit ")} ${b.limit}</span></div>
    ${b.autoPending&&!b.command?L("<div class=\"autoLabel\">通过后自动试合并</div>","<div class=\"autoLabel\">Auto-check after tests pass</div>"):''}
    ${b.tasks.map((t,i)=>runCard(t,i,b)).join('')}
    ${b.overlap.length?`<div class="warning"><strong>${b.overlap.length} ${L("个文件重叠",b.overlap.length===1?"overlapping file":"overlapping files")}</strong>${b.overlap.slice(0,8).map(o=>`<p>${esc(o.path)} ${L("· 任务","· Task")} ${o.indices.map(n=>n+1).join(en?', ':'、')}</p>`).join('')}</div>`:''}
    ${c?`<div class="connector">${icon('merge',17)}</div><button class="candidate ${focus==='candidate'?'selected':''}" data-do="candidate">
      <span class="tasktop"><strong>${L("合并候选","Candidate")}</strong>${badge(c.review?b.flow.state:stage(c))}</span>
      <span class="taskinfo">${L("任务","Task ")} ${c.selected.map(i=>String(i+1).padStart(2,'0')).join(' + ')}${stats(c.rev)}</span>
      </button>`:''}
    ${can&&!(needsDecision(c?.review)&&matchesSelection(c))?btn('integrate',`${c?L("重新合并","Merge again"):L("试合并","Merge")}${L("并复测 ·"," & test · ")} ${selection.size}`,'merge',c?'wide':'primary wide',selection.size?'':'disabled'):''}
    ${b.test==='off'?L("<small class=\"muted\">此组仅可导出补丁。</small>","<small class=\"muted\">Patch export only.</small>"):''}
    ${b.archived?btn('archive',L("恢复任务","Restore"),'refresh','wide'):''}
    </div>`
}
function matchesSelection(c){
  return c && c.selected.length===selection.size && c.selected.every(i=>selection.has(i))
}
function inspector(b){
  const c=focus==='candidate',t=pickTask(b)
  if(!t)return ''
  const old=!c?t.history.find(h=>h.attempt===attempt):null
  const rev=(old||t).rev,r=(old||t).report,ok=r?.status==='pass'
  const canPublish=c && !t.followId && complete(b) && t.stage==='ready' && ok && !t.branch && !b.archived && !b.busy && !needsDecision(t.review) && !t.creating
  const controls=`<div class="row">
    ${rev?btn('download',L("补丁","Patch"),'download','compact'):''}
    ${c&&rev?btn('summary',L("交付单","Report"),'review','compact'):''}
    ${canPublish?btn('deliver',L("创建本地分支","Create branch"),'branch','primary compact',matchesSelection(t)?'':L("disabled title=\"选择已变化，请先重新合并\"","disabled title=\"Your selection changed. Merge and test again.\"")):''}
    ${!c&&!b.busy&&!b.flow.issues[focus].retryBarrier&&!old?btn('feedback',t.stage==='blocked'?L("继续执行","Continue"):t.engine==='lab'&&b.scenario!=='recovery'?L("重新运行","Rerun"):L("返工","Revise"),'refresh','compact'):''}
    ${['working','testing','queued','building'].includes(t.stage)?btn('cancel',L("停止","Stop"),'stop','danger compact'):''}
    </div>`
  const tests=reportPanel(r,rev,modeNames[b.test],c)
  const log=`<div class="events">${b.events.map(e=>`<div><time>${time(e.at)}</time><i></i>${esc(e.msg)}</div>`).join('')}</div>`
  const comment=!c?`<div class="notes">${t.notes.map(n=>`<p>${esc(n)}</p>`).join('')}<label>${L("审查意见","Review notes")}<textarea id="note" maxlength="2400" rows="4" placeholder="${L("写下需要调整的文件、行号或预期行为","File, line or expected behavior")}"></textarea></label>
  <div class="row">${btn('note',L("保存意见","Save note"),'message')}</div>${retryOptions(b,focus,data.tools)}</div>`:''
  const tabs=[['diff',L("代码差异","Diff"),'code'],...(c&&rev?[['proof',L('验收','Acceptance'),'check']]:[]),['test',L("测试结果","Tests"),'flask'],['events',L("活动记录","Activity"),'pulse'],...(!c?[['note',L("意见","Notes"),'message']]:[])]
  return `<article class="inspector">
    <div class="paneltop"><div><h2>${c?L("合并审查","Review changes"):L("任务 ","Task ")+String(focus+1).padStart(2,'0')+L(" · 审查"," · Review")}</h2>
    <div class="meta">${rev?`<span>${rev.files.length} ${L("个文件",rev.files.length===1?"file":"files")}</span>${stats(rev)}`:''}
    ${!c&&t.history.length?`<select id="version" aria-label="${L("切换版本","Revision")}">${[...t.history,t].map(h=>option(h.attempt,L("第 ","v")+h.attempt+L(" 版",""),old?.attempt||t.attempt)).join('')}</select>`:''}</div></div>${controls}</div>
    <div class="tabs">${tabs.map(([k,l,i])=>btn('tab',l,i,k===tab?'active':'',attr('tab',k))).join('')}</div>
    ${t.branch?`<div class="ribbon">${icon('branch',16)}${L("已创建","Created ")} ${esc(t.branch)}</div>`:''}
    ${t.message&&!old&&!(tab==='test'&&r?.reason===t.message)?`<div class="warning">${esc(t.message)} ${!c&&t.stage==='blocked'?taskHelp(b,focus):''}</div>`:''}
    ${!c&&tab==='note'&&b.flow.issues[focus].retryBarrier?`<div class="warning">${esc(b.flow.issues[focus].retryBarrier)}</div>`:''}
    ${ok?`<div class="ribbon">${icon('pass',17)}<strong>${c?L("复测通过","Retest passed"):L("测试通过","Tests passed")}</strong><span>${reportText(r)} · ${elapsed(r.elapsed)}</span>${rev?`<code>${rev.sha.slice(0,8)}</code>`:''}</div>`:''}
    ${c&&tab!=='proof'?reviewBox(b,data.tools)+followPanel(b,data.tools):''}
    ${c&&rev&&!t.followId&&tab!=='proof'&&!complete(b)?`<div class="warning"><button data-do="tab" data-tab="proof" class="compact">${L('核对验收条件','Verify criteria')}</button></div>`:''}
    <div class="panelbody">${tab==='proof'&&c&&rev?evidenceView(b,data):tab==='events'?log:tab==='test'?tests:tab==='note'?comment:
      rev?L("<div id=\"diff\" class=\"diff\"><div class=\"placeholder\">正在读取差异…</div></div>","<div id=\"diff\" class=\"diff\"><div class=\"placeholder\">Loading changes…</div></div>"):
      `<div class="placeholder">${t.stage==='working'||t.stage==='building'?L("正在收集改动…","Collecting changes…"):L("暂无代码差异","No changes yet")}</div>${log}`}</div></article>`
}
function detail(){
  const b=batch(),p=project(b.project)
  const side=pair?comparison(b,pair):''
  if(!side)pair=null
  return `${route.from==='actions'?`<a class="sourceLink backToActions" href="#actions/${esc(route.scope||'')}">${icon('back')}${L('返回待办','Back to actions')}</a>`:''}
    ${b.broken?`<div class="warning">${L('修复关联已变化，请核对原任务和归档记录。','Revision link changed. Check the original task and archive.')}</div>`:''}
    <div class="heading">
    <div><div class="labelrow">${b.scenario?L("<span class=\"example\">本地示例</span>","<span class=\"example\">Local example</span>"):''}${b.archived?L("<span class=\"example\">已归档</span>","<span class=\"example\">Archived</span>"):''}${badge(bstage(b))}</div>
    <h1>${esc(b.goal)}</h1><div class="meta">${chip('folder',p.name)}${chip('branch',b.branch)}<code>${b.head.slice(0,8)}</code>${chip('clock',dates(b.created))}${!b.broken?sourceLink(b):''}${b.usage&&!b.scenario?chip('terminal',L('本组工具启动 ','Group launches ')+b.usage.runs+' · '+elapsed(b.usage.ms)):''}${b.scenario?L("<span>固定脚本 · 未调用 AI</span>","<span>Fixed scripts · No AI calls</span>"):''}</div></div>
    <div class="detailTools row">${!pair&&versions(b).length>1?btn('pairView',L("版本对比","Compare"),'compare'):''}
    ${b.busy&&!b.candidate?.creating&&b.controlKey&&(active(b)||b.held||b.autoPending||b.candidate?.review?.status==='queued')?btn('groupPause',b.held?L('继续本组','Resume group'):L('暂停后续','Pause group'),b.held?'play':'pause'):''}
    ${b.busy&&!b.candidate?.creating?btn('cancelAll',L("全部停止","Stop all"),'stop','danger'):!b.archived&&!b.busy?btn('archive',L("归档","Archive"),'archive','mutebtn'):''}
    </div></div>${editNotice()}${!side?journey(b):''}${side||`<div class="workspace">${sidebar(b)}${inspector(b)}</div>`}`
}
async function showDiff(serial){
  if(!$('#diff'))return
  const b=batch(),t=pickTask(b)
  const rev=focus==='candidate'?t.rev:t.history.find(h=>h.attempt===attempt)?.rev||t.rev
  const key=rev.sha+b.head
  try{
    const result=diffKey===key?diffText:(await api('diff',{id:b.id,index:focus,attempt,sha:rev.sha})).diff
    if(serial!==renderSerial||!$('#diff'))return
    diffText=result;diffKey=key
    $('#diff').innerHTML=diffHTML(result,focus!=='candidate' && (!attempt||attempt===t.attempt) && !b.archived)
  }catch{if(serial===renderSerial && $('#diff'))$('#diff').textContent=L("读取失败，请刷新重试。","Could not load changes. Refresh and try again.")}
}
function inboxPage(){
  return `<div class="heading"><h1>${L("收件箱","Inbox")}</h1><div class="row">${data.links.feishu?btn('importChat',L('读取飞书草稿','Read Feishu drafts'),'refresh'):''}${btn('links',L("设备与连接","Connections"),'link')}</div></div><div class="sheet">
  ${data.drafts.map(d=>`<div class="draftrow"><div><small>${d.project?esc(project(d.project)?.name)+' · ':''}${dates(d.time)}${d.lead?L(' · 总指挥草稿',' · Lead draft'):''}</small><h3>${esc(d.text)}</h3></div><div class="row">${btn('dismiss',L("移出","Dismiss"),'','',attr('id',d.id))}${btn('draft',L("处理","Open"),'send','primary',attr('id',d.id))}</div></div>`).join('')||L("<div class=\"placeholder\">暂无草稿</div>","<div class=\"placeholder\">No drafts</div>")}</div>`
}
function pathControl(){
  return `<label>${L("Git 仓库目录","Git repository")}<div class="pathinput"><input id="root" autocomplete="off" placeholder="${L("输入本地绝对路径","Absolute local path")}" value="${esc(draft?.path||'')}">${btn('add',L("读取项目","Load project"),'folder')}</div></label>`
}
const addProject=()=>`<div class="heading"><h1>${L("添加项目","Add project")}</h1></div><section class="formbox narrow">${pathControl()}<p class="muted">${L("选择有提交记录的可信 Git 仓库。只读取当前提交，未提交的改动留在原目录。","Choose a trusted repository with commits. Uncommitted changes stay in the original folder.")}</p></section>`
function branchChoices(d){
  return `<div class="sectionlabel"><h2>${L("本地分支","Local branches")}</h2>${btn('branches',L("刷新","Refresh"),'refresh','compact')}</div>
    ${d.branches.length?d.branches.map((r,i)=>`<label class="tick"><input type="checkbox" data-ref="${i}" value="${r.sha}" ${d.refs.includes(r.sha)?'checked':''}><span>${esc(r.name)}　<code>${r.sha.slice(0,8)}</code></span></label>`).join(''):L("<p class=\"muted\">没有基于当前提交的其他本地分支。</p>","<p class=\"muted\">No other local branches include the current commit.</p>")}
    <p class="muted">${L("只读已提交的改动。也可选择同仓库内 Orca 工作区已提交的分支。","Only committed changes are imported. Branches from Orca workspaces in this repository are supported.")}</p>`
}
function editor(){
  const d=draft,p=project(d.project)
  const picker=`${realProjects().length?`<label>${L("项目","Projects")}<div class="pathinput"><select id="project" ${d.pinned?'disabled':''}>${realProjects().map(p=>option(p.id,p.name+' · '+p.branch,d.project)).join('')}</select>${d.pinned?'':btn('path',L("添加","Add"),'plus')}</div></label>`:''}
  ${!p||d.add?pathControl():''}
  ${p?`<div class="path">${esc(p.root)} · ${d.head.slice(0,8)}</div>`:''}
`
  if(d.lead)return commandForm(d,p,data.tools,planning,picker,engineOptions(d.engine),option)
  return `<div class="heading"><h1>${L("新建任务","New task")}</h1></div><div class="formlayout">
  <section class="formbox">${picker}  ${p?`<div class="row">${btn('leadMode',L('AI 总指挥','AI lead'),'branch')}${btn('dispatchMode',L("AI 派发","AI tasks"),'terminal',!d.branches?'primary':'')}${btn('branches',L("审查现有分支","Review branches"),'branch',d.branches?'primary':'')}</div>`:''}
  ${d.branches?branchChoices(d):`<label>${L("任务目标","Goal")}<textarea id="goal" rows="4" maxlength="3600" placeholder="${L("例如，修复结算时优惠券抵扣后出现负金额的问题，并补上测试。","For example, fix negative order totals after applying a coupon and add regression tests.")}">${esc(d.goal)}</textarea></label>
      ${requirements(d)}
    <div class="row"><select id="engine" aria-label="${L("默认工具","Default tool")}">${engineOptions(d.engine)}</select>${planning?btn('stopPlan',L("停止拆分","Stop planning"),'stop','danger'):btn('aiPlan',L("AI 拆分","AI plan"),'branch')}
    ${btn('lines',L("按行拆分","Split lines"),'list')}${btn('compare',L("双方案对比","Two variants"),'compare')}</div>
  <div class="separator"></div>
  <div class="sectionlabel"><h2>${L("子任务","Tasks")} <small>${d.items.length||1}</small></h2>${btn('more',L("添加子任务","Add task"),'plus','compact')}</div>
  ${d.items.map((t,i)=>`<div class="subtask"><div class="row"><strong>#${i+1}</strong><select data-engine="${i}" aria-label="${L("任务","Task ")} ${i+1} ${L("工具"," tool")}">${engineOptions(t.engine)}</select>${btn('remove','','x','plain',L("aria-label=\"移除任务\" ","aria-label=\"Remove task\" ")+attr('i',i))}</div>
   <textarea rows="2" data-text="${i}" maxlength="3600" aria-label="${L("任务","Task ")} ${i+1}">${esc(t.text)}</textarea>
   ${i?`<div class="after">${L("等待前序","Wait for")} ${d.items.slice(0,i).map((_,j)=>`<label><input type="checkbox" data-dep="${i}" value="${j}" ${t.after.includes(j)?'checked':''}>#${j+1}</label>`).join('')}</div>`:''}</div>`).join('')||L("<p class=\"muted\">当前使用完整目标执行一项任务。</p>","<p class=\"muted\">One task uses the full goal.</p>")}` }
  </section>
  <section class="formbox options"><h2>${L("执行设置","Run settings")}</h2>
    <label>${L("并行上限","Parallel limit ")}<select id="limit">${[1,2,3,4].map(n=>option(n,n+L(" 项",""),d.limit)).join('')}</select></label>
    <label>${L("测试方式","Tests")}<select id="test">${Object.entries(modeNames).map(([k,n])=>option(k,n,d.test)).join('')}</select></label>
    <p class="muted">${L("使用当前提交的独立副本，不复制本地依赖。只有复测通过才能创建本地分支。","Uses a clean copy without local dependencies. Creating a branch requires a passing retest.")}</p>
    ${['python','npm'].includes(d.test)?`<label class="tick dangertext"><input type="checkbox" id="trust" ${d.trust?'checked':''}>${L("允许执行项目脚本及生成的测试，使用当前系统用户权限。","Allow project scripts and generated tests to run with my system account privileges.")}</label>`:''}
    ${d.test==='node'&&(d.branches||d.items.length>1)?`<label class="tick"><input type="checkbox" id="autoCheck" ${d.auto?'checked':''}>${L("全部通过后自动试合并并复测，文件重叠时手动选择。","Automatically merge and retest after all tasks pass. Review overlapping files manually.")}</label>`:''}
    <label class="tick"><input type="checkbox" id="confirm" ${d.confirm?'checked':''}>${d.branches?L("我信任所选分支，允许运行指定测试。","I trust these branches and allow the selected checks."):L("我信任该项目。AI 拆分和执行会把相关代码交给所选工具，可能消耗订阅额度。","I trust this project. AI planning and execution send relevant code to the selected tools and may use my subscription.")}</label>
    ${btn('start',planning?L("正在拆分…","Planning…"):d.branches?L("导入并检查","Import and check"):L("派发任务","Run tasks"),'send','primary wide',planning?'disabled':'')}
  </section></div>${!p?labControls():''}`
}
function links(){
  const a=data.links, online=a.slack==='online'
  return `<div class="heading"><h1>${L("设备与连接","Connections")}</h1></div>
  <div class="formbox narrow">${toolsPanel(checkingTools,toolResult)}<div class="separator"></div><div class="row">
  <label>${L("项目","Projects")}<select id="remoteProject">${data.projects.map(p=>option(p.id,p.name,connectionProject)).join('')}</select></label>
  <label>${L("编程工具","Coding tools")}<select id="remoteEngine">${engineOptions(connectionEngine||(data.tools.codex?'codex':'claude'))}</select></label></div>
  <label class="tick"><input type="checkbox" id="direct">${L("允许直接派发，限所选项目、1 小时、5 次。会消耗订阅并运行受限 Node 测试。","Allow up to 5 direct requests for this project in one hour. Uses your subscription and restricted Node tests.")}</label>
  <div class="separator"></div><h2>${icon('phone')} ${L("手机审查","Mobile review")}</h2>
  <p class="muted">${L("手机可读所选项目的代码差异和任务，能提交草稿与意见。请通过受信任隧道连接手机端口。","A paired phone can read tasks and diffs for this project, send drafts and leave notes. Use a trusted tunnel for the mobile port.")}</p>
  <label class="tick"><input type="checkbox" id="phoneControl">${L('允许手机暂停本组后续派发、继续和停止任务。','Allow the phone to pause, resume and stop groups in this project.')}</label>
  ${a.phone?.control?`<p class="muted">${L('手机控制已授权','Mobile controls enabled')}</p>`:''}
  ${a.phone?`<p>${a.phone.pending?L("等待配对","Awaiting pairing"):L("已配对 · ","Paired · ")+esc(project(a.phone.project)?.name)+L(" · 剩余直发 "," · Direct runs left ")+a.phone.remaining+L(" 次","")} · ${time(a.phone.until)} ${L("到期","expires")}</p>`:''}
  ${pairURL&&a.phone?.pending?`<label>${L("一次性链接 · 5 分钟有效","Single-use link · valid for 5 minutes")}<input id="pairURL" readonly value="${esc(pairURL)}"></label>`:''}
  <div class="row">${btn('pair',a.phone?L("替换配对","Replace pairing"):L("生成配对链接","Create link"),'link','',data.projects.length?'':'disabled')}${a.phone?btn('unlink',L("撤销","Revoke"),'x'):''}</div>
  <div class="separator"></div><h2>${icon('inbox')} Slack</h2>
  <p>${({off:L("未配置","Not configured"),online:L("已连接","Connected"),connecting:L("连接中","Connecting"),retry:L("暂时离线","Offline")})[a.slack]} ${a.grant?L(" · 剩余直发 "," · Direct runs left ")+a.grant.remaining+L(" 次 · "," · ")+time(a.grant.until)+L(" 到期"," expiry"):''}</p>
  <p class="muted">${L("使用 Socket Mode，只接收指定工作区、频道和成员的提及。默认存到收件箱。","Socket Mode accepts mentions only from the configured workspace, channel and member. They arrive as drafts by default.")}</p>
  ${online||a.grant?btn(a.grant?'lock':'grant',a.grant?L("停止直发","Stop direct runs"):L("允许直发","Allow direct runs"),'shield'):''}
  <div class="separator"></div><h2>${icon('link')} ${L('可选连接','Optional connections')}</h2>
  <p>${L('飞书草稿','Feishu drafts')} · ${a.feishu?esc(project(a.feishu)?.name):L('未配置','Not configured')} ${a.feishu?btn('importChat',L('读取草稿','Read drafts'),'refresh','compact'):''}</p>
  <p>GitHub · ${data.github?esc(project(data.github)?.name)+L(' · 交付后可手动读取 PR 状态',' · Read PR status after delivery'):L('未配置','Not configured')}</p>
  <p>${L('网页对比','Page comparison')} · ${data.preview?L('组件已检测','Component found'):L('组件未安装','Component not installed')}</p>
  <div class="separator"></div><div class="row">${btn('shutdown',L("退出本机服务","Stop service"),'stop','danger')}<small class="muted">${L('群舟','Qunzhou')} 0.5.2</small></div>
  <p class="muted"><small>${L('群舟 · © 2026 Qunzhou Contributors · 社区许可 1.0','© 2026 Qunzhou Contributors · Community License 1.0')}</small></p>
  </div>`
}
function render(){
  const serial=++renderSerial
  const body=({detail,add:addProject,new:editor,links,inbox:inboxPage})[route.name] || list
  $('#app').innerHTML=rail()+`<main>${top()}<div class="canvas">${data.paused?L("<div class=\"warning\">已暂停派发。正在执行的任务会继续运行。</div>","<div class=\"warning\">Queue paused. Running tasks will finish.</div>"):''}${body()}</div></main>`
  if(planning&&route.name==='new')for(const field of $$('.formlayout input,.formlayout select,.formlayout textarea'))field.disabled=true
  if(route.name==='detail')updateEdits(batch(),true)
  if($('#filter'))applyFilter()
  if($('[data-screen]'))void renderScreens(batch())
  if($('#pairDiff'))void loadComparison(batch(),pair,$('#pairDiff'))
  else void showDiff(serial)
}
function refreshSelection(){
  if(route.name!=='detail')return
  const b=batch()
  if(!b)return
  if(!b.candidate && focus==='candidate'){focus=0;tab='diff'}
  const prior=data.prior?.find(p=>p.id===b.id)
  if(b.candidate && !prior?.candidate && focus!=='candidate' && !pair && tab!=='note'){
    focus='candidate';tab=b.scenario==='web'?'proof':'diff';attempt=undefined;selection=new Set(b.candidate.selected)
  }
  if(!b.candidate) {
    b.tasks.forEach((t,i)=>{
      if(!reviewable(t))selection.delete(i)
      else if(prior?.tasks[i]?.stage!=='ready')selection.add(i)
    })
  }
}
async function load(force=false){
  const res=await api('view',{tick:force?undefined:data?.tick})
  if(!force && busy)return false
  if(data && !force && res.tick<data.tick)return false
  if(!res.batches) {
    const changed=JSON.stringify(res.links)!==JSON.stringify(data.links)
    data.links=res.links
    return route.name==='links' && changed
  }
  data={...res,prior:data?.batches}
  refreshSelection()
  return true
}
function requireValue(v,msg){
  if(!v)throw new UiError(msg)
}
function collect(){
  if(route.name!=='new'||!draft)return
  const d=draft
  if(!d.branches){d.goal=$('#goal').value;d.engine=$('#engine').value}
  d.criteria=$('#criteria')?.value??d.criteria
  d.remember=!!$('#rememberMode')?.checked
  d.limit=+$('#limit').value
  if(d.lead){
    d.test='node';d.path=$('#root')?.value||'';d.confirm=$('#confirm').checked
    d.max=+$('#leadMax').value;d.repair=$('#leadFix').checked;d.cross=$('#leadReview').checked
    return
  }
  d.test=$('#test').value;d.trust=!!$('#trust')?.checked;d.confirm=$('#confirm').checked
  d.auto=!!$('#autoCheck')?.checked;d.path=$('#root')?.value||''
  if(d.branches){d.refs=[...new Set($$('[data-ref]:checked').map(el=>el.value))];return}
  d.items=d.items.map((_,i)=>({engine:$(`[data-engine="${i}"]`).value,text:$(`[data-text="${i}"]`).value,
    after:$$(`[data-dep="${i}"]:checked`).map(n=>+n.value)}))
}
async function mutate(op,x={}){
  try{
    const result=await api(op,x)
    await load(true)
    return result
  }catch(error){
    if(op!=='start'||error instanceof UiError)throw error
    // A lost response might follow a successful dispatch. Only look up the receipt.
    const receipt=await api('receipt',x)
    if(!receipt.id)throw error
    await load(true)
    return receipt
  }
}
function chooseTask(index){
  focus=index;attempt=undefined;tab='diff';render()
  if(matchMedia('(max-width:760px)').matches) $('.inspector')?.scrollIntoView({block:'start'})
}
function saveBlob(text,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
  a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),15000)
}
function summary(b){
  const c=b.candidate
  const quote=v=>String(v).replaceAll(/[\r\n]/g,' ').replaceAll(/[\u0060<>\[\]]/g,'')
  const rows=['# '+quote(b.goal),'',L("## 版本","## Revision"),'',L("- 基线 `","- Base `")+b.head+'\u0060',L("- 候选 `","- Candidate `")+c.rev.sha+'\u0060',
    L("- 本地分支 ","- Local branch ")+(c.branch||L("尚未创建","Not created")),L("- 测试方式 ","- Test mode ")+modeNames[b.test],L("- 复测 ","- Retest ")+reportText(c.report),
    '', L("## 任务","## Tasks"),'',...c.selected.map(i=>{
      const t=b.tasks[i]
      return '- '+quote(t.text)+' · '+engines[t.engine]+' · '+reportText(t.report)+(t.after.length?L(" · 包含前序 "," · includes ")+t.after.map(j=>j+1).join(en?', ':'、'):'')
    }), ...reviewReport(c), ...acceptanceReport(b,quote), '', L("## 文件","## Files"),'',...c.rev.files.map(f=>'- \u0060'+quote(f.path)+'\u0060  +'+f.add+' −'+f.del),'',
    L("## 人工复核","## Review checklist"),'',L("- [ ] 已核对行为和测试范围","- [ ] Verify behavior and test coverage"),L("- [ ] 已检查隐私、授权和敏感配置","- [ ] Check privacy, permissions and sensitive configuration"),L("- [ ] 已确认目标分支及回退方式","- [ ] Confirm the target branch and recovery plan"),'']
  saveBlob(rows.join('\n'),'qunzhou-'+c.rev.sha.slice(0,10)+'.md')
}
function download(){
  const b=batch(), t=pickTask(b)
  const rev=focus==='candidate'?t.rev:t.history.find(r=>r.attempt===attempt)?.rev||t.rev
  requireValue(rev?.sha+b.head===diffKey,L("请先查看当前版本的代码差异。","Open the current diff first."))
  saveBlob(diffText,'qunzhou-'+rev.sha.slice(0,10)+'.patch')
}
async function act(el,event){
  const {do:op,id,i,key}=el.dataset
  const b=batch(), d=draft, ctx={id:b?.id,index:focus}
  collect()
  guardEdits(b,op)
  if(op==='findEdit'){
    pair=null;focus='candidate';attempt=undefined;tab='proof';render()
    return $('.pendingRow select')?.focus()
  }
  if(op==='discardEdits'){
    if(discardEdits(b))render()
    return
  }
  if((op==='retry'||op==='integrate'||op==='feedback'&&b.scenario&&b.scenario!=='recovery')&&
    (b.candidate?.preview||Object.keys(b.candidate?.evidence||{}).length||b.candidate?.followId)&&
    !confirm(L('此操作会替换当前候选并清除它的验收记录与返工关联。继续？','This replaces the candidate and clears its acceptance records and revision link. Continue?')))return
  if(op==='extract'){
    const lines=d.goal.split(/[\r\n。！？]+/).map(t=>t.trim()).filter(Boolean)
    requireValue(lines.length&&lines.length<=12&&lines.every(v=>v.length<=240),L('请分行填写最多 12 条验收条件，每条不超过 240 字。','Use up to 12 lines, 240 characters each.'))
    if(d.criteria?.trim()&&!confirm(L('替换已有验收条件？','Replace existing criteria?')))return
    d.criteria=lines.join('\n');d.confirm=false;render();return $('#criteria').focus()
  }
  if(op==='preflight'){
    const mode=d.lead?'node':d.test
    const source=d.project,head=d.head,engine=d.engine
    const result=await api('preflight',{project:source,head,test:mode,engine})
    if(route.name==='new'&&d===draft){collect();if(d.project===source&&d.head===head&&d.test===mode&&d.engine===engine)d.preflight=result;render()}
    return
  }
  if(op==='importChat'){
    const target=project(data.links.feishu)
    if(!target||!confirm(target.name+'\n'+L('只读指定群最近一天的 50 条消息，仅保存指定成员的 /qz 文字草稿。继续？','Read up to 50 messages in the last day and keep only the allowed sender’s /qz text drafts?')))return
    const result=await mutate(op,{project:target.id,confirm:true})
    notify(L('新增草稿 ','New drafts ')+result.count)
    return go('inbox')
  }
  if(op==='evidence'){
    const panel=$('.panelbody'),top=panel.scrollTop
    const type=$('#etype'+i).value,note=$('#enote'+i).value.trim()
    requireValue(type!=='clear'||b.candidate.evidence?.[i],L('请选择验收结论。','Select an outcome.'))
    requireValue(type==='clear'||note,L('请填写可核实的验收说明。','Enter a test name or observation.'))
    if(type==='clear'&&!confirm(L('清除这条验收记录？','Clear this check?')))return
    const keep=$$('#pagePath,#selector,#visualNote').map(el=>[el.id,el.value])
    const submitted={type,note:$('#enote'+i).value}
    try{
      const result=await mutate(op,{...identity(b),index:+i,type,note,confirm:true})
      savedEdit(b,i,submitted,result)
    }catch(error){
      if(batch()?.id===b.id)try{await load(true);render()}catch{}
      throw error
    }
    if(batch()?.id===b.id&&tab==='proof'){
      render()
      for(const [id,value] of keep){const el=$('#'+id);if(el)el.value=value}
      $('.panelbody').scrollTop=top
    }
    notify(L('已保存当前版本的验收记录。','Saved for this revision.'))
    return
  }
  if(op==='preview'){
    if(!confirm(L('在隔离浏览器中对比两版静态页面，截图仅保存在本机。原有页面验收将失效。继续？','Compare static pages in an isolated browser? Images stay local and prior screenshot evidence will expire.')))return
    el.textContent=L('正在生成…','Capturing…')
    try{await mutate(op,{...identity(b),path:$('#pagePath').value.trim(),selector:$('#selector').value.trim(),confirm:true})}
    finally{el.textContent=L('生成对比','Compare pages')}
    if(batch()?.id!==b.id||tab!=='proof')return
    render()
    return $('.previews')?.scrollIntoView({block:'nearest'})
  }
  if(op==='markScreen')return markScreen(b,el,event)
  if(op==='reviseProof'){
    const note=$('#visualNote').value.trim()
    requireValue(note,L('请说明需要修复的问题。','Describe the required fix.'))
    if(!confirm(confirmFix(b,key)))return
    const r=await mutate('follow',{...identity(b),reviewKey:b.candidate.review?.key,engine:key,note,confirm:true})
    return go('detail/'+r.id)
  }
  if(op==='readFeedback'){
    const top=$('.panelbody').scrollTop
    await mutate(op,{...identity(b),problem:key,at:b.candidate.remote.at,confirm:true})
    render()
    if(batch()?.id===b.id&&tab==='proof')$('.panelbody').scrollTop=top
    return notify(L('已在本机核对。','Marked checked locally.'))
  }
  if(op==='syncPr'){
    const num=Number($('#prNumber').value)
    requireValue(Number.isInteger(num)&&num>0,L('请输入有效的 PR 编号。','Enter a valid PR number.'))
    if(!confirm('GitHub · PR #'+num+'\n'+L('读取已配置仓库的检查和复核状态？不会推送。','Read checks and reviews for the configured repository? No push.')))return
    try{await mutate(op,{...identity(b),number:num,confirm:true})}
    catch(e){await load(true);render();throw e}
    return render()
  }
  if(op==='lead')return go('new//lead')
  if(op==='manual'||op==='leadMode'){delete d.preflight;d.lead=op==='leadMode';d.test=d.lead?'node':project(d.project)?.test||'node';d.trust=false;d.confirm=false;delete d.branches;return render()}
  if(op==='runLead'){
    requireValue(d.project&&d.goal.trim(),L('请读取项目并填写任务目标。','Load a project and enter a goal.'))
    requireValue(d.confirm,L('请确认项目可信和订阅用量。','Confirm project trust and subscription use.'))
    if(!confirm(question(d)))return
    planning=true;planningProject=d.project;render()
    try{
      const r=await mutate('start',{project:d.project,head:d.head,goal:d.goal,engine:d.engine,
        nonce:d.nonce,limit:d.limit,test:'node',draft:d.draft,confirm:true,
        criteria:d.criteria,remember:d.remember,command:{max:d.max,repair:d.repair,cross:d.cross,confirm:true}})
      if(d===draft&&route.name==='new')go('detail/'+r.id)
    }finally{
      planning=false
      if(d===draft&&route.name==='new')render()
    }
    return
  }
  if(op==='checkTools'){
    checkingTools=true
    el.disabled=true;el.textContent=L('检查中…','Checking…')
    try{
      const result=await mutate('checkTools')
      toolResult={results:result.results,at:Date.now()}
    }finally{checkingTools=false;if(route.name==='links')render()}
    return
  }
  if(op==='follow'){
    if(!confirm(confirmFix(b,key)))return
    const c=b.candidate
    const reply=await mutate('follow',{id:b.id,key:c.key,sha:c.rev.sha,reviewKey:c.review?.key,
      engine:key,note:$('#fixNote')?.value,confirm:true})
    return go('detail/'+reply.id)
  }
  if(op==='review'||op==='acceptReview'){
    const c=b.candidate
    const prompt=op==='review'?(b.scenario?L('用本机脚本再次检查此版本？','Check this revision with the local script?'):
      engines[key]+L(' 将只读复核目标和代码，可能消耗订阅额度。继续？',' will review the goal and code read-only. This may use your subscription. Continue?')):
      L('已人工检查当前改动和复核记录，允许下一步创建本地分支？','Have you checked this change and its review? This enables branch creation.')
    if(!confirm(prompt))return
    await mutate(op,{id:b.id,key:c.key,sha:c.rev.sha,engine:key,reviewKey:c.review?.key,confirm:true})
    return render()
  }
  if(op==='groupPause'){
    await mutate('control',{id:b.id,controlKey:b.controlKey,intent:b.held?'resume':'hold'})
    return render()
  }
  if(op==='lane'){lane=el.dataset.lane;render();return}
  if(op==='pairView'){pair=startPair(b,focus);render();return}
  if(op==='closePair'){pair=null;render();return}
  if(op==='swap'){pair={left:pair.right,right:pair.left};render();return}
  if(op==='pickSide'){
    requireValue(!b.busy&&!b.archived&&!b.candidate?.branch&&b.tasks[+i]?.stage==='ready',L("当前版本不能选择。","This revision cannot be selected."))
    pair=null;selection=new Set([+i]);chooseTask(+i)
    notify(L("已选择任务 ","Selected task ")+(+i+1)+L("，请复测。",". Merge and retest to proceed."))
    return
  }
  if(op==='locate'){
    tab='diff';render();await showDiff(renderSerial)
    const file=$$('#diff .file')[+el.dataset.file]
    const line=Array.from(file?.querySelectorAll('.line')||[]).find(row=>row.children[1].textContent===el.dataset.line)
    if(file)file.open=true
    const target=line||file
    if(target){target.classList.add('linked');target.scrollIntoView({block:'center'})}
    return
  }
  if(op==='summary'){
    const current=await api('view')
    if(batch()?.id!==b.id||focus!=='candidate')return
    guardEdits(b,op)
    const fresh=current.batches.find(v=>v.id===b.id)
    if(fresh?.changeKey!==b.changeKey||fresh.candidate?.remote?.at!==b.candidate.remote?.at||
      fresh.candidate?.remote?.offline!==b.candidate.remote?.offline){
      await load(true)
      render()
      throw new UiError(L('记录有更新，请核对后重新导出。','Records changed. Review the update before exporting.'))
    }
    return summary(fresh)
  }
  if(op==='line'){
    tab='note';render();$('#note').value='['+el.dataset.ref+'] ';return $('#note').focus()
  }
  if(op==='shutdown'){
    if(!confirm(L("退出本机服务并断开设备？下次可用启动入口重新打开。","Stop the local service and disconnect devices? You can use the launcher to restart it.")))return
    await api('shutdown',{confirm:true});stopped=true
    $('#app').innerHTML=L("<div class=\"placeholder\">群舟已退出，可关闭此页。</div>","<div class=\"placeholder\">Qunzhou stopped. You can close this page.</div>");return
  }
  if(op==='stopPlan')return await api('stopPlan',{project:planningProject||d.project})
  if(['list','links'].includes(op))return go(op)
  if(op==='menu') {menu=!menu;return render()}
  if(op==='new')return go('new/'+(route.name==='project'?route.id:b?.project||''))
  if(op==='addProject')return go('add')
  if(op==='draft')return go('new/'+id)
  if(op==='tab'){tab=el.dataset.tab;return render()}
  if(op==='task')return chooseTask(+i)
  if(op==='candidate')return chooseTask('candidate')
  if(op==='download'){tab='diff';render();await showDiff(renderSerial);return download()}
  if(op==='path'){d.add=!d.add;return render()}
  if(op==='branches'){
    d.branches=await api('branches',{project:d.project});d.refs=[];d.confirm=false;return render()
  }
  if(op==='dispatchMode'){delete d.branches;d.confirm=false;return render()}
  if(op==='start' && d.branches){
    requireValue(d.confirm,L("请确认信任所选分支。","Confirm that you trust the selected branches."))
    const r=await mutate('start',{project:d.project,goal:L("审查本地分支 · ","Local branch review · ")+project(d.project).name,refs:d.refs,
      head:d.head,limit:d.limit,test:d.test,confirm:true,trust:d.trust,auto:d.auto,nonce:d.nonce})
    return go('detail/'+r.id)
  }
  if(op==='more'){
    requireValue(d.items.length<8,L("每批最多 8 项。","Up to 8 tasks per group."))
    d.items.push({text:d.items.length?'':d.goal,engine:d.engine,after:[]});render()
    return $$('[data-text]').at(-1)?.focus()
  }
  if(op==='remove'){
    d.items.splice(+i,1)
    d.items.forEach(t=>t.after=t.after.filter(j=>j!==+i).map(j=>j>+i?j-1:j))
    return render()
  }
  if(['compare','lines','aiPlan','start'].includes(op))requireValue(d.goal.trim(),L("请填写任务目标。","Enter a goal."))
  if(op==='lines'){
    const items=d.goal.split(/[\r\n]+/).map(s=>s.replace(/^\s*(?:[-*•]|\d+[.、)])\s*/,'').trim()).filter(Boolean)
    requireValue(items.length>0 && items.length<=8,L("请填写 1 至 8 行目标。","Enter 1 to 8 lines."))
    d.items=items.map(text=>({text,engine:d.engine,after:[]}))
    return render()
  }
  if(op==='compare'){
    d.items=['codex','claude'].map(e=>({text:d.goal,engine:data.tools[e]?e:d.engine,after:[]}))
    return render()
  }
  if(['aiPlan','start'].includes(op)){
    requireValue(d.project,L("请先读取一个本地项目。","Load a local project first."))
    requireValue(d.confirm,L("请确认项目可信和订阅用量。","Confirm project trust and subscription use."))
    if(op==='aiPlan'){
      planning=true;planningProject=d.project;render()
      try{
        const initial=d.goal
        const r=await api('plan',{criteria:d.criteria,goal:d.goal,project:d.project,head:d.head,engine:d.engine,confirm:true})
        if(route.name==='new' && d===draft){
          collect()
          requireValue(d.goal===initial,L("目标已变化，请重新拆分。","The goal changed. Generate the plan again."))
          d.items=r.items;d.head=r.head;notify(L("拆分完成，请核对后派发。","Plan ready. Review before running."))
        }
      }finally{planning=false;if(d===draft&&route.name==='new')render()}
      return
    }
    const r=await mutate('start',{project:d.project,criteria:d.criteria,remember:d.remember,goal:d.goal,items:d.items.length?d.items:[{text:d.goal,engine:d.engine,after:[]}],
      head:d.head,limit:d.limit,test:d.test,confirm:d.confirm,trust:d.trust,auto:d.auto,nonce:d.nonce,draft:d.draft})
    return go('detail/'+r.id)
  }
  if(op==='lab'){
    const r=await mutate('start',{scenario:key,nonce:crypto.randomUUID()})
    return go('detail/'+r.id)
  }
  if(op==='add'||op==='refreshProject'){
    const p=await mutate('project',{root:op==='add'?$('#root').value:project(id).root})
    if(route.name==='new'){d.project=p.id;d.head=p.head;d.test=d.lead?'node':p.test||'node';d.trust=false;delete d.preflight;d.add=false;d.confirm=false;delete d.branches;d.path='';render();return}
    if(route.name==='add')return go('new/'+p.id)
    notify(L("已读取最新提交。","Loaded the latest commit."))
  }
  if(op==='pause')await mutate('pause',{paused:!data.paused})
  if(op==='archive'){
    await mutate('archive',{id:b.id,archived:!b.archived,changeKey:b.changeKey})
    return go(b.archived?'list':'archive')
  }
  if(op==='cancel'||op==='cancelAll')await mutate('cancel',{id:b.id,index:op==='cancel'?focus:undefined,controlKey:b.controlKey})
  if(op==='integrate'){
    if(b.flow.stopped && !confirm(L('有未通过或未完成的任务。本次只合并已选改动，继续吗？','Some tasks did not finish or pass. Merge only the selected changes?')))return
    await mutate('integrate',{id:b.id,changeKey:b.changeKey,selected:[...selection].sort((a,b)=>a-b)})
    focus='candidate';attempt=undefined;tab='diff'
  }
  if(op==='deliver'){
    const c=b.candidate,p=project(b.project)
    requireValue(matchesSelection(c),L("选择已变化，请先重新合并。","Your selection changed. Merge and test again."))
    if(!confirm(L("已审查 ","Reviewed ")+c.rev.sha.slice(0,8)+L(" 的改动？将在「","? Create a local branch in “")+p.name+L("」新建本地分支，不切换、不推送。","” without switching branches or pushing?")))return
    const result=await mutate('deliver',{...identity(b),changeKey:b.changeKey,confirm:true})
    notify(L("已创建 ","Created ")+result.branch)
  }
  if(op==='feedback' && (!b.scenario||b.scenario==='recovery')){
    tab='note';attempt=undefined;render();$('#note').value=b.tasks[focus].notes.at(-1)||''
    return $('#note').focus()
  }
  if(op==='feedback'||op==='retry'){
    const t=b.tasks[focus]
    const resume=$('#resumeNext')?.checked?b.flow.issues[focus].next:[]
    const engine=$('#retryTool')?.value||t.engine
    const chain=[engines[engine],...resume.map(n=>engines[b.tasks[n].engine])].join(' → ')
    const extra=resume.length?L('通过后续跑 ','Resume after success ')+numbers(resume)+'\n':''
    if(!b.scenario && !confirm(extra+chain+'\n'+L('将调用编程工具，可能消耗订阅额度。继续？','This may use your subscription. Continue?')))return
    await mutate('retry',{...ctx,changeKey:b.changeKey,attempt:t.attempt,engine,resume,auto:!!$('#retryAuto')?.checked,
      feedback:$('#note')?.value.trim()||t.notes.at(-1),confirm:true})
    attempt=undefined;tab='diff'
  }
  if(op==='note'){
    await mutate('note',{...ctx,text:$('#note').value})
    notify(L("已记录意见。","Note saved."))
  }
  if(op==='dismiss'){
    if(!confirm(L("将此草稿移出本地收件箱？","Remove this draft from the local inbox?")))return
    await mutate('dismiss',{id})
  }
  if(['pair','grant','unlink','lock'].includes(op)){
    const direct=$('#direct').checked
    const control=op==='pair'&&$('#phoneControl').checked
    if((op==='pair'&&data.links.phone)||control||direct&&['pair','grant'].includes(op)){
      if(!confirm(op==='pair'?L("生成新链接会撤销已有手机授权。","A new link revokes any previous pairing.")+'\n'+project($('#remoteProject').value).name+' · '+(control?L('可暂停、继续和停止','Pause, resume and stop'):L('仅审查','Review access'))+(direct?L(' · 可直发 5 次',' · 5 direct runs'):''):L("确认授权指定 Slack 成员直接派发？","Allow the specified Slack member to run tasks directly?")))return
    }
    const result=await mutate(op,{direct,control,project:$('#remoteProject').value,engine:$('#remoteEngine').value||'codex',confirm:true})
    pairURL=result.link||''
  }
  render()
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-do]')
  if(!el || (busy && el.dataset.do!=='stopPlan'))return
  if(el.dataset.do==='stopPlan'){try{await act(el)}catch(e){notify(e instanceof UiError?e.message:L("请检查服务状态。","Check the local service."),true)}return}
  busy=true;el.disabled=true
  try{await act(el,e)}catch(error){notify(error instanceof UiError?error.message:L("操作未完成，请刷新检查任务状态。","Could not finish. Refresh to check the task status."),true)}
  finally{busy=false;if(el.isConnected)el.disabled=false}
})
document.addEventListener('change',e=>{
  const el=e.target
  if(route.name==='detail')recordEdit(batch(),el)
  if(el.id==='actionProject')return go('actions/'+el.value)
  if(el.id==='remoteProject'||el.id==='remoteEngine'){
    connectionProject=$('#remoteProject').value
    connectionEngine=$('#remoteEngine').value
    $('#direct').checked=false;$('#phoneControl').checked=false
    return
  }
  if(el.matches('[data-side]')){
    pair[el.dataset.side]=el.value
    return render()
  }
  if(el.matches('[data-choose]')){
    const i=+el.dataset.choose
    if(el.checked)selection.add(i);else selection.delete(i)
    const b=batch(),integrate=$('[data-do="integrate"]')
    if(needsDecision(b.candidate?.review)&&!!integrate===matchesSelection(b.candidate))return render()
    const deliver=$('[data-do="deliver"]')
    if(deliver){deliver.disabled=!matchesSelection(b.candidate);deliver.title=deliver.disabled?L("选择已变化，请先重新合并","Your selection changed. Merge and test again."):''}
    if(integrate){integrate.disabled=!selection.size;integrate.innerHTML=icon('merge')+(b.candidate?L("重新合并","Merge again"):L("试合并","Merge"))+L("并复测 · "," & test · ")+selection.size}
  }
  if(el.matches('[data-choose]'))updateEdits(batch())
  if(el.id==='version'){attempt=+el.value;tab='diff';render()}
  if(route.name==='new'&&draft.lead&&['leadMax','leadFix','leadReview','engine','limit'].includes(el.id)){
    collect();draft.confirm=false
    if(el.id==='engine'){delete draft.preflight;draft.cross=false}
    return render()
  }
  if(route.name==='new' && ['project','test','engine'].includes(el.id)){
    collect()
    if(el.id==='project'){draft.test=draft.lead?'node':project(el.value)?.test||'node';draft.trust=false;draft.project=el.value;draft.head=project(el.value)?.head;draft.confirm=false;delete draft.branches}
    delete draft.preflight
    if(el.id==='test')draft.trust=false
    render()
  }
})
function applyFilter(){
  const v=query.trim().toLowerCase()
  $$('[data-search]').forEach(r=>r.hidden=!r.dataset.search.toLowerCase().includes(v))
  $('#nomatch').hidden=!!$('[data-search]:not([hidden])')
}
document.addEventListener('input',e=>{
  if(route.name==='detail')recordEdit(batch(),e.target)
  if(e.target.id!=='filter')return
  query=e.target.value;applyFilter()
})
window.addEventListener('hashchange',()=>{if(data&&!stopped)setRoute()})
async function poll(){
  if(stopped)return
  try{
    if(!busy&&!document.hidden){
      if(!data){await load(true);setRoute()}
      else if(route.name!=='new' && route.name!=='add' && !$('#note') && (!$('.checks')||batch()?.busy) && !$('#fixNote')?.value && !$('#direct')?.checked && !$('#phoneControl')?.checked && document.activeElement?.id!=='filter'){
        const prev=data.tick,changed=await load()
        if(changed&&!busy){
          if(route.name==='links' && prev===data.tick && $('#direct')?.checked)return
          render()
        }
      }
      if($('#online'))$('#online').innerHTML=L("<i></i>本机运行","<i></i>Local")
    }
  }catch{
    if($('#online'))$('#online').textContent=L("连接中断","Disconnected")
    else $('#app').textContent=L("本机服务暂不可用，正在重连…","Service unavailable. Reconnecting…")
  }finally{setTimeout(poll,batchSafe()?950:3500)}
}
function batchSafe(){return data?.batches.some(b=>b.busy)}
void poll()
