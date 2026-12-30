import {L} from './lang.js'
import {esc,elapsed,dates,engines,icon} from './common.js'

const bytes=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':n>=1024?(n/1024).toFixed(1)+' KB':n+' B'
const available=u=>u.remaining===null?L('未设上限','No limit'):L('今日剩余 ','Left today ')+u.remaining+' / '+u.limit
const projectSelect=(projects,active)=>`<select id="usageProject" aria-label="${L('项目','Project')}">${projects.map(p=>`<option value="${p.id}" ${p.id===active?'selected':''}>${esc(p.name)} · ${p.head.slice(0,8)}</option>`).join('')}</select>`
function counters(t){
  const completed=t.runs-t.running-t.stopped-t.interrupted
  const rate=completed?Math.round(t.failed/completed*1000)/10+'%':'—'
  return `<div class="usageStats">${[[L('启动次数','Launches'),t.runs],[L('工具耗时','Tool time'),elapsed(t.ms)],
    [L('失败率','Failure rate'),rate],[L('运行中','Active'),t.running]].map(([label,value])=>`<div><small>${label}</small><strong>${value}</strong></div>`).join('')}</div>`
}
const categories={archives:L('归档包','History ZIPs'),runs:L('任务工作区','Worktrees'),screens:L('截图','Screenshots'),plans:L('规划副本','Plan copies'),examples:L('样例仓库','Samples')}
const total=parts=>Object.values(parts).reduce((n,s)=>n+s.bytes,0)
export function space(inventory,p,batches){
  if(!inventory)return ''
  const parts=inventory.sizes[p.id]
  if(!parts)return ''
  const all=total(parts)
  const large=batches.filter(b=>b.project===p.id&&inventory.groups[b.id]?.files)
    .sort((a,b)=>inventory.groups[b.id].bytes-inventory.groups[a.id].bytes).slice(0,10)
  const overall=Object.values(inventory.sizes).reduce((sum,item)=>sum+total(item),0)+total(inventory.shared)+inventory.database.bytes
  return `<div class="usageSpace">
    <div class="logMeta">${dates(inventory.at)} · ${L('当前项目','Project')} ${bytes(all)} · ${L('已统计总量','Total scanned')} ${bytes(overall)}</div>
    ${Object.entries(categories).map(([key,label])=>`<div class="sizeLine"><span>${label}</span>
      <meter min="0" max="${all||1}" value="${parts[key].bytes}"></meter><strong>${bytes(parts[key].bytes)}</strong>
      <small>${parts[key].files} ${L('个文件','files')}</small></div>`).join('')}
    <p class="muted">${L('共享数据库','Shared database')} ${bytes(inventory.database.bytes)} · ${L('未归属文件','Unassigned files')} ${bytes(total(inventory.shared))}</p>
    ${large.length?`<details class="largeGroups"><summary>${L('占用最大的任务组','Largest groups')} · ${large.length}</summary>
      ${large.map(b=>`<a href="#history/${b.id}"><span>${esc(b.goal)}</span>
        <strong>${bytes(inventory.groups[b.id].bytes)}</strong>${icon('right',13)}</a>`).join('')}</details>`:''}
    ${inventory.skipped||inventory.truncated?`<p class="dangertext">${L('部分统计，已跳过 ','Partial scan. Skipped ')}${inventory.skipped}${inventory.truncated?L(' · 达到扫描上限',' · Scan limit reached'):''}</p>`:''}</div>`
}
function budget(u,p){
  const t=u.today
  return `<div class="sheet usageBlock"><div class="sectionlabel"><h2>${L('今日工具用量','Today’s tool usage')}</h2><small>${u.day}</small></div>
    ${counters(t)}
    <div class="usageSplit">${['codex','claude'].map(k=>`<div><strong>${engines[k]}</strong><span>${L('启动 ','Runs ')}${u[k].runs} · ${L('失败 ','Failed ')}${u[k].failed} · ${elapsed(u[k].ms)}</span></div>`).join('')}</div>
    <p class="meta">${L('规划','Plans')} ${t.plan} · ${L('执行','Tasks')} ${t.work} · ${L('返工','Repairs')} ${t.repair} · ${L('复核','Reviews')} ${t.review} · ${L('无改动','No changes')} ${t.unchanged} · ${L('已停止','Stopped')} ${t.stopped} · ${L('中断','Interrupted')} ${t.interrupted}</p>
    <p class="muted">${L('自 0.7.0 累计启动 ','Launches since 0.7.0 ')}${u.all.runs} · ${elapsed(u.all.ms)} · ${L('无改动计入失败，停止、中断和测试失败除外。','Failures include no-change tasks and exclude stops, interruptions and failing tests.')}</p>
    </div>
    <div class="sheet usageBlock"><div class="sectionlabel"><h2>${L('每日上限','Daily budget')}</h2><strong class="${u.remaining===0?'dangertext':'usageLeft'}">${available(u)}</strong></div>
    <div class="row"><input id="dailyLimit" type="number" min="0" max="10000" step="1" value="${u.limit??''}" placeholder="${L('留空不限','Blank for unlimited')}" aria-label="${L('每日启动上限','Daily launch limit')}">
    <button class="primary" data-do="saveBudget" data-id="${p.id}" data-key="${u.key}">${L('保存上限','Save limit')}</button></div>
    <p class="muted">${L('按电脑本地日期，每日 0–10000 次。设为 0 暂停新调用，留空不限。已启动的工作继续。','Local calendar day. Set 0–10000 launches. Zero blocks new calls. Leave blank for unlimited. Active calls continue.')}</p></div>`
}
export function usageView(data,id,inventory){
  const projects=data.projects,p=projects.find(p=>p.id===id)||projects.find(p=>!p.lab)||projects[0]
  return `<div class="heading usageHeading"><div><h1>${L('用量与空间','Usage & storage')}</h1></div>
    <div class="row">${p?projectSelect(projects,p.id):''}<button data-do="refreshUsage">${icon('refresh')}${L('刷新','Refresh')}</button></div></div>
    <div class="usageGrid"><div>${p&&!p.lab?budget(data.meters[p.id],p):`<div class="sheet usageBlock"><h2>${p?L('本地示例','Local sample'):L('尚无项目','No project yet')}</h2><p class="muted">${p?L('固定脚本不调用 AI。','Fixed scripts use no AI.'):L('添加 Git 项目后可设置预算。','Add a Git project to set a budget.')}</p>${p?'':`<button data-do="addProject">${L('添加项目','Add project')}</button>`}</div>`}</div>
    <div>${p?`<div class="sheet usageBlock"><div class="sectionlabel"><h2>${L('历史空间','Local storage')}</h2><button class="compact" data-do="scanStorage">${icon('folder')}${L('统计空间','Scan storage')}</button></div>
      <p class="muted">${L('仅统计群舟数据目录中的逻辑大小。跳过链接，不删除文件。','Logical sizes within Qunzhou data only. Links are skipped. No files are removed.')}</p><a class="sourceLink" href="#packs/${p.id}">${icon('archive')}${L('归档管理','History archives')}</a><div id="usageInventory">${space(inventory,p,data.batches)}</div></div>`:''}
    <div class="sheet usageBlock"><h2>${L('双工具试点','Two-tool trial')}</h2><p>${L('使用独立结算样例，最多规划、执行、复核各一次。','Use a separate checkout sample for one plan, one task and one review.')}</p>
    <p class="muted">${L('准备只创建本地仓库，运行前需另行授权订阅。','Setup only creates a local repository. Tool use needs separate approval.')}</p>
    <div class="row"><button data-do="pilot">${icon('flask')}${L('准备试点','Prepare trial')}</button><button data-do="links" class="compact">${L('检查工具','Check tools')}</button></div></div></div></div>`
}
const reasons={only:L('唯一可用','Only available tool'),balance:L('负载与失败记录','Load and failures'),
  copy:L('界面或文字','UI or copy'),logic:L('实现或测试','Implementation or tests')}
export function routing(d,data){
  const u=data.meters[d.project]
  if(!u||d.branches)return ''
  const count=d.lead?1+d.max*(1+Number(d.repair))+Number(d.cross):d.items.length||1
  return `<div class="routeAdvice"><div class="row"><button type="button" class="compact" data-do="routeTools">${icon('branch')}${L('智能分配','Suggest tools')}</button>
    <a href="#usage/${d.project}" class="${u.remaining!==null&&count>u.remaining?'dangertext':'sourceLink'}">${available(u)}</a></div>
    ${d.advice?`<p class="muted">${d.advice.map(({engine,reason},i)=>'#'+(i+1)+' '+engines[engine]+' · '+reasons[reason]).join(' / ')}</p>`:''}</div>`
}
