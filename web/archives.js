import { $,api,esc,dates,icon,notify,UiError } from './common.js'
import { L } from './lang.js'
import { guardEdits } from './checks.js'

const size=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB'
const counts=v=>[v.count+L(' 组',' groups'),v.versions+L(' 份快照',' snapshots'),v.patches+L(' 份差异',' patches'),
  v.pictures+L(' 张截图',' screenshots'),v.files+L(' 个文件',' files'),size(v.bytes)].join(' · ')
const actions=L('归档管理','History archives')
const label=(k,text)=>`<label class="tick"><input type="checkbox" name="${k}">${text}</label>`
const empty=text=>`<div class="placeholder">${text}</div>`
let state

export function archiveView(data,id){
  state=undefined
  const projects=data.projects,p=projects.find(p=>p.id===id)||projects[0]
  return `<a class="sourceLink" href="#archive">${icon('back')}${L('已归档','Archived')}</a>
    <div class="heading usageHeading"><div><h1>${actions}</h1></div>
      <div class="row">${p?`<select id="packProject" aria-label="${L('项目','Project')}">${projects.map(item=>
      `<option value="${item.id}" ${item===p?'selected':''}>${esc(item.name)} · ${item.head.slice(0,8)}</option>`).join('')}</select>`:''}
      <button data-do="refreshLog">${icon('refresh')}${L('刷新','Refresh')}</button></div></div>
    ${p?`<div id="packPanel" data-project="${p.id}">${empty(L('正在读取任务组…','Loading groups…'))}</div>`:
      empty(L('暂无项目','No projects'))}`
}
function listing(items,batches){
  return items.map(item=>{
    const b=batches.find(b=>b.id===item.id)
    if(!b)return ''
    return `<label class="packItem"><input type="checkbox" value="${item.id}" name="group" ${item.available?'':'disabled'}>
      <span><strong>${esc(b.goal)}</strong><small>${dates(item.updated)} · ${b.head.slice(0,8)} · ${item.versions}${L(' 份快照',' snapshots')}
      ${!item.available?L(' · 正在处理',' · Busy'):item.archived?L(' · 已归档',' · Archived'):''}</small></span>
      </label>`
  }).join('')||empty(L('没有符合条件的任务组','No matching groups'))
}
function record(p,batches){
  return `<article class="packRecord" data-pack="${p.key}"><div class="sectionlabel"><div>
    <h3>${dates(p.at)} · ${size(p.bytes)}</h3><p class="meta">${counts(p)}</p></div>
    <div class="row"><button class="compact" data-do="packVerify">${L('校验文件','Verify file')}</button>
    ${p.restorable?`<button class="compact" data-do="packRestore">${L('找回到任务台','Show in Tasks')} · ${p.restorable}</button>`:''}
    </div></div>
    <p class="packResult" role="status"></p><details><summary>${esc(p.name)}</summary>
    <p class="meta">SHA-256 · ${p.sha}</p>
    ${p.groups.map(id=>{const b=batches.find(b=>b.id===id)
      return b?`<a class="sourceLink" href="#detail/${id}">${esc(b.goal)} ${icon('right',14)}</a>`:''}).join('')}
    </details></article>`
}
export async function loadPacks(el,data){
  const project=el.dataset.project
  try{
    const {groups,packs,folder}=await api('packs',{project})
    if(!el.isConnected)return
    const items=groups.filter(g=>data.batches.some(b=>b.id===g.id))
    const current=state={el,project,items,packs,data}
    el.innerHTML=`<div class="usageGrid"><section class="sheet usageBlock">
      <div class="sectionlabel"><h2>${L('任务组','Groups')}</h2><select id="packAge" aria-label="${L('筛选','Filter')}">
        <option value="all">${L('全部任务组','All groups')}</option><option value="archived">${L('仅已归档','Archived only')}</option>
        ${[7,30,90,180].map(n=>`<option value="${n}">${L(n+' 天未更新','Inactive for '+n+' days')}</option>`).join('')}
      </select></div>
      <div class="sectionlabel"><label class="tick"><input id="packAll" type="checkbox">${L('全选可用项','Select available')}</label>
        <small id="packCount"></small></div><div id="packItems">${listing(items,data.batches)}</div>
      </section>
      <section class="sheet usageBlock"><h2>${L('归档内容','Archive contents')}</h2>
      <p class="muted">${L('包含目标、任务、测试与历史快照。单包最多 50 组、32 MB。','Includes goals, tasks, tests and snapshots. Up to 50 groups and 32 MB per ZIP.')}</p>
      ${label('patches',L('包含代码差异','Include code patches'))}
      ${label('pictures',L('包含网页截图','Include page screenshots'))}
      ${label('notes',L('包含审查意见和验收说明','Include review notes and check details'))}
      <div class="packOption">${label('hide',L('保存并校验后移至已归档','Move to Archived after verification'))}
        <p class="muted">${L('仅改变列表位置，不删除原文件。','Only changes list visibility. Original files stay in place.')}</p></div>
      <button id="packPreview" data-do="packPreview">${L('预览归档','Preview archive')}</button>
      <div id="packSummary" aria-live="polite"></div></section></div>
      <section class="sheet usageBlock"><h2>${L('本机归档包','Saved archives')} · ${packs.length}</h2>
        <div class="packPath"><code>${esc(folder)}</code></div>
        ${packs.map(p=>record(p,data.batches)).join('')||empty(L('尚未保存归档包','No saved archives'))}</section>`
    el.addEventListener('change',e=>{
      if(state!==current)return
      if(e.target.id==='packAge'){
        const age=e.target.value
        const visible=items.filter(g=>age==='all'||(age==='archived'?g.archived:g.updated<=Date.now()-Number(age)*86400000))
        $('#packItems').innerHTML=listing(visible,data.batches)
      }
      if(e.target.id==='packAll')for(const box of boxes())box.checked=e.target.checked
      resetPreview()
    })
    resetPreview()
  }catch(e){
    if(el.isConnected)el.innerHTML=empty(esc(e instanceof UiError?e.message:L('读取失败，请刷新。','Could not load. Refresh.')))
  }
}
const boxes=()=>Array.from(state.el.querySelectorAll('[name=group]:enabled'))
function resetPreview(){
  state.preview=undefined
  state.serial=(state.serial||0)+1
  const inputs=boxes(),n=inputs.filter(box=>box.checked).length
  $('#packAll').checked=!!n&&n===inputs.length
  $('#packAll').disabled=!inputs.length
  $('#packAll').indeterminate=n>0&&n<inputs.length
  $('#packCount').textContent=L('已选 ','Selected ')+n+' / 50'
  $('#packPreview').disabled=n===0||n>50
  $('#packSummary').innerHTML=''
}
const request=()=>{
  const ids=new Set(boxes().filter(c=>c.checked).map(c=>c.value))
  const selection=state.items.filter(r=>ids.has(r.id)).map(({id,stamp})=>({id,stamp}))
  const options=Object.fromEntries(['patches','pictures','notes','hide'].map(k=>[k,state.el.querySelector('[name='+k+']').checked]))
  return {project:state.project,selection,...options}
}
export async function packAction(op,button,mutate){
  const current=state
  if(!current||!current.el.contains(button))return
  const {project,serial,el}=current
  if(op==='packPreview'){
    const payload=request()
    $('#packSummary').innerHTML=''
    current.preview=undefined
    const p=await api(op,payload)
    if(current!==state||current.serial!==serial||!el.isConnected)return
    current.preview={key:p.key,sha:p.sha,project}
    $('#packSummary').innerHTML=`<div class="packOption"><strong>${counts(p)}</strong>
      <p>${p.moved+L(' 组将移至已归档',' groups will move to Archived')}</p>
      <p class="muted">${L('ZIP 未加密，含项目内容，请妥善保管。','Unencrypted ZIP with project data. Keep it private.')}</p>
      <button class="primary" data-do="packSave">${L('保存到本机','Save locally')}</button></div>`
    return
  }
  if(op==='packSave'){
    if(!current.preview)return
    for(const row of request().selection)guardEdits(current.data.batches.find(b=>b.id===row.id),'archive')
    if(!confirm(L('保存预览中的归档包并校验？不删除文件。','Save and verify this ZIP? No files will be removed.')))return
    await mutate(op,{...current.preview,confirm:true})
    notify(L('归档包已保存并校验。','Archive saved and verified.'))
    return true
  }
  const article=button.closest('[data-pack]'),p=current.packs.find(item=>item.key===article?.dataset.pack)
  if(!p)return
  const args={project,key:p.key,sha:p.sha}
  if(op==='packVerify'){
    const result=article.querySelector('.packResult')
    result.textContent=''
    await api(op,args)
    result.textContent=L('文件完整，SHA-256 一致。','File verified. SHA-256 matches.')
    return
  }
  if(op==='packRestore'&&confirm(L('将 '+p.restorable+' 组放回任务台？不会修改历史或启动工具。',
      'Return '+p.restorable+' groups to Tasks? History stays intact. No tools run.'))){
    await mutate(op,{...args,count:p.restorable,confirm:true})
    notify(L('已放回任务台。','Back in Tasks.'))
    return true
  }
}
