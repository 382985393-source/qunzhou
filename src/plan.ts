import { check, input, locate, type Engine } from './process.ts'
import { sensitive } from './git.ts'

export type Assignment = { text:string, engine:Engine, after:number[], ref?:{name:string,sha:string} }
export function planItems(items:unknown,lab=false,installed=true):Assignment[] {
  check(Array.isArray(items) && items.length && items.length<=8,'每批可派发 1 至 8 项任务。')
  return items.map((x,i)=>{
    check(x && typeof x==='object' && (lab?x.engine==='lab':['codex','claude'].includes(x.engine)),'请选择有效工具。')
    const text=input(x.text,3600,'子任务')
    check(!sensitive(text),'请移除任务中的疑似密钥。')
    const after=x.after??[]
    check(Array.isArray(after) && after.every(j=>Number.isInteger(j)&&j>=0&&j<i)
      && new Set(after).size===after.length,'依赖只能指向前面的任务，且不能重复。')
    check(lab || !installed || locate(x.engine),'请先安装所选编程工具。')
    return {text,engine:x.engine,after}
  })
}
export function readPlan(output:string,engine:'codex'|'claude') {
  let obj
  try {obj=JSON.parse(output.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''))}
  catch {check(false,'未获得有效的任务清单，请改用手动拆分。')}
  check(Array.isArray(obj?.tasks) && obj.tasks.length<=8,'未获得有效的任务清单。')
  return planItems(obj.tasks.map((x:any)=>({engine,text:x?.text,after:x?.after})),false,false)
}
export function planPrompt(goal:string,en=false,max=8) {
  if(en)return 'Analyze only. Do not write files, run scripts, initiate external actions or start other agents. Return JSON only, in English. Plan 1 to '+max+' independently testable coding tasks, each with scope and acceptance checks. Avoid overlapping files. Use {"tasks":[{"text":"describe work","after":[]}]}, with zero-based earlier task IDs in after. Goal\n'+goal
  return '请只读分析当前项目。不要写文件，不执行脚本，不发起外部操作，不启动其他代理。把以下目标拆为 1 至 '+max+' 项可独立验收的编码任务。写明改动范围和测试要求，尽量让并行任务修改不同文件。只输出 JSON 对象，格式 {"tasks":[{"text":"任务说明","after":[]},{"text":"依赖上一步","after":[0]}]}。after 是需要依赖的前序任务下标，从 0 开始。目标如下\n'+goal
}
export function workerPrompt(goal:string,text:string,feedback?:string,en=false) {
  if(en)return ['Work only in this isolated Git workspace. Edit source and tests only. Do not publish, use the network, install dependencies, read credentials, create agents, switch branches or commit. The workbench collects changes and runs tests. Follow the project rules.','Overall goal',goal,'Your assignment',text,feedback?'Review feedback\n'+feedback:''].join('\n')
  return ['你在单独的临时 Git 工作区。只修改本工作区内的普通源文件和测试。不要执行发布、联网、安装依赖、读取凭据、创建子代理、切换分支、提交或操作其他目录。工作台负责收集改动并执行测试。请直接完成分配的子任务，遵守项目约定。','整体目标供参考',goal,'本次只做',text,feedback?'按审查意见修改\n'+feedback:''].join('\n')
}
export function overlaps(tasks:{rev?:{files:{path:string}[]}}[]) {
  const byPath=new Map<string,number[]>()
  tasks.forEach((t,i)=>t.rev?.files.forEach(f=>{
    const key=f.path.toLowerCase()
    const arr=byPath.get(key)||[]
    arr.push(i);byPath.set(key,arr)
  }))
  return [...byPath].filter(([,v])=>v.length>1).map(([path,indices])=>({path,indices}))
}
