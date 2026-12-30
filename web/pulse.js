import { L } from './lang.js'
import { esc, time, icon, engines } from './common.js'

function reason(b){
  if(b.delivered||b.state==='followup')return ''
  if(b.rejected)return 'rejected'
  if(b.review&&!b.review.accepted&&['issues','cancelled','failed'].includes(b.review.status))return 'review'
  if(b.retest==='fail'||b.state==='failed'||b.tasks.some(t=>t.stage==='failed'))return 'failed'
  if(b.state==='held')return 'held'
  if(['blocked','cancelled'].includes(b.state)||b.tasks.some(t=>['blocked','cancelled'].includes(t.stage)))return 'stopped'
  return b.acceptance&&!b.active?'acceptance':''
}
export const alarm=b=>({
  rejected:L('验收未通过','Acceptance failed'),review:L('复核待处理','Review needed'),
  failed:L('测试或任务失败','Check or task failed'),held:L('派发已暂停','Dispatch paused'),
  stopped:L('任务中断','Blocked or stopped'),acceptance:L('待验收','Acceptance pending')
})[reason(b)]||''

export function newAlerts(before,after){
  const keys=view=>view.batches.filter(reason).map(b=>[
    b.id,reason(b),b.tasks.filter(t=>t.stage==='failed').map(t=>t.attempt).join('.')
  ].join('/'))
  const seen=new Set(keys(before))
  return keys(after).filter(key=>!seen.has(key)).length
}

const count=(tasks,stage)=>tasks.filter(t=>t.stage===stage).length
export function progress(b){
  const ready=count(b.tasks,'ready'),n=b.tasks.length
  return `<div class="taskProgress"><progress value="${ready}" max="${n||1}" aria-label="${L('就绪任务','Tasks ready')}"></progress>
    <small>${L('就绪','Ready')} ${ready}/${n}</small></div>`
}

export function pulse(fresh,deferred,vibrate){
  const attention=fresh.batches.filter(reason)
  const tasks=[].concat(...fresh.batches.map(b=>b.tasks))
  const active=count(tasks,'working')+count(tasks,'testing')
  const stats=[[L('执行中','Running'),active],[L('排队','Queued'),count(tasks,'queued')],
    [L('就绪','Ready'),count(tasks,'ready')+'/'+tasks.length],[L('待处理','Alerts'),attention.length]]
  const jump=b=>`<button class="compact danger" data-do="jump" data-group="${esc(b.id)}">${esc(alarm(b))} · ${esc(b.goal.slice(0,44))}</button>`
  return `<div class="pulseHeading"><strong>${icon('pulse',18)} ${L('最近 20 组','Latest 20 groups')}</strong>
    ${typeof navigator.vibrate==='function'?`<button class="compact" data-do="vibrate" aria-pressed="${vibrate}">${vibrate?L('振动已开','Vibration on'):L('开启振动','Enable vibration')}</button>`:''}</div>
    <div class="pulseCounts">${stats.map(([name,value])=>`<div><b>${value}</b><small>${name}</small></div>`).join('')}</div>
    <div class="meta">${L('今日启动 ','Runs today ')}${fresh.meter.runs}${fresh.meter.remaining===null?'':L(' · 预算剩余 ',' · Budget left ')+fresh.meter.remaining}${fresh.remaining?L(' · 直发剩余 ',' · Direct left ')+fresh.remaining:''}</div>
    ${attention.slice(0,3).map(jump).join('')}
    ${attention.length>3?`<details class="moreAlerts"><summary>${L('其余待处理 ','More alerts ')}${attention.length-3}</summary>${attention.slice(3).map(jump).join('')}</details>`:''}
    ${deferred?`<button data-do="refresh" class="compact" id="showFresh">${L('进度已更新，刷新任务详情','Progress changed. Refresh details')}</button>`:''}
    <small id="phoneLive">${liveText()}</small>`
}
export const liveText=()=>L('实时更新 · ','Live · ')+time(Date.now())
export function retryStatus(view,b,t){
  if(t.stage!=='failed'||t.reviseKey||b.delivered)return ''
  const note=!view.revise?L('返工需电脑授权。','Desktop permission required for retries.'):
    !view.remaining?L('直发额度已用完。','No direct runs left.'):
    view.meter.remaining===0?L('今日预算已用完。','Daily budget reached.'):
    b.active?L('请等待本组结束。','Wait for the group to finish.'):
    t.engine!==view.engine?L('工具与授权不符，请在电脑处理。','Tool mismatch. Retry on desktop.'):
    L('此项需在电脑上核对后返工。','Review and retry this task on desktop.')
  return `<p class="muted">${note}</p>`
}
export function retryPrompt(view,b,index){
  const t=b.tasks[index],budget=view.meter.remaining
  return [view.name+' · '+b.goal,L('任务 ','Task ')+(index+1)+' · '+t.text,
    engines[t.engine]+' · v'+t.attempt+' → v'+(t.attempt+1),
    L('仅返工此项，运行受限 Node 测试。','Retry this task only with restricted Node tests.'),
    L('占用 1 次直发，当前剩余 ','Uses 1 direct run. Currently left ')+view.remaining+
      (budget===null?'':L(' · 今日预算剩余 ',' · Daily budget left ')+budget),
    L('可能消耗订阅额度。确认返工？','May use your subscription. Confirm retry?')].join('\n')
}
