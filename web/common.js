import { en, L, lang } from './lang.js'
export const $=s=>document.querySelector(s)
export const $$=s=>Array.from(document.querySelectorAll(s))
export const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
export const engines={get candidate(){return L("原合并结果","Original candidate")},get lab(){return L("示例脚本","Example")},
  codex:'Codex',claude:'Claude Code',get git(){return L("本地分支","Local branch")}}
export const dates=t=>new Date(t).toLocaleString(en?'en-GB':'zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
export const time=t=>new Date(t).toLocaleTimeString(en?'en-GB':'zh-CN',{hour12:false})
export const elapsed=ms=>ms<1000?ms+' ms':Math.round(ms/100)/10+' s'
const paths={
  plus:'M12 5v14M5 12h14', minus:'M5 12h14', x:'m6 6 12 12M6 18 18 6',
  list:'M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1',
  board:'M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z',
  inbox:'m3 13 3-9h12l3 9v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l2 3h4l2-3h5',
  review:'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 14l3 3 5-5',
  archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
  folder:'M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z',
  branch:'M6 3v12M18 9a9 9 0 0 1-9 9M6 15a3 3 0 1 1 0 6 3 3 0 0 1 0-6M18 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6',
  merge:'M6 9v6m0-6a3 3 0 1 1 0-6 3 3 0 0 1 0 6Zm0 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm12 0a3 3 0 1 1 0 6 3 3 0 0 1 0-6ZM6 9c0 6 12 0 12 6',
  terminal:'m5 6 6 6-6 6m8 0h7', code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  check:'m5 12 4 4L19 6',pass:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M8 12l3 3 5-6',
  pause:'M8 5v14M16 5v14', play:'M7 4v16l12-8Z',stop:'M5 5h14v14H5z',
  send:'m21 3-8 18-3-7-7-3ZM10 14 21 3',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  clock:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M12 6v6l4 2',
  phone:'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2',
  link:'M9 15l6-6m-5-1 3-3a4 4 0 1 1 6 6l-3 3m-2 2-3 3a4 4 0 1 1-6-6l3-3',
  back:'m11 5-7 7 7 7M4 12h16',right:'m9 6 6 6-6 6', down:'m6 9 6 6 6-6',
  pulse:'M2 12h5l3-8 4 16 3-8h5',dot:'M20 12A8 8 0 1 1 4 12a8 8 0 1 1 16 0',
  message:'M3 19v-14h18v12H7l-4 3ZM8 9h8M8 13h5',
  flask:'M8 3h8M10 3v7l-6 9q0 2 2 2h12q2 0 2-2l-6-9V3M8 14h8',
  compare:'M5 8h15l-4-4M19 16H4l4 4',refresh:'M3 11a9 9 0 1 1 2 7M3 5v6h6',
  file:'M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6',
  menu:'M4 6h16M4 12h16M4 18h16', shield:'M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6ZM8 11l3 3 5-5',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6'
}
export const icon=(name,size=17)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="'+paths[name]+'"/></svg>'
export const stats=r=>r?'<span class="stats"><b>+'+r.plus+'</b> <i>−'+r.minus+'</i></span>':''
const stageLabels=()=>({followup:L("已转修复","Revision started"),held:L('已暂停','Paused'),reviewing:L('复核中','Reviewing'),decision:L('待确认','Check review'),preparing:L("准备中","Preparing"),queued:L("排队中","Queued"),working:L("执行中","Running"),testing:L("测试中","Testing"),ready:L("待审查","For review"),failed:L("未通过","Failed"),blocked:L("已阻塞","Blocked"),cancelled:L("已停止","Stopped"),building:L("合并中","Merging"),delivered:L("已交付","Delivered"),verified:L("复测通过","Retest passed"),untested:L("未测试","Untested")})
const labels={}
export const badge=s=>'<span class="badge '+s+'"><i></i>'+esc((labels[lang]||(labels[lang]=stageLabels()))[s]||s)+'</span>'
export const stage=c=>c&&c.branch?'delivered':c.stage==='ready'?(c.report&&c.report.status==='pass'?'verified':'untested'):c.stage
export const reportText=r=>!r?L("等待结果","Pending"):r.status==='pass'?(r.count?r.count+L(" 项通过"," passed"):L("命令通过","Command passed")):r.status==='none'?L("未运行测试","Tests skipped"):r.reason||L("未通过","Failed")
let timer
export function notify(message,fail=false){
  clearTimeout(timer)
  $('#notice').hidden=false
  $('#notice').className=fail?'bad':''
  $('#notice').textContent=message
  timer=setTimeout(()=>$('#notice').hidden=true,fail?5500:2700)
}
export class UiError extends Error {}
export async function api(op,data={},device,signal){
  const res=await fetch('/api/'+op,{signal,method:'POST',headers:{'Content-Type':'application/json','X-Qunzhou':'1','X-QZ-Lang':lang,...(device?{'X-Device':device}:{})},body:JSON.stringify(data)})
  const json=await res.json()
  if(!res.ok)throw new UiError(json.error||L("操作失败，请重试。","Could not finish. Try again."))
  return json
}
export function diffHTML(diff,annotate=false){
  if(!diff)return L("<div class=\"placeholder\">没有可显示的差异</div>","<div class=\"placeholder\">No differences</div>")
  let out='',a=0,b=0,rows=0,idx=0
  const files=diff.split(/^diff --git /m).filter(Boolean)
  for(const file of files){
    const lines=file.split('\n')
    const marker=lines.find(l=>l.startsWith('+++ b/'))||lines.find(l=>l.startsWith('--- a/'))
    const path=marker?marker.slice(6):lines[0]
    let plus=0,minus=0,body='',inside=false
    for(const line of lines){
      const h=line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
      if(h){a=Number(h[1]);b=Number(h[2]);inside=true;continue}
      if(!inside || line==='' || line.startsWith('\\ No newline'))continue
      if(++rows>3500)break
      const add=line[0]==='+',del=line[0]==='-'
      if(add)plus++;if(del)minus++
      const value=esc(line.slice(1,4001))+(line.length>4001?' …':'')
      const ref=path.trim()+' '+(del?L("旧版","old"):L("新版","new"))+' L'+(del?a:b)
      const mark=annotate && (add||del)?'<button type="button" class="lineNote" data-do="line" data-ref="'+esc(ref)+L("\" title=\"添加行级意见\" aria-label=\"为 ","\" title=\"Add line note\" aria-label=\"Add note on ")+esc(ref)+L(" 添加意见\">","\">")+line[0]+'</button>':'<em>'+esc(line[0])+'</em>'
      body+='<div class="line '+(add?'add':del?'del':'')+'"><span>'+(add?'':a++)+'</span><span>'+(del?'':b++)+'</span>'+mark+'<code>'+value+'</code></div>'
    }
    out+='<details class="file" '+(idx++<8?'open':'')+'><summary>'+icon('down',14)+icon('file',15)+'<strong>'+esc(path.trim())+'</strong>'+stats({plus,minus})+'</summary><div class="codeview">'+body+'</div></details>'
    if(rows>3500){out+=L("<p class=\"muted\">仅预览前 3500 行，完整内容见补丁。</p>","<p class=\"muted\">Showing the first 3,500 lines. Download the patch to see all changes.</p>");break}
  }
  return out
}
