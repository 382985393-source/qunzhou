import {esc, dates, icon, engines, api, notify, diffHTML, UiError, reportText} from './common.js'
import {L} from './lang.js'
import {acceptanceReport} from './actions.js'
import {reviewReport} from './command.js'

const states={planning:L('正在规划','Planning'),planned:L('待确认分工','Plan ready'),
  dispatched:L('已派发','Dispatched'),interrupted:L('服务中断','Interrupted'),
  stopped:L('已停止','Stopped'),failed:L('未派发','Not dispatched')}
const kinds={candidate:L('合并复测','Integration'),evidence:L('验收修改','Check saved'),review:L('复核','Review'),
  web:L('网页验收','Page check'),report:L('交付单','Report'),branch:L('已创建分支','Branch created'),
  replaced:L('替换前','Before change'),restored:L('恢复复测','Retested copy')}
const title=L('恢复中心','Recovery')
const reasons={
  assertion:L('断言失败 · 检查实现与预期值','Assertion failed · Check the implementation and expected result'),
  tests:L('测试未通过 · 检查用例和测试环境','Tests failed · Check test cases and the test environment'),
  interrupted:L('服务中断 · 核对上次执行记录','Service interrupted · Check the last run'),
  stopped:L('已手动停止 · 需要时在详情重新确认','Stopped manually · Review before restarting'),
  blocked:L('前序任务已就绪 · 可以续跑','Prerequisites ready · Resume this task'),
  budget:L('预算不足 · 核对项目今日上限','Budget reached · Check the daily limit'),
  unchanged:L('没有新改动 · 检查目标范围和写入权限','No changes · Check scope and write access'),
  timeout:L('执行超时 · 先核对结果，再缩小范围','Timed out · Check results before splitting the task'),
  tool:L('工具未完成 · 检查安装、登录和额度','Tool stopped · Check installation, sign-in and quota'),
  snapshot:L('缺少基线快照 · 请新建任务组','Snapshot unavailable · Create a new group'),
  protected:L('保护检查已阻止 · 请人工核对变更','Safety check blocked this change · Review it manually'),
  branch:L('导入失败 · 核对分支和基线','Import failed · Verify branch and base'),
  conflict:L('合并冲突 · 对比重叠文件后重新选择','Merge conflict · Review overlapping changes'),
  integration:L('合并未完成 · 核对差异和复测结果','Integration incomplete · Check the diff and retest'),
  review:L('复核未完成 · 核对工具状态','Review incomplete · Check the review tool'),
  unknown:L('执行未完成 · 查看任务记录','Execution incomplete · Read the task record')
}
export const recoveryCount=data=>data.recovery.filter(p=>!p.batch).length+
  data.batches.reduce((n,b)=>n+(b.diagnoses?.length||0),0)
const taskList=items=>items.map(i=>'#'+(i+1)).join(', ')
export function recoveryPrompt(b,issue){
  const ids=[issue.index,...issue.next]
  const scope=ids.map(i=>'#'+(i+1)+' · '+engines[b.tasks[i].engine]+' · '+b.tasks[i].text).join('\n')
  return b.goal+'\n'+scope+'\n'+(issue.launches?
    L('仅运行以上任务和受限 Node 测试，最多启动工具 ','Only these tasks and restricted Node tests will run. At most ')+issue.launches+
    L(' 次，可能消耗订阅额度。确认恢复？',' tool launches may use your subscription. Resume?'):
    L('仅运行本地示例，通过后合并复测。确认恢复？','Run the local example, then merge and retest on success?'))
}
function issueRows(data){
  return data.batches.flatMap(b=>(b.diagnoses||[]).map(issue=>{
    const {kind,index,next,launches,gate}=issue
    const selected=b.tasks[index],project=data.projects.find(p=>p.id===b.project)
    const link=`#detail/${b.id}${selected?'/'+index:''}`
    const target=gate==='budget'||kind==='budget'&&!issue.eligible?`<a class="sourceLink" href="#usage/${b.project}">${L('查看用量','Usage')}</a>`:
      gate==='tool'||kind==='tool'?`<a class="sourceLink" href="#links">${L('检查工具','Check tools')}</a>`:''
    return `<article class="logRow remedy"><div><div class="logMeta"><span>${esc(project?.name)}</span><code>${b.head.slice(0,8)}</code>
      ${selected?`<span>#${index+1} · ${engines[selected.engine]} · v${selected.attempt}</span>`:''}</div>
      <h3>${esc(b.goal)}${selected?' · '+esc(selected.text):''}</h3>
      <p class="dangertext">${reasons[kind]}</p>
      ${gate&&gate!=='manual'&&gate!==kind?`<p>${reasons[gate]}</p>`:''}
      ${next.length?`<p>${L('通过后续跑 ','Resume on success ')}${taskList(next)}</p>`:''}
      ${issue.eligible?`<small>${launches?L('工具启动上限 ','Launch limit ')+launches:L('本地示例 · 不调用 AI','Local example · No AI calls')}</small>`:''}
      </div><div class="row">${target}<a class="sourceLink" href="${link}">${L('查看详情','Details')}</a>
      ${issue.eligible?`<button class="primary" data-do="recover" data-id="${b.id}" data-i="${index}" ${data.paused?'disabled':''}>${L('确认恢复','Resume tasks')}</button>`:''}</div></article>`
  })).join('')
}
export function recovery(data){
  const issues=issueRows(data)
  const rows=data.recovery.map(p=>{
    const active=p.status==='planning'
    const project=data.projects.find(item=>item.id===p.project)
    const action=p.batch?`<a class="sourceLink" href="#detail/${p.batch}">${L('查看任务','View tasks')}${icon('right',15)}</a>`:
      active?`<button class="compact danger" data-do="stopPlan" data-key="${p.key}" data-id="${p.project}">${L('停止规划','Stop planning')}</button>`:
      `<button class="compact" data-do="openPlan" data-key="${p.key}">${p.hasItems?L('核对分工','Review plan'):L('恢复草稿','Open draft')}</button>`
    return `<div class="logRow"><div><div class="logMeta">
      <strong class="${active?'inProgress':p.batch||p.hasItems?'':'dangertext'}">${states[p.status]}</strong>
      <span>${dates(p.created)}</span><span>${esc(project?.name)}</span><code>${p.head.slice(0,8)}</code></div>
      <h3>${esc(p.goal)}</h3><small>${engines[p.engine]} · ${p.lead?L('总指挥','AI lead'):L('手动分工','Manual setup')} · ${L('工具启动上限 ','Launch limit ')}${p.ceiling}</small></div>${action}</div>`
  }).join('')
  return `<div class="heading"><div><h1>${title}</h1><p class="meta">${L('仅恢复已确认的范围，保留已通过的独立任务。','Resume only the confirmed tasks. Completed independent tasks are kept.')}</p></div>
    <button data-do="refreshLog">${icon('refresh')}${L('刷新','Refresh')}</button></div>
    ${issues?`<h2 class="recoveryTitle">${L('失败诊断','Failure diagnosis')}</h2><section class="sheet logSheet" id="diagnoses">${issues}</section>`:''}
    <h2 class="recoveryTitle">${L('规划记录','Planning history')}</h2>
    <div class="sheet logSheet">${rows||`<div class="placeholder">${L('暂无规划记录','No planning requests yet')}</div>`}</div>`
}
export const historyPage=b=>`<a href="#detail/${b.id}" class="sourceLink">${icon('back')}${L('返回任务','Back to tasks')}</a>
  <div class="heading"><div><h1>${L('版本历史','Version history')}</h1><p class="meta">${esc(b.goal)}</p></div>
  <button data-do="refreshLog">${icon('refresh')}${L('刷新','Refresh')}</button></div>
  <section id="timeline" class="sheet logSheet" aria-live="polite"></section>`
export async function timeline(b,el,page=0){
  try{
    const result=await api('versions',{id:b.id,page})
    if(!el.isConnected)return
    const rows=result.rows.map((v,i)=>{
      const tools=`<div class="row">
        <button class="compact" data-do="version" data-key="${v.key}">${L('看记录','Details')}</button>
        <button class="compact" data-do="versionDiff" data-key="${v.key}">${L('看改动','Changes')}</button>
        ${b.candidate?.rev&&b.candidate.rev.sha!==v.sha?`<button class="compact" data-do="versionCompare" data-key="${v.key}">${L('对比当前','Compare to current')}</button>`:''}
        ${v.copy?`<a class="sourceLink" href="#detail/${v.copy}">${L('查看副本','View copy')}</a>`:
          !b.archived&&!b.busy?`<button class="compact" data-do="restore" data-key="${v.key}" data-sha="${v.sha}">${L('恢复为新组','Restore as new group')}</button>`:''}
        </div>`
      const checked=b.criteria?.length?L('已记录 ','Recorded ')+v.checked+'/'+b.criteria.length:''
      const status=v.status==='pass'?L('复测通过','Retest passed'):v.status==='fail'?L('复测未通过','Retest failed'):L('未完成复测','Not verified')
      return `<article><div class="logRow"><div><div class="logMeta"><strong>#${result.total-page*20-i} · ${kinds[v.kind]}</strong>
        <span>${dates(v.at)}</span><code>${v.sha.slice(0,8)}</code></div>
        <div class="logMeta">${esc([status,checked,v.branch].filter(Boolean).join(' · '))}${v.failed?`<span class="dangertext">${v.failed}${L(' 项未通过',' failed checks')}</span>`:''}</div></div>${tools}</div>
        <section class="historyDetail" hidden></section></article>`
    }).join('')
    const pager=result.total>20?`<div class="row logPager">${[page-1,page+1].map(n=>n>=0&&n*20<result.total?`<button data-do="historyPage" data-i="${n}">${n<page?L('上一页','Previous'):L('下一页','Next')}</button>`:'').join('')}</div>`:''
    el.innerHTML=rows+pager||`<div class="placeholder">${L('暂无历史快照。下次合并、验收或导出时会保留记录。','No snapshots yet. Merge, save a check or export a report to keep a record.')}</div>`
  }catch(e){notify(e instanceof UiError?e.message:L('请刷新历史记录。','Refresh history.'),true)}
}
export async function inspectVersion(b,button,op,key){
  const el=button.closest('article').querySelector('.historyDetail')
  if(!el.hidden&&el.dataset.op===op){el.hidden=true;return}
  if(op==='version'){
    const v=await api('version',{id:b.id,entry:key})
    const lines=[reportText(v.candidate.report),...reviewReport(v.candidate),...acceptanceReport(v,String)]
    el.innerHTML=`<div class="logMeta"><strong>${L('历史记录 · 仅供核对','Historical record · For reference')}</strong>
      <button class="compact" data-do="historyReport" data-key="${key}">${L('下载历史交付单','Download historical report')}</button></div>
      <pre>${esc(lines.join('\n').replace(/^## /gm,''))}</pre>`
  }else{
    const current=op==='versionCompare'?b.candidate.rev.sha:undefined
    const {diff}=await api('versionDiff',{id:b.id,entry:key,current})
    el.innerHTML=`<div class="logMeta">${current?L('历史版本 → 当前候选','Historical → Current candidate'):L('基线 → 历史版本','Base → Historical')}</div>${diffHTML(diff,false)}`
  }
  el.dataset.op=op;el.hidden=false
}
