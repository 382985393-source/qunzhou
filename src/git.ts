import { join, isAbsolute, normalize, resolve } from 'node:path'
import { existsSync, realpathSync, mkdirSync, lstatSync, readFileSync } from 'node:fs'
import { check, execute, locate, input, type Result } from './process.ts'

const options=['-c','core.hooksPath='+(process.platform==='win32'?'NUL':'/dev/null'),
  '-c','core.fsmonitor=false','-c','core.autocrlf=false','-c','core.quotePath=false',
  '-c','protocol.allow=never','-c','protocol.file.allow=always','-c','gc.auto=0','-c','maintenance.auto=false']
const maxPatch=4_000_000
export async function raw(cwd:string,args:string[],stdin?:string|Buffer):Promise<Result>{
  const gitBin=locate('git')
  check(gitBin,'请安装 Git。')
  return execute(gitBin,[...options,...args],{cwd,stdin,limit:maxPatch,timeout:120000})
}
export async function git(cwd:string,args:string[],message='Git 操作未完成，请检查仓库和文件权限。',stdin?:string){
  const r=await raw(cwd,args,stdin)
  check(!r.code,message)
  return r.data.toString('utf8').trim()
}
export function localRoot(value:unknown) {
  const p=input(value,1024,'本地仓库路径')
  check(isAbsolute(p)&& !/^[\\/]{2}/.test(p) && existsSync(p),'请输入已有的本地 Git 仓库绝对路径。')
  const root=realpathSync.native(normalize(p))
  check(lstatSync(root).isDirectory() && !/^[\\/]{2}/.test(root) && existsSync(join(root,'.git')),'请选择 Git 仓库根目录。')
  return root
}
export async function inspect(path:string) {
  const root=localRoot(path)
  const head=await git(root,['rev-parse','--verify','HEAD^{commit}'],'该仓库还没有提交，请先提交一次。')
  check(/^[a-f0-9]{40}$/.test(head),'仅支持常规 Git SHA-1 仓库。')
  const branch=await git(root,['rev-parse','--abbrev-ref','HEAD'])
  return {root,head,branch}
}
export async function snapshot(repo:string,src:string,head:string) {
  mkdirSync(repo,{recursive:true})
  await git(repo,['init','--bare','-b','main'])
  // Exact local commit only. Never register a worktree in the user's repository.
  await git(repo,['fetch','--no-tags','--no-recurse-submodules','--depth=1','--',src,head+':refs/heads/main'],
    '无法读取基线，请确认提交仍在本机，仓库没有使用远程按需下载。')
}
export async function checkout(repo:string,dir:string,ref:string) {
  check(!existsSync(dir),'工作目录已存在，未覆盖。')
  await git(repo,['worktree','add','--quiet','--detach',dir,ref],'创建独立工作区失败，请检查磁盘空间或文件名长度。')
}
export type Change={path:string,add:number,del:number,inheritedFrom?:number}
export type Revision={sha:string,files:Change[],plus:number,minus:number}
const blocked=/(^|\/)(\.env|\.ssh|\.gnupg|\.aws|\.npmrc|\.pypirc|\.netrc|\.gitmodules|\.gitattributes|\.gitconfig|\.gitlab-ci\.yml|\.github\/workflows|\.codex|\.claude|\.vscode|\.idea|id_rsa|credentials?\.json|secrets?\.json|[^/]+\.(?:pem|pfx|key|p12|kdbx))($|[./])/i
export function sensitive(value:string) {
  return /-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-|xapp-)\w[\w-]{12,}|AKIA[A-Z0-9]{16}|(?:password|access_token|api[_-]?key|secret)\s*[:=]\s*['"][^'"\n]{8,}['"]/i.test(value)
}
export async function patch(repo:string,head:string,sha:string) {
  const r=await raw(repo,['diff','--no-ext-diff','--no-textconv','--binary','--no-renames',head,sha,'--'])
  check(!r.code,'无法读取改动。')
  check(!sensitive(r.data.toString('utf8')),'发现疑似敏感信息，已阻止展示与导出。')
  check(!r.data.includes(0) && Buffer.from(r.data.toString('utf8')).equals(r.data),'仅支持 UTF-8 文本改动。')
  return r.data
}
export async function revision(repo:string,head:string,sha:string):Promise<Revision> {
  const result=await raw(repo,['diff','--no-renames','--numstat','-z',head,sha,'--'])
  check(!result.code,'无法读取改动清单。')
  const lines=result.data.toString('utf8').split('\0').filter(Boolean)
  check(lines.length,'尚无文件变更。')
  check(lines.length<=120,'改动超过 120 个文件，请拆分。')
  const files=lines.map(line=>{
    const [a,d,path,...rest]=line.split('\t')
    check(path && !rest.length && !/[\r\n]/.test(path)&& !blocked.test(path) && !sensitive(path),'包含受保护或异常文件名，已停止。')
    check(a!=='-' && d!=='-','含二进制变更，请在本地单独审查。')
    return {path,add:Number(a),del:Number(d)}
  })
  const modes=await git(repo,['diff','--raw','--no-renames',head,sha,'--'])
  check(!/^:(?:120000|160000|[0-9]+ (?:120000|160000))/m.test(modes),'不接收链接或子模块变更。')
  await patch(repo,head,sha)
  return {sha,files,plus:files.reduce((n,x)=>n+x.add,0),minus:files.reduce((n,x)=>n+x.del,0)}
}
// Attribute a file to its original task only when Git confirms it is unchanged.
export async function traceChanges(repo:string,rev:Revision,parents:{index:number,rev:Revision}[]){
  for(const parent of parents){
    const diff=await raw(repo,['diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',parent.rev.sha,rev.sha,'--'])
    check(!diff.code,'无法读取改动清单。')
    const changed=new Set(diff.data.toString('utf8').split('\0'))
    for(const file of rev.files){
      const prior=parent.rev.files.find(f=>f.path===file.path)
      if(prior&&!changed.has(file.path))file.inheritedFrom=prior.inheritedFrom??parent.index
    }
  }
}
export async function commitTree(repo:string,tree:string,head:string,subject:string){
  const sha=await git(repo,['commit-tree',tree,'-p',head,'-m',subject])
  // Keep detached snapshots reachable, even after later revisions.
  await git(repo,['update-ref','refs/qunzhou/'+sha,sha])
  return sha
}
export type Branch={name:string,sha:string}
export async function branches(root:string,head:string):Promise<Branch[]>{
  const out=await git(root,['for-each-ref','--sort=-committerdate','--count=200','--contains='+head,
    '--format=%(refname:strip=2)%00%(objectname)','refs/heads/'])
  return out.split('\n').map(line=>{
    const [name,sha]=line.split('\0')
    return {name,sha}
  }).filter(r=>r.sha && r.sha!==head && !sensitive(r.name))
}
export async function importBranch(repo:string,root:string,head:string,ref:Branch){
  await git(repo,['fetch','--no-tags','--depth=1','--no-recurse-submodules','--',root,ref.sha],
    '读取本地分支失败，请刷新项目。')
  const tree=await git(repo,['rev-parse',ref.sha+'^{tree}'])
  const sha=await commitTree(repo,tree,head,'Reviewed local changes')
  return revision(repo,head,sha)
}
export async function capture(repo:string,dir:string,head:string,subject:string){
  const file=join(dir,'.git')
  check(!lstatSync(file).isSymbolicLink() && lstatSync(file).isFile(),'工作区标识异常。')
  const marker=readFileSync(file,'utf8').trim()
  check(marker.startsWith('gitdir: ') && resolve(marker.slice(8),'..')===resolve(repo,'worktrees'),'工作区绑定已改变。')
  await git(dir,['add','-A','--','.'])
  const tree=await git(dir,['write-tree'])
  const sha=await commitTree(repo,tree,head,subject)
  return revision(repo,head,sha)
}
export async function combine(repo:string,head:string,items:Revision[],subject:string){
  check(items.length,'请选择改动。')
  let tip=items[0].sha
  for(const item of items.slice(1)){
    const r=await raw(repo,['merge-tree','--write-tree','--merge-base='+head,tip,item.sha])
    check(!r.code,'合并冲突，请查看重叠文件，修改分工或只选一份改动。')
    tip=await commitTree(repo,r.data.toString('utf8').trim().split('\n')[0],head,subject)
  }
  return revision(repo,head,tip)
}
export async function publishLocal(root:string,repo:string,head:string,sha:string,branch:string) {
  const current=await inspect(root)
  check(current.head===head,'原仓库基线已变动，请基于新提交重新运行。')
  check(/^(qunzhou\/[a-z0-9-]+)$/.test(branch),'分支名称无效。')
  const ref='refs/heads/'+branch
  check((await raw(root,['show-ref','--verify','--quiet',ref])).code===1,'目标分支已存在。')
  // Import objects only. Verify the base and create the target in one ref transaction.
  await git(root,['fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules','--',repo,sha],
    '读取候选提交失败，未切换分支。')
  await git(root,['update-ref','--stdin'],'创建分支未完成，请核对当前提交与同名分支。',
    'verify HEAD '+head+'\ncreate '+ref+' '+sha+'\n')
}
