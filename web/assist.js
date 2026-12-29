import { L } from './lang.js'
import { engines, esc, icon, time } from './common.js'

const titles={codex:'Codex',claude:'Claude Code',git:'Git',node:'Node.js',python:'Python',npm:'npm'}
const states={
  ok:L('可启动','Starts'),
  signedIn:L('已登录','Signed in'),
  signIn:L('请先在终端登录','Sign in from a terminal'),
  unknown:L('登录状态未知','Login unknown'),
  failed:L('启动失败，请检查安装','Check installation'),
  missing:L('未检测到','Not found'),
  incompatible:L('请更新工具版本','Update CLI')
}
export function toolsPanel(checking,result){
  return `<section class="toolPanel"><div class="sectionlabel">
    <h2>${icon('pulse')} ${L('本机工具检查','Local tool check')}</h2>
    <button data-do="checkTools" class="compact" ${checking?'disabled':''}>${icon('refresh',15)}${checking?L('检查中…','Checking…'):L('运行检查','Run check')}</button></div>
    ${result?`<div class="toolGrid">${result.results.map(r=>`<div><strong>${titles[r.name]}</strong>
    <span class="${['ok','signedIn'].includes(r.status)?'good':'needs'}">${states[r.status]}</span></div>`).join('')}</div>`:''}
    <p class="muted">${result?time(result.at)+' · ':''}${L('检查启动参数和登录状态，不调用模型，不检查订阅余额。','Checks launch options and sign-in. No model calls or quota check.')}</p></section>`
}
export function sourceLink(b){
  return b.source&&!b.broken?`<a class="sourceLink" href="#detail/${b.source.id}">${icon('back',15)}${L('原合并结果','Original candidate')} <code>${b.source.sha.slice(0,8)}</code></a>`:''
}
export function followPanel(b,tools){
  const c=b.candidate,r=c?.review
  if(c?.followId&&b.broken)return ''
  if(c?.followId)return `<div class="followPanel"><a class="sourceLink" href="#detail/${c.followId}">${icon('branch')} ${L('查看修复任务','Open revision')} ${icon('right',15)}</a></div>`
  if(b.archived||b.busy||c?.branch||!c?.rev||b.test!=='node')return ''
  const review=r?.status==='issues'&&!r.accepted
  if(!review&&!(c.stage==='failed'&&c.report?.status==='fail'&&!b.scenario))return ''
  const choices=b.scenario?['lab']:['codex','claude'].filter(k=>tools[k]&&k!==r?.engine)
  const action=review?L('按复核意见修复','Fix review findings'):L('修复合并结果','Fix failed retest')
  return `<div class="followPanel">
    <div class="row"><strong>${icon('branch')} ${action}</strong><small>${b.scenario?L('本机脚本','Local script'):review?L('1 次修复 · 1 次复核','1 fix · 1 review'):L('1 次修复','1 fix')}</small></div>
    ${choices.length?`<div class="row">${!b.scenario?`<input id="fixNote" maxlength="1600" aria-label="${L('补充要求','Additional instructions')}" placeholder="${L('补充要求（可选）','Additional instructions (optional)')}">`:''}
      ${choices.map(k=>`<button class="compact primary" data-do="follow" data-key="${k}">${icon('refresh',15)}${b.scenario?L('修复并复核','Fix and recheck'):engines[k]+L(' 修复',' · Fix')}</button>`).join('')}</div>`:
     `<p class="muted">${L('请安装或启用另一款编程工具后再试。','Enable the other coding tool and try again.')}</p>`}
  </div>`
}
export function confirmFix(b,key){
  if(b.scenario)return L('保留原版本，在新任务中补上测试并复核？不会调用模型。','Keep this version and add the missing test in a new group? No model calls.')
  const c=b.candidate
  return [L('保留原版本，从合并结果新建修复任务。','Keep the original and revise the candidate in a new group.'),
    engines[key]+L(' 修复一次，运行受限 Node 测试。',' will revise once and run restricted Node tests.'),
    c.review?engines[c.review.engine]+L(' 将再次只读复核。',' will repeat the read-only review.'):'',
    L('代码会交给所选工具，可能消耗订阅额度。继续？','Code goes to the selected tools and may use your subscription. Continue?')].filter(Boolean).join('\n')
}
