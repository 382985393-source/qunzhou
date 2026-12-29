import { en, L, lang, switchURL } from './lang.js'
import { $, UiError, esc, dates, time, engines, badge, stats, reportText, api, notify, diffHTML, icon } from './common.js'
let sending=false
let key=sessionStorage.getItem('qz-phone'), state, submission
const send=(op,x)=>api(op,x,key)
const app=$('#app')
const indexLabel=i=>L('任务 ','Task ')+(i+1)
const controls={hold:L('暂停后续','Pause group'),resume:L('继续本组','Resume group'),stop:L('停止本组','Stop group')}
function phoneGroup(b,bi){
  const r=b.review
  const info={queued:L('等待复核','Review queued'),running:L('正在复核','Reviewing'),clear:L('复核未提出问题','No issues reported'),
    issues:L('复核待确认 · ','Review items · ')+r?.count,failed:L('复核未完成','Review incomplete'),cancelled:L('复核已停止','Review stopped')}
  return `${b.fromPhone?`<p class="muted">${L('来自手机草稿','From mobile draft')}</p>`:''}
    ${b.merged?`<p class="meta">${L('合并复测','Merged retest')} · ${b.retest==='pass'?L('通过','Passed'):b.retest==='fail'?L('未通过','Failed'):L('未验证','Unverified')}</p>
    <button data-do="merged" data-b="${bi}">${L('查看合并差异','View merged changes')}</button><div class="diff"></div>`:''}
    ${r?`<p class="muted">${r.accepted?L('已人工核对','Checked manually'):info[r.status]}</p>`:''}
    ${b.controlKey?`<div class="row">${[b.held?'resume':'hold','stop'].map(k=>`<button data-do="control" data-b="${bi}" data-intent="${k}" class="${k==='stop'?'danger':''}">${controls[k]}</button>`).join('')}</div>`:''}`
}
async function refresh(){
  const fresh=await send('view',{})
  const notes=new Map(Array.from(app.querySelectorAll('[data-unsaved]')).map(field=>[field.dataset.unsaved,{value:field.value,open:field.closest('details').open}]))
  const goal=$('#goal')?.value||''
  state=fresh
  const direct=state.remaining>0
  app.innerHTML=`<div class="heading"><div><h1>${esc(state.name)}</h1><p class="meta">${en?'Expires '+time(state.until):time(state.until)+' 到期'}</p></div><button data-do="refresh">${icon('refresh')}${L("刷新","Refresh")}</button></div>
    <section class="formbox"><label>${L("新任务","New task")}<textarea id="goal" rows="3" maxlength="3000" placeholder="${L("输入任务目标","Enter your goal")}"></textarea></label>
      <div class="row"><button data-do="leadDraft">${icon('branch')}${L('发给总指挥','Send to AI lead')}</button><button data-do="draft">${L("发送草稿","Send draft")}</button>${direct?`<button data-do="start" class="primary">${L("派给","Run with ")} ${engines[state.engine]} ${L("· 剩","· ")} ${state.remaining} ${L("次"," left")}</button>`:''}</div></section>
    ${state.drafts?.length?`<section class="formbox"><h2>${L('等待电脑确认','Pending desktop confirmation')}</h2>${state.drafts.map(d=>`<p>${d.lead?L('总指挥 · ','AI lead · '):''}${esc(d.text.replace(/^\[(手机|Mobile)\] /,''))}</p>`).join('')}</section>`:''}
    ${state.batches.map((b,bi)=>`<section class="formbox"><h2>${esc(b.goal)}</h2><p class="meta">${b.state?badge(b.state):''}${dates(b.created)}</p>
    ${phoneGroup(b,bi)}
    ${b.tasks.map((t,i)=>`<div class="phonetask"><div class="row">${badge(t.stage)}${engines[t.engine]} ${stats(t.rev)}</div>
      <h3>${indexLabel(i)} · ${esc(t.text)}</h3>
      ${t.needs?.length?'<p>'+L('等待 ','Waiting for ')+t.needs.map(n=>'#'+(n+1)).join(', ')+'</p>':''}<p class="muted">${reportText(t.report)}</p>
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
  key=null;sessionStorage.removeItem('qz-phone');state=undefined
  app.innerHTML=L('<p class="placeholder">配对已失效，请在电脑上生成新链接。</p>','<p class="placeholder">Pairing expired. Create another link on the computer.</p>')
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('button')
  if(!el||sending||!state)return
  const {do:op,b,i}=el.dataset,batch=state.batches[+b],index=+i
  el.disabled=true;sending=true
  try{
    if(op==='control'){
      const intent=el.dataset.intent
      if(!confirm(controls[intent]+' · '+batch.goal+'\n'+(intent==='stop'?L('会取消正在执行和排队的任务。','Cancels active and queued tasks.'):
        intent==='resume'?L('将继续已授权的任务，可能消耗订阅额度。','Authorized tasks may use your subscription.'):
        L('已开始的工作继续运行。','Work already started will continue.'))))return
      await send('control',{id:batch.id,intent,controlKey:batch.controlKey,confirm:true})
      notify(L('已更新，请刷新查看进展。','Updated. Refresh to check progress.'))
    }
    if(op==='start'||op==='draft'||op==='leadDraft'){
      if(op==='start'&&!confirm(L("使用本机订阅执行此任务并运行受限测试？","Use your subscription for this task and run restricted tests?")))return
      const text=$('#goal').value
      if(submission?.op!==op||submission.text!==text)submission={op,text,nonce:crypto.randomUUID()}
      await send('submit',{text,direct:op==='start',lead:op==='leadDraft',nonce:submission.nonce})
      if($('#goal').value===text)$('#goal').value=''
      submission=undefined
      notify(op==='start'?L("已派发","Task sent"):L("草稿已发送","Draft sent"))
    }
    if(op==='diff'||op==='merged'){
      const panel=el.nextElementSibling
      if(panel.innerHTML){panel.innerHTML='';el.textContent=L("查看差异","View diff");return}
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
    if(e instanceof UiError&&e.message===L('手机授权已失效。','Mobile access expired.'))forget()
    notify(e instanceof UiError?e.message:L("操作未完成，请检查连接。","Could not finish. Check the connection."),true)
  }finally{el.disabled=false;sending=false}
})
async function boot(){
  const code=location.hash.slice(1)
  history.replaceState(null,'','/?lang='+lang)
  const toggle=document.createElement('a')
  toggle.href=switchURL()
  toggle.textContent=en?'中文':'EN'
  toggle.className='switchLang'
  $('.phonehead').append(toggle)
  const credit=document.createElement('footer')
  credit.className='credit muted'
  credit.textContent=L('群舟 · © 2026 Qunzhou Contributors · 社区许可 1.0','© 2026 Qunzhou Contributors · Community License 1.0')
  app.after(credit)
  if(code){
    key=null;sessionStorage.removeItem('qz-phone')
    key=(await api('exchange',{code})).session
    sessionStorage.setItem('qz-phone',key)
  }
  await refresh()
}
boot().catch(()=>{app.innerHTML=L("<p class=\"placeholder\">配对已失效，请在电脑上生成新链接。</p>","<p class=\"placeholder\">Pairing expired. Create another link on the computer.</p>")})
