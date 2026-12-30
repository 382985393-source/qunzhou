import { $,esc,icon,engines,dates,elapsed,api,UiError,notify } from './common.js'
import { L } from './lang.js'

const reasons={
  broken:L('检查修复关联','Inspect revision link'),interrupted:L('核对中断任务','Inspect interruption'),
  failure:L('查看失败项','Inspect failure'),mergeFailed:L('检查合并结果','Inspect integration'),
  decision:L('处理复核意见','Resolve review'),choices:L('对比重叠方案','Compare alternatives'),
  integration:L('选择试合并方案','Select changes to test'),evidence:L('核对验收条件','Verify criteria'),
  delivery:L('审查交付版本','Review delivery'),diff:L('检查未测试改动','Inspect untested changes'),
  remote:L('核对 GitHub 反馈','Check GitHub feedback'),held:L('已暂停','Paused'),
  stopped:L('已停止','Stopped'),blocked:L('检查后续任务','Check dependent task')
}
const labels={interaction:L('交互证据','Interaction evidence'),test:L('测试证据','Test evidence'),screen:L('页面证据','Page evidence'),
 manual:L('人工通过','Manual pass'),fail:L('未通过','Failed'),clear:L('未核对','Unverified')}
const remoteStates={failed:L('检查失败','Checks failed'),changes:L('要求修改','Changes requested'),
 comment:L('有评审意见','Review comments'),ok:L('检查通过','Checks passed'),pending:L('检查未结束','Checks pending'),unknown:L('缺少检查结果','No verified checks')}
const sources={check:L('检查','Check'),status:L('提交状态','Commit status'),review:L('评审','Review')}
const feedbackLabel=p=>sources[p.category]+' #'+p.position+' · '+remoteStates[p.type]
function progressLabel(b){
  const failed=b.tasks.flatMap((t,i)=>t.stage==='failed'?['#'+(i+1)+' '+(t.message||L('执行失败','Task failed'))]:[])
  return [b.flow.ready+'/'+b.tasks.length,...failed].join(' · ')
}
export const tasksDue=data=>data.actions.filter(a=>a.priority<9)
const indexes=items=>items.map(n=>'#'+(n+1)).join(', ')
export function decisionList(data,scope=''){
  const map=new Map(data.batches.map(b=>[b.id,b]))
  const names=new Map(data.projects.map(p=>[p.id,p.name]))
  if(!names.has(scope))scope=''
  const all=data.actions.filter(a=>!scope||map.get(a.id).project===scope)
  const items=all.filter(a=>a.priority<9),parked=all.filter(a=>a.priority===9)
  const affected=new Set(items.flatMap(a=>a.affected.map(i=>a.id+'-'+i)))
  const open=data.batches.filter(b=>!b.archived&&b.busy&&!b.held&&(!scope||b.project===scope))
  const projectOptions=data.projects.map(p=>`<option value="${p.id}" ${scope===p.id?'selected':''}>${esc(p.name)}</option>`).join('')
  const card=a=>{
    const b=map.get(a.id),t=b.tasks[a.task],c=b.candidate
    const label=engines[t?.engine]||'',problem=c?.remote?.problems?.[a.problem]
    const detail=a.kind==='failure'?t?.message:a.kind==='mergeFailed'?c?.message:a.kind==='decision'?(
      c?.review?.status==='issues'?L('待核对 ','Findings ')+c.review.findings.length:L('复核未完成','Review incomplete')):
      a.kind==='choices'?L('重叠文件 ','Overlapping files ')+b.overlap.length:
      a.kind==='remote'?('PR #'+c.remote.number+' · '+feedbackLabel(problem)+(c.remote.offline?L(' · 已过期',' · stale'):'')):''
    return `<a class="decisionItem rank${a.priority}" href="#detail/${b.id}/${a.task??'candidate'}/actions/${scope}/${a.kind}${problem?'/'+problem.key:''}">
      <span class="hintIcon">${icon(a.priority===0?'branch':a.priority===1?'pulse':a.priority===9?'pause':'review',20)}</span>
      <span class="decisionMain"><small>${esc(names.get(b.project))}${t?' · #'+(a.task+1)+' · '+esc(label):''}${a.version?' · '+a.version.slice(0,8):''} · ${dates(b.created)}</small>
      <strong>${esc(t?.text||b.goal)}</strong>
      ${detail?`<span>${esc(detail)}</span>`:''}
      ${a.affected.length?`<span class="impact">${L('影响 ','Affects ')}${indexes(a.affected)} · ${a.resume.length?L('修复后可续跑 ','Can resume ')+indexes(a.resume):L('仍有其他限制','Other blockers remain')}</span>`:''}
      </span><span class="decisionGo">${reasons[a.kind]}${icon('right',15)}</span></a>`
  }
  return `<div class="heading actionTitle"><div><h1>${L('待我处理','Needs my input')}</h1>
    <p class="meta">${items.length} ${L('项待办','actions')} · ${affected.size} ${L('项受影响','affected tasks')} · ${open.length} ${L('组运行中','active groups')}</p></div>
    <select id="actionProject" aria-label="${L('筛选项目','Filter project')}"><option value="">${L('全部项目','All projects')}</option>${projectOptions}</select></div>
    ${items.length?`<div class="sheet actionSheet">${items.map(card).join('')}</div>`:
      `<section class="sheet empty"><div class="art">${icon('pass',30)}</div><h2>${L('暂无待办','No decisions needed')}</h2><a class="sourceLink" href="#list">${L('查看全部任务','All tasks')}</a></section>`}
    ${open.length?`<h2 class="actionSubtitle">${L('执行进度','In progress')}</h2><div class="sheet actionSheet">${open.map(b=>`<a class="progressLink" href="#detail/${b.id}/candidate/actions/${scope}/progress"><strong>${esc(b.goal)}</strong><small>${esc(names.get(b.project))} · ${esc(progressLabel(b))}</small>${icon('right')}</a>`).join('')}</div>`:''}
    ${parked.length?`<details class="sheet actionParked"><summary>${L('暂停与停止','Paused and stopped')} · ${parked.length}</summary>${parked.map(card).join('')}</details>`:''}`
}
export function requirements(d){
  const r=d.preflight
  const notes=r?[r.current?L('提交一致','Current base'):L('提交已变，请刷新项目','Base changed. Refresh the project.'),
    !r.tool?L('缺少编程工具','Coding tool missing'):'',!r.runner?L('缺少测试工具','Test tool missing'):'',
    d.test==='off'?L('仅收集差异','Diff only'):r.found?L('已找到测试入口','Test entry found'):L('未找到常见测试入口','No common test entry found'),
    r.dependencies?L('声明了依赖，独立副本不会自动安装','Project dependencies are not installed in the copy'):''].filter(Boolean):[]
  return `<section class="acceptForm">
    <div class="sectionlabel"><strong>${L('验收条件','Acceptance criteria')}</strong>
      <button data-do="extract" class="compact">${icon('list',15)}${L('从目标提取','Use goal lines')}</button></div>
    <textarea id="criteria" rows="3" aria-label="${L('验收条件','Acceptance criteria')}" maxlength="3000" placeholder="${L('可选，每行一条，最多 12 条。交付前逐条核对。','Optional. One per line, up to 12. Verify each before delivery.')}">${esc(d.criteria||'')}</textarea>
    <div class="row"><button data-do="preflight" class="compact">${icon('pulse',15)}${L('检查项目','Check project')}</button>
    <label class="tick"><input type="checkbox" id="rememberMode" ${d.remember?'checked':''}>${L('记住测试方式','Remember test mode')}</label></div>
    ${notes.length?`<p class="muted" role="status">${notes.join(' · ')}</p>`:''}</section>`
}
const flowPassed=p=>!!p?.interaction&&p.frames.length===4&&[1,3].every(i=>p.frames[i].outcome==='pass'&&!p.frames[i].missing&&
  (!p.frames[i].steps&&!p.interaction.more?.length||p.frames[i].steps?.length===1+(p.interaction.more?.length||0)&&p.frames[i].steps.every(x=>x==='pass')))
const outcomes={navigation:L('跳转不符','Navigation failed'),pass:L('交互通过','Interaction passed'),field:L('输入框不可用','Input unavailable'),control:L('控件不可操作','Control unavailable'),
 unchanged:L('操作前已满足','Already matched'),result:L('结果不符','Result mismatch'),reload:L('刷新后不符','Lost after reload'),blocked:L('脚本异常或资源受阻','Script error or blocked resource')}
export const complete=b=>(!b.candidate?.preview?.interaction||flowPassed(b.candidate.preview))&&(!b.criteria?.length||b.criteria.every((_,i)=>{
  const c=b.candidate,e=c?.evidence?.[i]
  return e&&e.type!=='fail'&&e.sha===c.rev?.sha
}))
export const identity=b=>({id:b.id,key:b.candidate.key,sha:b.candidate.rev.sha,preview:b.candidate.preview?.key,evidenceKey:b.candidate.evidenceKey})
export function acceptanceReport(b,quote){
  const c=b.candidate,p=c.preview,r=c.remote
  return ['',L('## 验收记录','## Acceptance records'),'',
    ...(b.criteria||[]).map((v,i)=>{
      const e=c.evidence?.[i]
      return '- '+quote(v)+' · '+labels[e?.type||'clear']+(e?' · '+quote(e.note):'')
    }),
    ...(!b.criteria?.length?[L('- 未设置验收条件','- No criteria specified')]:[]),
    ...(p?[L('- 页面 ','- Page ')+quote(p.path)+' · '+quote(p.selector),...p.frames.map((f,i)=>'- '+describeFrame(f,i))]:[]),
    ...(p?.interaction?[{...p.interaction,button:p.selector},...p.interaction.more||[]].map((v,n)=>
      L('- 交互检查 ','- Interaction ')+(n+1)+' · '+quote([v.field,v.field?values[v.value||'test']:'',v.button,v.page,v.result,v.expected].filter(Boolean).join(' → '))+
      (v.reload?L(' · 刷新复查',' · Reload checked'):'')):[]),
    ...(r?['- PR #'+r.number+' · '+remoteStates[r.status]+' · '+dates(r.at)+(r.offline?L(' · 已过期',' · stale'):'')]:[]),
    ...(b.usage?[L('- 本组工具启动尝试 ','- Group launch attempts ')+b.usage.runs+' · '+elapsed(b.usage.ms)]:[])]
}
function describeFrame(f,i){
  return (i%2?L('候选','Candidate'):L('基线','Base'))+' '+f.width+' × '+f.height+' · '+
    (f.overflow?L('横向溢出','Horizontal overflow'):L('宽度正常','Fits width'))+
    (f.visible===undefined?'':' · '+(f.visible?L('控件可见','Control visible'):L('控件未完整显示','Control not fully visible')))+
    (f.steps?' · '+f.steps.map((x,n)=>'#'+(n+1)+' '+outcomes[x]).join(' / '):f.outcome?' · '+outcomes[f.outcome]:'')+
    (f.missing?' · '+L('未加载资源 ','Unavailable assets ')+f.missing:'')
}
const values={test:'QZ-TEST',invalid:'QZ-INVALID',empty:L('清空','Clear')}
function interactionFields(p,demo){
  const f=p?.interaction
  const input=(id,label,value)=>`<label>${label}<input id="${id}" maxlength="150" value="${esc(value)}"></label>`
  const count=(f?.more?.length||0)+1
  const rows=Array.from({length:5},(_,n)=>{
    const k=n||'',a=n?f?.more?.[n-1]:f
    const sample=demo&&!n
    return `<div class="flowStep" data-step="${n}" ${n>=count?'hidden':''}>
      <div class="logMeta"><strong>${L('步骤 ','Step ')}${n+1}</strong>${n?'':L('使用上方控件选择器','Uses the control selector above')}</div>
      <div class="interactionGrid">
      ${n?input('flowButton'+k,L('控件 CSS','Control CSS'),a?.button):''}
      ${input('flowField'+k,L('输入框 CSS · 可选','Input CSS · optional'),a?.field??(sample?'#code':''))}
      <label>${L('测试输入','Test input')}<select id="flowValue${k}">${Object.entries(values).map(([value,label])=>`<option value="${value}" ${value===a?.value?'selected':''}>${label}</option>`).join('')}</select></label>
      ${input('flowPage'+k,L('跳转路径 · 可选','Destination · optional'),a?.page)}
      ${input('flowResult'+k,L('结果 CSS','Result CSS'),a?.result??(sample?'#result':''))}
      ${input('flowExpected'+k,L('包含文字 · 可选','Contains · optional'),a?.expected??(sample?L('测试码有效','Code accepted'):''))}
      </div><label class="tick"><input type="checkbox" id="flowReload${k}" ${(a?.reload??sample)?'checked':''}>${L('刷新后再检查','Check after reload')}</label>
      </div>`
  }).join('')
  return `<details class="interactionForm" ${f?'open':''}><summary>${L('交互验收','Interaction check')}</summary>
    <p class="muted">${L('每步按回车后检查结果。跨页请填写仓库内的 HTML 相对路径。','Press Enter at each step and check the result. Use a repository-relative HTML path for navigation.')}</p>
    <div class="row flowCount"><label>${L('步骤数','Steps')} <select id="flowCount">${[1,2,3,4,5].map(n=>`<option ${n===count?'selected':''}>${n}</option>`).join('')}</select></label>
      ${demo?`<button class="compact" data-do="twoSteps">${L('填入错误与纠正示例','Use error and correction example')}</button>`:''}</div>
    ${rows}
    <button data-do="runInteraction">${L('运行交互检查','Run interaction check')}</button></details>`
}
export function showSteps(){
  const count=+$('#flowCount').value
  for(const el of document.querySelectorAll('.flowStep'))el.hidden=+el.dataset.step>=count
}
export function twoSteps(){
  $('#flowCount').value='2'
  $('#selector').value=$('#flowButton1').value='#checkout'
  $('#flowField').value=$('#flowField1').value='#code'
  $('#flowResult').value=$('#flowResult1').value='#result'
  $('#flowPage').value=$('#flowPage1').value=''
  $('#flowValue').value='invalid';$('#flowValue1').value='test'
  $('#flowExpected').value=L('测试码无效','Invalid code')
  $('#flowExpected1').value=L('测试码有效','Code accepted')
  $('#flowReload').checked=false;$('#flowReload1').checked=true
  showSteps()
}
export function steps(){
  const [first,...more]=Array.from({length:+$('#flowCount').value},(_,n)=>{
    const k=n||''
    const selector=n?$('#flowButton'+k).value.trim():$('#selector').value.trim()
    const result=$('#flowResult'+k).value.trim()
    if(!selector||!result)throw new UiError('#'+(n+1)+L(' 请填写控件和结果选择器。',' Enter control and result selectors.'))
    return {button:selector,result,field:$('#flowField'+k).value.trim(),expected:$('#flowExpected'+k).value.trim(),
      value:$('#flowValue'+k).value,page:$('#flowPage'+k).value.trim(),reload:$('#flowReload'+k).checked}
  })
  return {...first,more,confirm:true}
}
export function evidenceView(b,data){
  const c=b.candidate,p=c.preview,r=c.remote
  const editable=!b.archived&&!c.branch&&!b.busy&&!c.followId
  const criteria=(b.criteria||[]).map((v,i)=>{
    const e=c.evidence?.[i]
    const types=['clear','manual','fail',...(c.report?.count&&c.report.status==='pass'?['test']:[]),...(p?['screen']:[]),...(flowPassed(p)?['interaction']:[])]
    return `<section class="proofRow"><strong>${i+1}. ${esc(v)}</strong><span class="${e?.type==='fail'?'dangertext':'muted'}">${labels[e?.type||'clear']}</span>
      ${editable&&c.stage==='ready'?`<div class="proofFields"><select id="etype${i}" aria-label="${L('状态','Status')} ${i+1}">${types.map(k=>`<option value="${k}" ${e?.type===k?'selected':''}>${labels[k]}</option>`).join('')}</select>
        <input id="enote${i}" maxlength="600" aria-label="${L('验收说明','Evidence')} ${i+1}" placeholder="${L('用例名称或核对结果','Test name or observation')}" value="${esc(e?.note)}">
        <button data-do="evidence" data-i="${i}">${L('保存','Save')}</button></div>`:`<p>${esc(e?.note)}</p>`}</section>`
  }).join('')
  const revision=editable&&b.test==='node'&&!b.scenario&&c.stage==='ready'&&(!c.review||c.review.accepted||c.review.status==='clear')&&
    (p||Object.values(c.evidence||{}).some(e=>e.type==='fail'))
  const pair=p?`<div class="previews">${p.frames.map((f,i)=>`<figure><figcaption>${describeFrame(f,i)}</figcaption>
    <button class="previewPin" data-do="markScreen" data-i="${i}" ${!revision||!(i%2)?'disabled':''}><img data-screen="${i}" alt="${describeFrame(f,i)}"></button></figure>`).join('')}</div>`:''
  const choices=['codex','claude'].filter(k=>data.tools[k]&&k!==c.review?.engine)
  return `<div class="checks">
    ${criteria||`<p class="muted">${L('未设置逐条验收条件。','No individual criteria set.')}</p>`}
    ${p||editable?`<section><h3>${L('网页对比','Page comparison')}</h3>
      <p class="muted">${L('生成对比时关闭脚本。交互检查需另行确认。','Page comparisons disable scripts. Interaction checks require separate approval.')}</p>
      ${editable&&data.preview?`<div class="proofFields"><input id="pagePath" aria-label="HTML" value="${esc(p?.path||(b.scenario==='web'?L('index.html','en.html'):'index.html'))}" maxlength="300">
      <input id="selector" maxlength="150" aria-label="CSS" placeholder="${L('控件 CSS 选择器','Control CSS selector')}" value="${esc(p?.selector??(b.scenario==='web'?'#checkout':''))}">
      <button data-do="preview" ${p?.interaction&&!flowPassed(p)?'disabled':''}>${L('生成对比','Compare pages')}</button></div>${interactionFields(p,b.scenario==='web')}`:!data.preview&&editable?`<p>${L('请安装预览组件和浏览器。','Install the preview component and browser.')}</p>`:''}
      ${p?.interaction?`<p class="flowResult ${flowPassed(p)?'':'failed'}">${flowPassed(p)?L('候选两种宽度均通过','Candidate passed at both widths'):L('交互未通过，请重新检查后再交付','Interaction failed. Rerun before delivery.')} · ${esc(p.interaction.result)} ${p.interaction.reload?L(' · 含刷新',' · Includes reload'):''}</p>`:''}
      ${p?`<p class="muted">${esc(p.path)} · ${dates(p.at)}${revision?L(' · 选中候选截图可标注位置',' · Select a point in a candidate image to annotate'):''}</p>`:''}${pair}</section>`:''}
    ${revision?`<section><label>${L('返工草稿','Revision draft')}<textarea rows="3" id="visualNote" maxlength="1600"></textarea></label>
      <div class="row">${choices.map(k=>`<button data-do="reviseProof" data-key="${k}">${engines[k]} ${L('修复','· Fix')}</button>`).join('')||L('请启用其他编程工具。','Enable another coding tool.')}</div></section>`:''}
    ${c.branch?`<section><h3>GitHub</h3>
      ${r?`<p>PR #${r.number} · ${remoteStates[r.status]} · ${L('检查','Checks')} ${r.checks} · ${L('失败','Failed')} ${r.failed} · ${L('评审','Reviews')} ${r.reviews}</p><p class="muted">${r.offline?L('更新失败，上次读取 ','Sync failed. Last read '):L('上次读取 ','Last read ')}${dates(r.at)}</p>`:''}
      ${r?.problems?.map(item=>`<div class="row feedback" data-problem="${item.key}" tabindex="-1"><span>${feedbackLabel(item)}</span>
        ${item.seen?`<small>${L('已核对','Checked')}</small>`:!r.offline&&!b.archived&&data.github===b.project?
          `<button data-do="readFeedback" data-key="${item.key}" class="compact">${L('标为已核对','Mark checked')}</button>`:''}</div>`).join('')||''}
      ${data.github===b.project&&!b.archived?`<div class="row"><input id="prNumber" aria-label="PR" placeholder="PR #" type="number" min="1" value="${r?.number||''}"><button data-do="syncPr">${L('读取检查','Read checks')}</button></div>`:`<p class="muted">${L('未启用当前项目的只读连接。','Read-only access is off for this project.')}</p>`}</section>`:''}
    </div>`
}
export async function renderScreens(b){
  for(const el of document.querySelectorAll('[data-screen]')){
    if(!el.isConnected)return
    try{
      const result=await api('screen',{...identity(b),frame:+el.dataset.screen})
      if(el.isConnected)el.src=result.src
    }catch(e){if(el.isConnected)notify(e instanceof UiError?e.message:L('图片不可用。','Image unavailable.'),true);return}
  }
}
export function markScreen(b,el,event){
  const field=$('#visualNote'),rect=el.querySelector('img').getBoundingClientRect()
  if(!field||!rect.width||!rect.height)return
  const p=b.candidate.preview,f=p.frames[+el.dataset.i]
  const x=Math.round((event.detail?event.clientX-rect.left:rect.width/2)*f.width/rect.width)
  const y=Math.round((event.detail?event.clientY-rect.top:rect.height/2)*f.height/rect.height)
  field.value='['+p.path+' '+f.width+'×'+f.height+' @ '+x+','+y+'] '+field.value
  field.focus()
}
