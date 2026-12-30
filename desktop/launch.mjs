import {readFileSync,realpathSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'

const root=dirname(fileURLToPath(import.meta.url))
const lang=process.argv[2]==='en'?'en':'zh'
const en=lang==='en'
try{
  const current=JSON.parse(readFileSync(join(root,'current.json'),'utf8'))
  if(current.app!=='qunzhou'||!/^\d+\.\d+\.\d+$/.test(current.version))throw Error()
  const cwd=join(root,'releases',current.version)
  const home=join(root,'data')
  if(/^c:/i.test(root)||[cwd,home].some(p=>realpathSync.native(p)!==p))throw Error()
  const pkg=JSON.parse(readFileSync(join(cwd,'package.json'),'utf8'))
  if(pkg.name!=='qunzhou'||pkg.version!==current.version)throw Error()
  Object.assign(process.env,{QZ_HOME:home,QZ_PORT:'18766'})
  if(process.argv[3]==='--check'){
    console.log((en?'Qunzhou':'群舟')+' '+current.version+' '+lang)
  }else{
    const child=spawn(process.execPath,['--disable-warning=ExperimentalWarning','src/server.ts','--open','--lang='+lang],
      {cwd,windowsHide:true,stdio:'inherit',shell:false})
    child.once('exit',code=>{process.exitCode=code??1})
    child.once('error',()=>{process.exitCode=1})
  }
}catch{
  console.error(en?'Check the installation and data folder.':'请检查安装目录和数据目录。')
  process.exitCode=1
}
