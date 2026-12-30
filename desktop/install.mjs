import {existsSync,lstatSync,realpathSync,readFileSync,writeFileSync,mkdirSync,renameSync,readdirSync} from 'node:fs'
import {dirname,join,resolve,parse,isAbsolute} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createHash,randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createServer} from 'node:net'

const here=dirname(dirname(fileURLToPath(import.meta.url)))
const read=f=>readFileSync(f,'utf8')
const sha=f=>createHash('sha256').update(readFileSync(f)).digest('hex')
const semver=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
const allowed=/^(?:(?:src\/[a-z-]+\.ts|web\/[a-z-]+\.(?:js|css|svg|html)|desktop\/(?:launch|install)\.mjs)|vendor\/qrcode(?:\.mjs|-LICENSE\.txt)|LICENSE|NOTICE\.md|(?:README|CHANGELOG)(?:\.en)?\.md|package\.json|start(?:-en|-zh)?\.cmd|install-(?:en|zh)\.cmd)$/
const requireOK=(ok,code='invalid')=>{if(!ok)throw Error(code)}
const messages={
  invalid:['请核对完整的群舟 Windows 安装包。','Check the complete Qunzhou Windows package.'],
  folder:['请选择非系统盘上的空目录或已有的群舟安装目录。','Choose an empty folder or an existing Qunzhou installation off the system drive.'],
  busy:['请先在「设备与连接」退出群舟，并确认本机端口空闲。','Stop Qunzhou in Connections and check that its local port is free.'],
  git:['请安装 Git 2.51 或更高版本。','Install Git 2.51 or later.'],
  older:['当前版本更新，已取消降级。','A newer version is installed. Downgrade cancelled.'],
  modified:['同版文件不一致，已保留原安装。','Files for this version differ. Existing installation kept.'],
  failed:['安装未完成，请检查安装包、目录权限与剩余空间。','Installation incomplete. Check the package, folder permissions and free space.']
}
function ordinary(f,dir=false){
  const stat=lstatSync(f)
  return !stat.isSymbolicLink()&&(dir?stat.isDirectory():stat.isFile())&&realpathSync.native(f)===resolve(f)
}
function verify(source){
  const m=JSON.parse(read(join(source,'manifest.json')))
  requireOK(m.app==='qunzhou'&&semver.test(m.version)&&m.files&&typeof m.files==='object')
  const seen=new Set()
  for(const [name,sum] of Object.entries(m.files)){
    requireOK(allowed.test(name)&&!seen.has(name.toLowerCase()))
    seen.add(name.toLowerCase())
    const file=join(source,name)
    requireOK(ordinary(file)&&sha(file)===sum)
  }
  for(const name of ['LICENSE','NOTICE.md','README.md','README.en.md','package.json','desktop/launch.mjs',
    'desktop/install.mjs','src/server.ts','web/app.js','web/phone.js','vendor/qrcode.mjs','vendor/qrcode-LICENSE.txt'])
    requireOK(Object.hasOwn(m.files,name))
  const pkg=JSON.parse(read(join(source,'package.json')))
  requireOK(pkg.version===m.version&&pkg.name===m.app)
  return m
}
function newer(a,b){
  const parts=b.split('.').map(Number)
  for(const [i,n] of a.split('.').map(Number).entries())if(n!==parts[i])return n>parts[i]
  return false
}
function switchFile(dest,body){
  const temp=dest+'.'+randomUUID()+'.new'
  writeFileSync(temp,body,{flag:'wx'})
  renameSync(temp,dest)
}
const launcher=lang=>'@echo off\r\ncd /d "%~dp0"\r\nnode launch.mjs '+lang+'\r\nif errorlevel 1 pause\r\n'
function stableFiles(source){
  return {'launch.mjs':read(join(source,'desktop/launch.mjs')),'start-zh.cmd':launcher('zh'),'start-en.cmd':launcher('en')}
}
export function install(source,folder){
  const m=verify(source)
  requireOK(isAbsolute(folder)&&/^[d-z]:[\\/]/i.test(folder)&&resolve(folder)!==parse(folder).root,'folder')
  const root=resolve(folder)
  let ancestor=root
  while(!existsSync(ancestor)&&dirname(ancestor)!==ancestor)ancestor=dirname(ancestor)
  requireOK(ordinary(ancestor,true),'folder')
  const marker=join(root,'current.json'),releases=join(root,'releases'),data=join(root,'data')
  const previous=existsSync(marker)
  requireOK(previous||!existsSync(root)||!readdirSync(root).length,'folder')
  let old
  const stable=stableFiles(source)
  if(previous){
    requireOK(ordinary(marker)&&ordinary(data,true)&&ordinary(releases,true),'folder')
    old=JSON.parse(read(marker))
    requireOK(old.app===m.app&&semver.test(old.version)&&ordinary(join(releases,old.version),true),'folder')
    requireOK(!newer(old.version,m.version),'older')
    // The stable launcher is never replaced by an update.
    for(const [name,text] of Object.entries(stable)){
      const file=join(root,name)
      requireOK(ordinary(file)&&read(file)===text,'modified')
    }
  }
  const dest=join(releases,m.version)
  if(existsSync(dest)){
    requireOK(ordinary(dest,true)&&ordinary(join(dest,'manifest.json'))&&
      sha(join(dest,'manifest.json'))===sha(join(source,'manifest.json')),'modified')
    verify(dest)
    if(old?.version===m.version)return {root,version:m.version,status:'current'}
  }else{
    mkdirSync(releases,{recursive:true})
    const stage=join(releases,'.stage-'+randomUUID())
    mkdirSync(stage)
    for(const name of [...Object.keys(m.files),'manifest.json']){
      const file=join(stage,name)
      mkdirSync(dirname(file),{recursive:true})
      writeFileSync(file,readFileSync(join(source,name)),{flag:'wx'})
    }
    requireOK(verify(stage).version===m.version)
    renameSync(stage,dest)
  }
  if(!old){
    mkdirSync(data)
    for(const [file,body] of Object.entries(stable))writeFileSync(join(root,file),body,{flag:'wx'})
  }
  switchFile(marker,JSON.stringify({app:m.app,version:m.version,previous:old?.version})+'\n')
  return {root,version:m.version,status:old?'updated':'installed'}
}

export function shortcuts(folder,desktop=''){
  // All PowerShell instructions are fixed. Paths are passed as data.
  const command=`$ErrorActionPreference='Stop'
    $desk=if($env:QZ_TARGET_DESK){$env:QZ_TARGET_DESK}else{[Environment]::GetFolderPath('DesktopDirectory')}
    $shell=New-Object -ComObject WScript.Shell
    foreach($lang in 'zh','en'){
      $name=if($lang -eq 'zh'){[string][char]0x7fa4+[char]0x821f}else{'Qunzhou (English)'}
      $file=Join-Path $desk ($name+'.lnk')
      $target=Join-Path $env:QZ_INSTALL_DIR ('start-'+$lang+'.cmd')
      if(Test-Path -LiteralPath $file){if($shell.CreateShortcut($file).TargetPath -ne $target){exit 2};continue}
      $s=$shell.CreateShortcut($file)
      $s.TargetPath=$target
      $s.WorkingDirectory=$env:QZ_INSTALL_DIR
      $s.WindowStyle=7
      $s.Save()
    }`
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const result=spawnSync(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{
    env:{...process.env,QZ_INSTALL_DIR:folder,QZ_TARGET_DESK:desktop},stdio:'ignore',windowsHide:true,timeout:12000})
  return result.status===0
}

export async function offline(fn,port=18766){
  const guard=createServer(s=>s.destroy())
  await new Promise((ok,bad)=>{
    guard.once('error',()=>bad(Error('busy')))
    guard.listen(port,'127.0.0.1',()=>ok())
  })
  try{return fn()}finally{guard.close()}
}
async function main(){
  const en=process.argv[2]==='en'
  const say=(zh,english)=>console.log(en?english:zh)
  say('群舟 · © 2026 Qunzhou Contributors · 社区许可 1.0','Qunzhou · © 2026 Qunzhou Contributors · Community License 1.0')
  try{
    const root=process.argv[3]||join(existsSync('G:\\')?'G:\\':parse(here).root,'xiangmu','Qunzhou')
    const git=spawnSync('git.exe',['--version'],{windowsHide:true,encoding:'utf8',timeout:5000})
    const v=git.stdout?.match(/git version (\d+)\.(\d+)/)
    requireOK(v&&(+v[1]>2||+v[1]===2&&+v[2]>=51),'git')
    const state=await offline(()=>install(here,root))
    const result={current:['已是当前版本','Up to date'],updated:['已更新','Updated'],installed:['已安装','Installed']}[state.status]
    say(...result)
    console.log(state.version,state.root)
    if(!shortcuts(state.root))say('未能创建全部快捷方式，请使用安装目录中的 start-zh.cmd。','Some shortcuts could not be created. Use start-en.cmd in the installation folder.')
  }catch(e){
    say(...(Object.hasOwn(messages,e.message)?messages[e.message]:messages.failed))
    process.exitCode=1
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)await main()
