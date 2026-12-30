import {createHash} from 'node:crypto'
import {copyFileSync,existsSync,readFileSync,mkdirSync,writeFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const repo=dirname(dirname(fileURLToPath(import.meta.url)))
export function bundle(output){
  const target=resolve(output)
  if(!/^[d-z]:[\\/]/i.test(target)||existsSync(target)||!lstatSync(dirname(target)).isDirectory()||
    realpathSync.native(dirname(target))!==dirname(target))throw Error('请指定新的非系统盘目录 / Use a new folder off the system drive')
  const files={}
  const {name:app,version}=JSON.parse(readFileSync(join(repo,'package.json'),'utf8'))
  mkdirSync(target)
  for(const name of ['LICENSE','NOTICE.md','README.md','README.en.md','CHANGELOG.md','CHANGELOG.en.md',
    'package.json','install-zh.cmd','install-en.cmd','start.cmd','start-zh.cmd','start-en.cmd',
    'desktop/launch.mjs','desktop/install.mjs','vendor/qrcode.mjs','vendor/qrcode-LICENSE.txt',
    ...['src','web'].flatMap(dir=>readdirSync(join(repo,dir)).filter(file=>/^[a-z-]+\.(ts|js|css|html|svg)$/.test(file)).map(file=>dir+'/'+file))]){
    const source=join(repo,name),dest=join(target,name)
    if(!lstatSync(source).isFile())throw Error('请检查源文件 / Check source files')
    mkdirSync(dirname(dest),{recursive:true})
    copyFileSync(source,dest)
    files[name]=createHash('sha256').update(readFileSync(dest)).digest('hex')
  }
  writeFileSync(join(target,'manifest.json'),JSON.stringify({app,version,files},null,2)+'\n')
  return files
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const count=Object.keys(bundle(process.argv[2])).length
  console.log('群舟 / Qunzhou · © 2026 Qunzhou Contributors · 社区许可 1.0 / Community License 1.0')
  console.log(count,'个文件 / files')
}
