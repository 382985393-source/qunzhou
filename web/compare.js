import { esc, icon, stats, engines, reportText, api, UiError } from './common.js'
import { L } from './lang.js'

export function versions(b) {
  return b.tasks.flatMap((task,index)=>[task,...task.history.slice().reverse()].filter(t=>t.rev).map(t=>({
    key:index+'-'+t.attempt,index,attempt:t.attempt,sha:t.rev.sha,rev:t.rev,
    current:t===task,engine:t.engine||task.engine,text:task.text,report:t.report,
    canPick:t===task && task.stage==='ready' && !b.archived && !b.busy && !b.candidate?.branch
  })))
}
function label(v){
  return L('任务 ','Task ')+(v.index+1)+' · v'+v.attempt+' · '+engines[v.engine]
}
export function startPair(b,index) {
  const list=versions(b)
  const overlap=b.overlap.find(o=>o.indices.includes(index))||b.overlap[0]
  const a=list.find(v=>v.index===index)||list.find(v=>v.index===overlap?.indices[0])||list[0]
  const second=list.find(v=>v!==a&&v.index===a.index)||list.find(v=>v!==a&&overlap?.indices.includes(v.index))||list.find(v=>v!==a)
  return a&&second?{left:a.key,right:second.key}:null
}
function side(list,item,other,letter){
  const key=letter==='A'?'left':'right'
  return `<div class="variant"><div class="row"><span class="swatch">${letter}</span>
    <select data-side="${key}" aria-label="${L('版本','Version')} ${letter}">${list.map(v=>`<option value="${v.key}" ${v.key===item.key?'selected':''} ${v.key===other.key?'disabled':''}>${esc(label(v))}</option>`).join('')}</select>
    ${item.canPick?`<button class="compact" data-do="pickSide" data-i="${item.index}">${icon('check',14)}${L('只选','Pick')} ${letter}</button>`:''}</div>
    <h3>${esc(item.text)}</h3><div class="meta"><code>${item.sha.slice(0,8)}</code><span>${esc(reportText(item.report))}</span>${stats(item.rev)}</div></div>`
}
export function comparison(b,pair){
  const list=versions(b)
  const a=list.find(v=>v.key===pair.left),c=list.find(v=>v.key===pair.right)
  if(!a||!c||a.key===c.key)return ''
  return `<section class="pair sheet">
    <div class="pairHeader"><button class="mutebtn" data-do="closePair">${icon('back')}${L('返回审查','Back to review')}</button>
    <h2>${L('版本对比','Compare revisions')}</h2>
    <button class="compact" data-do="swap">${icon('compare')}${L('交换','Swap')}</button></div>
    <div class="variants">${side(list,a,c,'A')}${side(list,c,a,'B')}</div>
    <div id="pairDiff" aria-live="polite"><p class="placeholder">${L('正在读取差异…','Loading differences…')}</p></div></section>`
}
function cell(line,css=''){
  if(!line)return '<div class="cell blank"></div>'
  const text=line.text.length>4000?line.text.slice(0,4000)+'…':line.text
  return `<div class="cell ${css}"><span>${line.num}</span><code>${esc(text)}</code></div>`
}
// Pair adjacent removal/addition blocks while maintaining original line numbers.
export function splitDiff(diff){
  if(!diff)return `<p class="placeholder">${L('两个版本的文件内容一致。','The two versions have identical content.')}</p>`
  let out='',rows=0
  for(const file of diff.split(/^diff --git /m).filter(Boolean)){
    const lines=file.split('\n')
    const path=lines.find(l=>l.startsWith('+++ b/'))?.slice(6)||lines.find(l=>l.startsWith('--- a/'))?.slice(6)||lines[0]
    let left=0,right=0,inside=false,body='',minus=[],plus=[]
    const flush=()=>{
      const n=Math.max(minus.length,plus.length)
      for(let j=0;j<n;j++)body+='<div class="paired">'+cell(minus[j],'old')+cell(plus[j],'new')+'</div>'
      plus=[];minus=[]
    }
    for(const line of lines){
      const h=line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      if(h){
        flush()
        if(inside)body+='<div class="hunk">···</div>'
        left=+h[1];right=+h[2];inside=true;continue
      }
      if(!inside || !line || !' +-'.includes(line[0]))continue
      if(++rows>3500)break
      const text=line.slice(1)
      if(line[0]==='-')minus.push({num:left++,text})
      else if(line[0]==='+')plus.push({num:right++,text})
      else {flush();body+='<div class="paired">'+cell({num:left++,text})+cell({num:right++,text})+'</div>'}
    }
    flush()
    out+=`<details class="file" open><summary>${icon('down',14)}${icon('file',15)}<strong>${esc(path.trim())}</strong></summary>${body||`<p class="placeholder">${L('文件属性有变化。','File metadata changed.')}</p>`}</details>`
    if(rows>3500)return out+`<div class="warning">${L('仅预览前 3500 行。','Preview limited to 3,500 lines.')}</div>`
  }
  return out
}
export async function loadComparison(b,pair,element){
  const list=versions(b)
  const pick=key=>{
    const {index,attempt,sha}=list.find(v=>v.key===key)
    return {index,attempt,sha}
  }
  try {
    const {diff}=await api('compare',{id:b.id,left:pick(pair.left),right:pick(pair.right)})
    if(element.isConnected)element.innerHTML=splitDiff(diff)
  }catch(e){
    if(element.isConnected)element.textContent=e instanceof UiError?e.message:L('无法对比，请重试。','Comparison unavailable. Try again.')
  }
}
