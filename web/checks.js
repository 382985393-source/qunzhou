import { $, $$, UiError } from './common.js'
import { L } from './lang.js'

// Drafts stay in this page only. A newer candidate or evidence version must not
// inherit an edit made against a different snapshot, even at the same SHA.
const drafts=new Map()
const locks=new Set(['restore','historyReport','runInteraction','deliver','summary','integrate','retry','feedback','follow','reviseProof','archive','preview','review','acceptReview'])
const stale=L('其他页面已更新。请核对最新记录，旧草稿不能直接保存。','Records changed elsewhere. Review the latest version before re-entering your edits.')
const unsaved=L('请先保存或放弃验收修改。','Save or discard your acceptance edits first.')
const matches=(draft,b)=>draft.key===b.candidate?.key&&draft.version===b.candidate?.evidenceKey&&
  !b.archived&&!b.candidate?.branch&&!b.candidate?.followId
export const editNotice=()=>`<div class="warning pendingProof" id="pendingProof" hidden>
  <strong role="status"></strong>
  <button class="compact" data-do="findEdit">${L('查看修改','View edits')}</button>
  <button class="compact" data-do="discardEdits">${L('放弃修改','Discard edits')}</button>
  <div class="staleText"></div></div>`
export function guardEdits(b,op){
  const d=drafts.get(b?.id)
  if(d&&(locks.has(op)||op==='evidence'&&!matches(d,b)))throw new UiError(matches(d,b)?unsaved:stale)
}
export function recordEdit(b,target){
  const i=/^e(?:type|note)(\d+)$/.exec(target.id)?.[1]
  const c=b?.candidate
  if(!i||!c)return
  if(!$('#notice').classList.contains('bad'))$('#notice').hidden=true
  const d=drafts.get(b.id)||{key:c.key,version:c.evidenceKey,rows:new Map()}
  if(!matches(d,b))return
  const type=$('#etype'+i).value,note=$('#enote'+i).value
  const saved=c.evidence?.[i]
  if(type===(saved?.type||'clear')&&note===(saved?.note||''))d.rows.delete(i)
  else d.rows.set(i,{type,note})
  if(d.rows.size)drafts.set(b.id,d)
  else drafts.delete(b.id)
  updateEdits(b)
}
export function savedEdit(b,i,submitted,result){
  const d=drafts.get(b.id)
  if(!d||!matches(d,b))return
  const row=d.rows.get(i)
  if(row?.type===submitted.type&&row.note===submitted.note)d.rows.delete(i)
  if(!d.rows.size)drafts.delete(b.id)
  else d.version=result?.evidenceKey
}
export function discardEdits(b){
  if(!confirm(L('放弃本页尚未保存的验收修改？','Discard unsaved acceptance edits on this page?')))return false
  return drafts.delete(b.id)
}
export function updateEdits(b,restore=false){
  const panel=$('#pendingProof')
  if(!b||!panel)return
  const d=drafts.get(b.id),conflict=d&&!matches(d,b)
  panel.hidden=!d
  if(d){
    panel.querySelector('strong').textContent=conflict?stale:d.rows.size+L(' 项验收修改未保存',d.rows.size===1?' unsaved check':' unsaved checks')
    panel.querySelector('[data-do=findEdit]').hidden=!!conflict
    panel.querySelector('.staleText').textContent=conflict?[...d.rows].map(([i,v])=>'#'+(+i+1)+' · '+v.note).join('\n'):''
  }
  for(const button of $$('[data-do]')){
    if(!locks.has(button.dataset.do)&&!(conflict&&button.dataset.do==='evidence'))continue
    if(d){
      if(!button.disabled)button.dataset.editLock='1'
      button.disabled=true
    }else if(button.dataset.editLock){
      button.disabled=false;delete button.dataset.editLock
    }
  }
  for(const field of $$('.proofFields select')){
    const row=d?.rows.get(field.id.slice(5)),wrap=field.closest('.proofRow')
    const dirty=!!row&&!conflict
    const note=field.nextElementSibling
    if(restore&&dirty){field.value=row.type;note.value=row.note}
    if(conflict){field.disabled=true;note.disabled=true}
    wrap.classList.toggle('pendingRow',dirty)
    const tag=wrap.querySelector('span')
    if(!tag.dataset.original)tag.dataset.original=tag.textContent
    tag.textContent=dirty?L('未保存','Unsaved'):tag.dataset.original
  }
}
window.addEventListener('beforeunload',event=>{
  if(drafts.size){event.preventDefault();event.returnValue=true}
})
