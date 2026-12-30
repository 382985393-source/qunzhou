import { requirements } from './actions.js'
import { esc, engines, icon } from './common.js'
import { L } from './lang.js'

const title=L('AI 总指挥','AI lead')
const launch=L('试跑示例','Run example')
const trial=()=>`<button data-do="lab" data-key="command">${icon('play')}${launch}</button>`
export function leadEntry(){
  return `<section class="leadEntry">
    <div class="leadCopy"><h2>${title}</h2><div>${[L('拆分目标','Plan'),L('并行执行','Run in parallel'),L('合并复测','Merge & test'),L('可选复核','Optional review')].join(icon('right',13))}</div></div>
    <svg viewBox="0 0 240 88" class="leadMap" aria-hidden="true" fill="none">
      <g stroke="currentColor" stroke-width="1.5"><path d="M10 44H40C62 44 60 13 82 13H143C165 13 163 44 186 44H226M40 44H186M40 44C62 44 60 75 82 75H143C165 75 163 44 186 44"/>
        ${[[10,44],[95,13],[127,44],[95,75],[186,44]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="5" fill="#fbfffe"/>`).join('')}</g>
      <g fill="#087866"><circle cx="95" cy="13" r="3"/><circle cx="95" cy="75" r="3"/><circle cx="127" cy="44" r="3"/><circle cx="226" cy="44" r="8"/></g>
      <path d="M222 44l3 3 5-6" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <div class="row">${trial()}<button class="primary" data-do="lead">${icon('branch')}${L('新建指挥任务','Start with a goal')}</button></div></section>`
}

export const cap=d=>1+d.max*(d.repair?2:1)+(d.cross?1:0)
const other=d=>d.engine==='codex'?'claude':'codex'
const ceiling=d=>L('最多调用工具 ','Up to ')+cap(d)+L(' 次',' tool calls')
export function question(d){
  return [engines[d.engine]+' · '+L('自动规划并执行，最多 ','Plan and run up to ')+d.max+L(' 项',' tasks'),
    d.repair?L('每项断言失败最多自动修复一次','At most one repair per task on assertion failure'):'',
    d.cross?L('只读复核 · ','Read-only review · ')+engines[other(d)]:'',
    ceiling(d)+L('，可能消耗订阅额度。继续？','. This may use your subscription. Continue?')].filter(Boolean).join('\n')
}
export function commandForm(d,p,tools,planning,projectPicker,options,option){
  const blocked=planning||!p||!tools[d.engine]
  return `<div class="heading"><div><h1>${title}</h1></div><div class="row">${trial()}<button data-do="manual">${L('手动分工','Manual setup')}</button></div></div>
    <div class="formlayout leadForm">
    <section class="formbox">${projectPicker}
      <label>${L('任务目标','Goal')}<textarea id="goal" maxlength="3600" rows="6" placeholder="${L('例如，修复优惠券超额抵扣，补充临界值测试并检查结算总额。','For example, fix coupon deductions, add boundary tests and verify checkout totals.')}">${esc(d.goal)}</textarea></label>
      <div class="row"><label>${L('规划与执行','Plan and implement')}<select id="engine">${options}</select></label>
      <label>${L('子任务上限','Task limit')}<select id="leadMax">${[1,2,3,4,5,6,7,8].map(n=>option(n,n,d.max)).join('')}</select></label>
      <label>${L('并行上限','Parallel limit')}<select id="limit">${[1,2,3,4].map(n=>option(n,n,d.limit)).join('')}</select></label></div>
      ${requirements(d)}
      <div class="leadPrefs">
      <label class="tick"><input id="leadFix" type="checkbox" ${d.repair?'checked':''}>${L('测试断言失败时，每项自动修复一次','Allow one repair per task after an assertion failure')}</label>
      <label class="tick"><input id="leadReview" type="checkbox" ${d.cross?'checked':''} ${tools[other(d)]?'':'disabled'}>${L('合并复测通过后只读复核 · ','Read-only review after retest · ')}${engines[other(d)]}${tools[other(d)]?'':L('（未检测到）',' (not detected)')}</label>
      </div>
    </section>
    <section class="formbox options">
      <div><h2>${L('本次授权','Run permissions')}</h2><p class="muted">${L('只运行受限 Node 测试。文件重叠时由你选择，创建分支需确认。','Restricted Node tests. You choose overlapping changes and approve branch creation.')}</p></div>
      <div class="budget"><strong>${ceiling(d)}</strong>
      ${[[L('规划','Planning'),1],[L('执行','Execution'),d.max],[L('自动修复','Repairs'),d.repair?d.max:0],[L('独立复核','Review'),+d.cross]].map(([k,n])=>`<div><span>${k}</span><b>${n}</b></div>`).join('')}</div>
      <label class="tick"><input type="checkbox" id="confirm" ${d.confirm?'checked':''}>${L('我信任此项目，允许将相关代码交给所选工具并使用订阅额度。','I trust this project and allow the selected tools to process code and use my subscription.')}</label>
      ${!tools[d.engine]?`<p class="muted">${L('请先安装并登录编程工具。','Install and sign into a coding tool first.')}</p>`:''}
      ${planning?`<button class="danger" data-do="stopPlan">${icon('stop')}${L('停止规划','Stop planning')}</button>`:
        `<button class="primary wide" data-do="runLead" ${blocked?'disabled':''}>${icon('play')}${L('规划并执行','Plan and run')}</button>`}
    </section></div>`
}
const labels={queued:L('等待复核','Review queued'),running:L('复核中','Reviewing'),clear:L('复核未提出问题','No issues reported'),
  issues:L('待人工确认','Needs a decision'),failed:L('复核未完成','Review failed'),cancelled:L('复核已停止','Review stopped')}
const types={boundary:L('检查边界条件','Check boundary conditions'),missingTest:L('补查测试覆盖','Check test coverage'),wrongResult:L('核对计算结果','Verify the result'),
  errorHandling:L('检查异常处理','Check error handling'),state:L('检查状态变更','Check state changes'),compatibility:L('检查兼容性','Check compatibility')}
export function reviewLabel(r){
  return r?.accepted?L('已人工核对','Checked manually'):labels[r?.status]||''
}
export const needsDecision=r=>r&&!r.accepted&&['issues','failed','cancelled'].includes(r.status)
export function journey(b){
  const m=b.command
  if(!m)return ''
  const c=b.candidate,r=c?.review,n=b.tasks.length,fixed=b.tasks.filter(t=>t.repairAttempt).length
  const items=[
    [L('分工','Planned')+' '+n,'branch',true],
    [L('执行','Ready')+' '+b.flow.ready+'/'+n,'terminal',n===b.flow.ready],
    ...(m.repair?[[L('自动修复','Repairs')+' '+fixed,'refresh',fixed>0]]:[]),
    [c?.report?.status==='pass'?L('复测通过','Retest passed'):c?.report?.status==='fail'?L('复测失败','Retest failed'):L('合并复测','Merge & test'),'flask',c?.report?.status==='pass'],
    ...(m.reviewer||r?[[reviewLabel(r)||L('独立复核','Review'),'shield',r?.status==='clear'||r?.accepted]]:[])
  ]
  return `<section class="journey"><strong>${b.source?L("修复任务","Revision"):title}</strong>${items.map(([label,ico,done])=>`<span class="${done?'complete':''}">${icon(ico,15)}${label}</span>`).join(icon('right',13))}
    <small>${b.scenario?L('本机脚本','Local script'):L('指挥调用 ','Lead calls ')+m.calls+' / '+m.ceiling}</small></section>`
}
function reviewers(b,tools){
  if(b.scenario)return ['lab']
  const involved=new Set(),walk=i=>{
    if(involved.has(i))return
    involved.add(i);b.tasks[i].after.forEach(walk)
  }
  b.candidate.selected.forEach(walk)
  return ['codex','claude'].filter(k=>tools[k]&&!b.restored?.authors.includes(k)&&![...involved].some(i=>b.tasks[i].engine===k))
}
export function reviewBox(b,tools){
  const c=b.candidate,r=c.review
  if(c.stage!=='ready'||c.report?.status!=='pass')return ''
  const edit=!b.busy&&!b.archived&&!c.branch&&!c.followId
  const options=edit?reviewers(b,tools):[]
  if(!r&&!options.length)return ''
  const decision=needsDecision(r)
  return `<div class="audit ${decision?'question':''}">
    <div class="row"><strong>${icon('shield')} ${b.scenario?L('示例复核','Sample review'):L('交叉复核','Cross-review')}</strong>
    ${r?`<span>${engines[r.engine]} · ${reviewLabel(r)}</span>`:''}
    ${edit&&decision?`<button class="compact" data-do="acceptReview">${L('我已核对','Mark checked')}</button>`:''}
    ${options.map(k=>`<button class="compact" data-do="review" data-key="${k}">${r?L('再次复核','Review again'):L('只读复核','Request review')}${k==='lab'?'':' · '+engines[k]}</button>`).join('')}</div>
    ${r?.message?`<p>${esc(r.message)}</p>`:''}
    ${(r?.findings||[]).map(f=>`<button data-do="locate" data-file="${f.file}" data-line="${f.line}" class="reviewLink">
      <span>${esc(c.rev.files[f.file]?.path)} · L${f.line}</span>${b.scenario&&f.kind==='missingTest'?L('核对优惠券与金额相等的用例','Check coverage when coupon equals price'):types[f.kind]}${icon('right',14)}</button>`).join('')}
    </div>`
}
export function reviewReport(c){
  const r=c.review
  if(!r)return []
  return ['',L('## 独立复核','## Independent review'),'',engines[r.engine]+' · '+labels[r.status],
    ...(r.accepted?[L('- 已人工核对','- Checked manually')]:[]),
    ...r.findings.map(f=>'- '+types[f.kind]+' · '+L('文件 ','File ')+(f.file+1)+' · L'+f.line)]
}
