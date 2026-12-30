import { alarm, pulse, progress, newAlerts, retryPrompt, retryStatus, liveText } from './pulse.js'
import { en, L, lang, setLanguage } from './lang.js'
import { $, UiError, esc, dates, time, engines, badge, stats, reportText, api, notify, diffHTML, icon } from './common.js'
let sending=false,stamp=0,latest,reader,watchTimer,expiry,vibrate=false,reconnecting=false
let key=sessionStorage.getItem('qz-phone'), state, submission
const send=(op,x)=>api(op,x,key)
// Keep one cryptographically random submission ID across a lost response.
// Older Android WebViews provide getRandomValues but lack randomUUID.
function submissionId(){
  const bytes=crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
}
const app=$('#app')
function credit(){
  $('#credits').textContent=L('群舟 1.0.0 · © 2026 Qunzhou Contributors · 社区许可 1.0',
    'Qunzhou 1.0.0 · © 2026 Qunzhou Contributors · Community License 1.0')
}
credit()
const indexLabel=i=>L('任务 ','Task ')+(i+1)
const controls=()=>({hold:L('暂停后续','Pause group'),resume:L('继续本组','Resume group'),stop:L('停止本组','Stop group')})
function phoneGroup(b,bi){
  const r=b.review
  const info={queued:L('等待复核','Review queued'),running:L('正在复核','Reviewing'),clear:L('复核未提出问题','No issues reported'),
    issues:L('复核待确认 · ','Review items · ')+ (r&&r.count),failed:L('复核未完成','Review incomplete'),cancelled:L('复核已停止','Review stopped')}
  return `${b.fromPhone?`<p class="muted">${L('来自手机草稿','From mobile draft')}</p>`:''}
    ${b.merged?`<p class="meta">${L('合并复测','Merged retest')} · ${b.retest==='pass'?L('通过','Passed'):b.retest==='fail'?L('未通过','Failed'):L('未验证','Unverified')}</p>
    <button data-do="merged" data-b="${bi}">${L('查看合并差异','View merged changes')}</button><div class="diff"></div>`:''}
    ${r?`<p class="muted">${r.accepted?L('已人工核对','Checked manually'):info[r.status]}</p>`:''}
    ${b.controlKey?`<div class="row">${[b.held?'resume':'hold','stop'].map(k=>`<button data-do="control" data-b="${bi}" data-intent="${k}" class="${k==='stop'?'danger':''}">${controls()[k]}</button>`).join('')}</div>`:''}`
}
function cancelWatch(){
  clearTimeout(watchTimer)
  if(reader)reader.abort()
  reader=undefined
}
function schedule(delay=150){
  cancelWatch()
  if(key&&state&&!document.hidden)watchTimer=setTimeout(watch,delay)
}
function showPulse(){
  const panel=$('.mobilePulse')
  if(!panel||!latest)return
  const expanded=panel.querySelector('.moreAlerts[open]')
  panel.innerHTML=pulse(latest,latest.cursor!==state.cursor,vibrate)
  if(expanded&&panel.querySelector('.moreAlerts'))panel.querySelector('.moreAlerts').open=true
}
function expired(e){
  return e instanceof UiError&&e.message===L('手机授权已失效。','Mobile access expired.')
}
async function watch(){
  if(!state||!key||document.hidden)return
  if(sending)return schedule(500)
  const ctrl=new AbortController()
  reader=ctrl
  const timeout=setTimeout(()=>ctrl.abort(),19000)
  let delay=150
  try{
    const fresh=await api('view',reconnecting?{}:{since:latest.cursor},key,ctrl.signal)
    if(reader!==ctrl||sending||!key)return
    reconnecting=false
    if(fresh.unchanged||fresh.cursor===latest.cursor){
      if($('#phoneLive'))$('#phoneLive').textContent=liveText()
    }else{
      receive(fresh,true)
    }
  }catch(e){
    if(reader!==ctrl)return
    if(expired(e))return forget()
    if($('#phoneLive'))$('#phoneLive').textContent=L('连接中断，正在重试…','Disconnected. Retrying…')
    reconnecting=true
    delay=3000
  }finally{
    clearTimeout(timeout)
    if(reader===ctrl)schedule(delay)
  }
}
async function refresh(){
  cancelWatch()
  const serial=++stamp
  const fresh=await send('view',{})
  if(serial!==stamp||!key)return
  receive(fresh,false)
  schedule()
}
function receive(fresh,auto){
  clearTimeout(expiry)
  reconnecting=false
  // Use the server's remaining lifetime even if the phone clock is wrong.
  expiry=setTimeout(forget,Math.max(0,fresh.validFor))
  const added=latest?newAlerts(latest,fresh):0
  latest=fresh
  if(added&&auto){
    notify(L('新增待处理 ','New alerts ')+added,true)
    if(vibrate&&navigator.vibrate)try{navigator.vibrate([90,70,90])}catch{}
  }
  // While typing or inspecting a patch, update only the status panel. Keep
  // the visible task IDs and controls tied to the exact version on screen.
  if(auto&&state&&((document.activeElement&&document.activeElement.matches('textarea'))||app.querySelector('.diff:not(:empty)'))){
    showPulse()
    return
  }
  render(fresh)
}
function render(fresh){
  const notes=new Map(Array.from(app.querySelectorAll('[data-unsaved]')).map(field=>[field.dataset.unsaved,{value:field.value,open:field.closest('details').open}]))
  const goal=$('#goal')?$('#goal').value:''
  state=fresh
  const direct=state.remaining>0&&state.meter.remaining!==0
  app.innerHTML=`<div class="heading"><div><h1>${esc(state.name)}</h1><p class="meta">${en?'Expires '+time(state.until):time(state.until)+' 到期'}</p></div><button data-do="refresh">${icon('refresh')}${L("刷新","Refresh")}</button></div>
    <section class="sheet mobilePulse" aria-live="polite">${pulse(state,false,vibrate)}</section>
    <section class="formbox"><label>${L("新任务","New task")}<textarea id="goal" rows="3" maxlength="3000" placeholder="${L("输入任务目标","Enter your goal")}"></textarea></label>
      <div class="row"><button data-do="leadDraft">${icon('branch')}${L('发给总指挥','Send to AI lead')}</button><button data-do="draft">${L("发送草稿","Send draft")}</button>${direct?`<button data-do="start" class="primary">${L("派给","Run with ")} ${engines[state.engine]} ${L("· 剩","· ")} ${state.remaining} ${L("次"," left")}</button>`:''}</div></section>
    ${state.drafts&&state.drafts.length?`<section class="formbox"><h2>${L('等待电脑确认','Pending desktop confirmation')}</h2>${state.drafts.map(d=>`<p>${d.lead?L('总指挥 · ','AI lead · '):''}${esc(d.text.replace(/^\[(手机|Mobile)\] /,''))}</p>`).join('')}</section>`:''}
    ${state.batches.map((b,bi)=>`<section class="formbox" id="phoneGroup${bi}"><h2>${esc(b.goal)}</h2><p class="meta">${b.state?badge(b.state):''}${dates(b.created)}</p>
    ${alarm(b)?`<strong class="dangertext">${alarm(b)}</strong>`:''}
    ${progress(b)}${phoneGroup(b,bi)}
    ${b.tasks.map((t,i)=>`<div class="phonetask"><div class="row">${badge(t.stage)}${engines[t.engine]} ${stats(t.rev)}</div>
      <h3>${indexLabel(i)} · ${esc(t.text)}</h3>
      ${t.needs&&t.needs.length?'<p>'+L('等待 ','Waiting for ')+t.needs.map(n=>'#'+(n+1)).join(', ')+'</p>':''}<p class="muted">${!t.report&&t.stage==='failed'?L('执行失败，请在电脑上查看。','Execution failed. Check details on desktop.'):reportText(t.report)}</p>
      ${retryStatus(state,b,t)}${t.reviseKey?`<button data-do="revise" data-b="${bi}" data-i="${i}">${L('返工此项','Retry task')} · ${engines[t.engine]}</button>`:''}
      ${t.rev?`<button data-do="diff" data-b="${bi}" data-i="${i}">${icon('code')}${L("查看差异","View diff")}</button><div class="diff"></div>`:''}
      <details><summary>${L("审查意见 ·","Notes ·")} ${t.notes.length}</summary>${t.notes.map(s=>`<p>${esc(s)}</p>`).join('')}
        <textarea data-unsaved="${b.id}-${i}" rows="2" maxlength="2400" aria-label="${L("意见","Notes")}"></textarea><button data-do="note" data-b="${bi}" data-i="${i}">${L("保存意见","Save note")}</button></details>
    </div>`).join('')}</section>`).join('')}`
  $('#goal').value=goal
  for(const field of app.querySelectorAll('[data-unsaved]')){
    const saved=notes.get(field.dataset.unsaved)
    if(saved){field.value=saved.value;field.closest('details').open=saved.open}
  }
}
function forget(){
  cancelWatch()
  clearTimeout(expiry)
  stamp++
  key=null;state=latest=submission=undefined;vibrate=false
  sessionStorage.removeItem('qz-phone')
  $('#notice').hidden=true
  app.innerHTML=L('<p class="placeholder">配对已失效，请在电脑上生成新链接。</p>','<p class="placeholder">Pairing expired. Create another link on the computer.</p>')
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('button')
  if(!el||sending||!state)return
  const {do:op,b,i}=el.dataset,batch=state.batches[+b],index=+i
  cancelWatch()
  stamp++
  el.disabled=true;sending=true
  try{
    if(op==='vibrate'){
      vibrate=!vibrate
      if(vibrate)try{vibrate=navigator.vibrate(60)!==false}catch{vibrate=false}
      if(!vibrate&&el.getAttribute('aria-pressed')==='false')notify(L('此浏览器不支持振动。','Vibration unavailable.'),true)
      showPulse()
      return
    }
    if(op==='jump'){
      const id=el.dataset.group
      if(latest.cursor!==state.cursor)render(latest)
      const group=$('#phoneGroup'+state.batches.findIndex(item=>item.id===id))
      if(group)group.scrollIntoView({block:'start'})
      return
    }
    if(op==='revise'){
      const task=batch.tasks[index]
      const current=await send('view',{})
      if(!key)return
      const group=current.batches.find(item=>item.id===batch.id)
      const item=group&&group.tasks[index]
      if(!item||!item.reviseKey||item.reviseKey!==task.reviseKey||item.attempt!==task.attempt||
          item.text!==task.text||item.engine!==task.engine||current.remaining!==state.remaining||
          current.meter.remaining!==state.meter.remaining){
        receive(current,false)
        notify(L('任务或额度已变化，请重新核对。','Task or budget changed. Review again.'),true)
        return
      }
      if(!confirm(retryPrompt(current,group,index)))return
      await send('revise',{id:batch.id,index,attempt:task.attempt,reviseKey:task.reviseKey,confirm:true})
      notify(L('返工已受理。','Revision queued.'))
    }
    if(op==='control'){
      const intent=el.dataset.intent
      if(!confirm(controls()[intent]+' · '+batch.goal+'\n'+(intent==='stop'?L('会取消正在执行和排队的任务。','Cancels active and queued tasks.'):
        intent==='resume'?L('将继续已授权的任务，可能消耗订阅额度。','Authorized tasks may use your subscription.'):
        L('已开始的工作继续运行。','Work already started will continue.'))))return
      await send('control',{id:batch.id,intent,controlKey:batch.controlKey,confirm:true})
      notify(L('已更新，请刷新查看进展。','Updated. Refresh to check progress.'))
    }
    if(op==='start'||op==='draft'||op==='leadDraft'){
      if(op==='start'&&!confirm(L("使用本机订阅执行此任务并运行受限测试？","Use your subscription for this task and run restricted tests?")))return
      const text=$('#goal').value
      if(!submission||submission.op!==op||submission.text!==text)submission={op,text,nonce:submissionId()}
      await send('submit',{text,direct:op==='start',lead:op==='leadDraft',nonce:submission.nonce})
      if($('#goal').value===text)$('#goal').value=''
      submission=undefined
      notify(op==='start'?L("已派发","Task sent"):L("草稿已发送","Draft sent"))
    }
    if(op==='diff'||op==='merged'){
      const panel=el.nextElementSibling
      if(panel.innerHTML){
        panel.innerHTML=''
        el.textContent=op==='merged'?L('查看合并差异','View merged changes'):L('查看差异','View diff')
        return
      }
      const result=await send('diff',{id:batch.id,index:op==='merged'?'candidate':index,sha:op==='merged'?batch.merged:batch.tasks[index].rev.sha})
      panel.innerHTML=diffHTML(result.diff);el.textContent=L("收起差异","Hide diff");return
    }
    if(op==='note'){
      const field=el.previousElementSibling,text=field.value
      await send('note',{id:batch.id,index,text})
      if(field.value===text)field.value=''
      notify(L("已保存","Saved"))
    }
    await refresh()
  }catch(e){
    if(expired(e))return forget()
    notify(e instanceof UiError?e.message:L("操作未完成，请检查连接。","Could not finish. Check the connection."),true)
  }finally{el.disabled=false;sending=false;schedule()}
})
async function boot(){
  const code=location.hash.slice(1)
  history.replaceState(null,'','/?lang='+lang)
  const toggle=document.createElement('button')
  toggle.type='button'
  toggle.textContent=en?'中文':'EN'
  toggle.className='switchLang'
  toggle.addEventListener('click',async event=>{
    event.stopPropagation()
    if(sending||toggle.disabled)return
    // Some Android browsers discard the current tab's storage on navigation.
    // Keep the session in this page and load only the localized task view.
    cancelWatch()
    const previous=en
    sending=true
    toggle.disabled=true
    try{
      setLanguage(!previous)
      if(key)await refresh()
      else forget()
      history.replaceState(null,'','/?lang='+lang)
      credit()
      $('#phoneBrand').textContent=L('群舟','Qunzhou')
      $('.phonehead small').textContent=L('手机指挥中心','Mobile command center')
      document.title=L('群舟 · 手机指挥中心','Qunzhou · Mobile command center')
      toggle.textContent=en?'中文':'EN'
      $('#notice').hidden=true
    }catch(e){
      const revoked=expired(e)
      setLanguage(previous)
      if(revoked)forget()
      else notify(L('未切换语言，请检查连接。','Language unchanged. Check the connection.'),true)
    }finally{toggle.disabled=false;sending=false;schedule()}
  })
  $('.phonehead').append(toggle)
  toggle.disabled=true
  if(code){
    key=null;sessionStorage.removeItem('qz-phone')
    key=(await api('exchange',{code})).session
    sessionStorage.setItem('qz-phone',key)
  }
  if(!key){toggle.disabled=false;return forget()}
  await loadSession()
  toggle.disabled=false
}
async function loadSession(){
  try{await refresh()}
  catch(e){
    if(expired(e))return forget()
    app.innerHTML=`<div class="sheet formbox"><p>${L('连接中断，请检查手机与电脑的连接。','Disconnected. Check the connection to the computer.')}</p>
      <button class="primary" id="retrySession">${L('重新连接','Reconnect')}</button></div>`
    $('#retrySession').addEventListener('click',e=>{e.currentTarget.disabled=true;void loadSession()},{once:true})
  }
}
boot().catch(e=>{
  const toggle=$('.switchLang')
  if(toggle)toggle.disabled=false
  // Exchange may have succeeded before the connection dropped. Never replay it.
  if(e instanceof UiError)return forget()
  app.innerHTML=`<p class="placeholder">${L('未能确认配对。请检查连接，在电脑上重新生成链接。','Could not confirm pairing. Check the connection and create a new link on the computer.')}</p>`
})

document.addEventListener('visibilitychange',()=>{
  if(document.hidden)cancelWatch()
  else if(key&&state&&!sending)refreshOnReturn()
})
async function refreshOnReturn(){
  cancelWatch()
  const serial=++stamp
  try{
    const fresh=await send('view',{})
    if(serial===stamp&&key&&!sending)receive(fresh,true)
  }catch(e){
    if(serial!==stamp||sending)return
    if(expired(e))return forget()
    if($('#phoneLive'))$('#phoneLive').textContent=L('连接中断，正在重试…','Disconnected. Retrying…')
  }finally{if(serial===stamp)schedule()}
}
