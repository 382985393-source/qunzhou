import qrcode from '../vendor/qrcode.mjs'
import { DatabaseSync } from 'node:sqlite'
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http'
import { UsbBridge, adbRunner } from './usb.ts'
import { mobileView } from './mobile.ts'
import { message, present } from './locale.ts'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFileSync,existsSync,mkdirSync,realpathSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { localDay } from './meter.ts'
import { Workbench } from './workbench.ts'
import { check, safeError } from './process.ts'
import { connectSlack, Inbox } from './inbox.ts'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const web=join(root,'web')
const useEnglish=process.argv.includes('--lang=en')
const pageURL=(addr:string)=>addr+'/?lang='+(useEnglish?'en':'zh')
const mime:Record<string,string>={html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml'}
const addr=(port:number)=>'http://127.0.0.1:'+port
const headers={
  'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; connect-src 'self'; img-src 'self' data:",
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
}
function json(res:ServerResponse, value:unknown, status=200) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(value??{}))
}
async function body(req:IncomingMessage){
  check(req.headers['content-type']==='application/json' && req.headers['x-qunzhou']==='1','请求格式不支持。')
  let size=0
  const chunks:Buffer[]=[]
  for await(const b of req){
    size+=b.length;check(size<=64000,'请求过大。')
    chunks.push(b)
  }
  const x=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  check(x && typeof x==='object' && !Array.isArray(x),'请检查请求。')
  return x
}
function listen(server:Server,port:number):Promise<number>{
  return new Promise((accept,reject)=>{
    server.once('error',reject)
    server.listen(port,'127.0.0.1',()=>{
      server.off('error',reject)
      const a=server.address()
      if(a && typeof a==='object')accept(a.port)
      else reject(new Error())
    })
  })
}
// Only the desktop response to the operator contains a reusable image of the
// single-use link. Never send pairing material to an external image service.
export function pairingImage(link:string) {
  const qr=qrcode(0,'M')
  qr.addData(link,'Byte')
  qr.make()
  return qr.createDataURL(5,20)
}

export async function serve(home:string,port=18766,phonePort=18767,slack=false,phoneOrigin?:string,usb=new UsbBridge(adbRunner(home))){
  let w:Workbench,inbox:Inbox, origin='', phoneURL='', phoneStart:Promise<void>|undefined
  let ended=false
  let close:()=>Promise<void>
  const handler=(mobile:boolean)=>async(req:IncomingMessage,res:ServerResponse)=>{
    for(const [k,v] of Object.entries(headers))res.setHeader(k,v)
    const expected=mobile?phoneURL:origin
    const en=req.headers['x-qz-lang']==='en'||req.url==='/?lang=en'
    const error=(s:string,status:number)=>json(res,{error:message(s,en)},status)
    if(ended || !expected || req.headers.host!==new URL(expected).host ||
      (req.headers.origin && req.headers.origin!==expected))return error('请求来源无效。',403)
    const url=req.url==='/?lang=en'||req.url==='/?lang=zh'?'/':req.url||''
    try {
      if(req.method==='GET'){
        if(!mobile && url==='/health')return json(res,{app:'qunzhou',version:'1.0.0'})
        const page=mobile?'phone':'index'
        const file=url==='/'?page+'.html':url.slice(1)
        if(![page+'.html',...(mobile?['phone.js','pulse.js']:['app.js','compare.js','board.js','board.css','command.js','assist.js','actions.js','recovery.js','recovery.css','usage.css','usage.js','archives.js','checks.js','actions.css']),'style.css','mark.svg','common.js','lang.js'].includes(file))
          return error('页面不存在。',404)
        res.setHeader('Content-Type',mime[file.split('.').at(-1)!]+'; charset=utf-8')
        if(file.endsWith('.html') && en){
          const page=readFileSync(join(web,file),'utf8').replace('lang="zh-CN"','lang="en"').replaceAll('群舟','Qunzhou')
            .replace('正在读取本机任务…','Loading local tasks…').replace('编程工作台','Coding workbench')
            .replaceAll('手机指挥中心','Mobile command center').replace('正在连接…','Connecting…')
          res.end(page);return
        }
        res.end(readFileSync(join(web,file)));return
      }
      if(req.method!=='POST'||req.headers.origin!==expected||!/^\/api\/[a-zA-Z]+$/.test(url))
        return error('请求被拒绝。',403)
      const x=await body(req), op=url.slice(5)
      if(mobile){
        if(op==='exchange')return json(res,inbox.exchange(x.code))
        const key=String(req.headers['x-device']||'')
        if(op==='view'){
          const ctrl=new AbortController()
          res.once('close',()=>ctrl.abort())
          const view=await mobileView(inbox,key,en,x.since,ctrl.signal)
          if(!res.destroyed)json(res,{...view,validFor:Math.max(0,(inbox.paired?.until||0)-Date.now())})
          return
        }
        return json(res,present(op,await inbox.mobile(op,x,key),en))
      }
      if(op==='importChat')return json(res,await inbox.importChat(x))
      if(op==='view'){
        const links=inbox.summary()
        const extra={links:{...links,usb:phoneOrigin?'external':usb.state(links.phone?.ref)},tick:w.store.tick}
        return json(res,x.tick===w.store.tick&&(!x.day||x.day===localDay())?extra:present(op,{...w.view,...extra},en))
      }
      if(op==='shutdown'){
        check(x.confirm===true && !w.pending.size && !w.controllers.size && !w.view.batches.some(b=>b.busy),
          '仍有进行中或排队的任务，请先等待或停止。')
        if(usb.state()!=='idle'){
          inbox.configure('unlink',{})
          await usb.release()
          check(!w.pending.size&&!w.controllers.size&&!w.view.batches.some(b=>b.busy),'仍有进行中或排队的任务，请先等待或停止。')
        }
        ended=true
        res.once('finish',()=>{void close()})
        return json(res,{stopped:true})
      }
      if(op==='lock'||op==='grant')return json(res,inbox.configure(op,x))
      if(['pair','unlink','usb','usbCleanup'].includes(op)){
        check(!w.pending.has('phone-link'),'正在处理手机连接，请稍候。')
        w.pending.add('phone-link')
        try{
          const current=inbox.summary().phone
          if(op==='unlink'||op==='usbCleanup'){
            if(op==='unlink')inbox.configure('unlink',x)
            else check(!current,'请先撤销当前手机配对。')
            await usb.release()
            return json(res,{})
          }
          if(op==='usb'){
            check(!phoneOrigin,'USB 连接仅支持本机手机端口。')
            check(!current&&x.confirm===true&&x.previous===null,'请先撤销当前手机配对。')
          }
          check(usb.state(current?.ref)==='idle','请先撤销手机配对或清理 USB 转发。')
          if(!phoneStart)phoneStart=openPhone().catch(()=>{phoneStart=undefined;check(false,'无法启动手机端口。')})
          await phoneStart
          const data=inbox.configure('pair',op==='usb'?{project:x.project,engine:'codex',previous:null}:x)
          const link=phoneURL+(en?'/?lang=en#':'/#')+data.code
          if(op==='usb'){
            cleanupFailed=false
            try{await usb.connect(link,data.ref!)}
            catch(e){inbox.configure('unlink',{});throw e}
            return json(res,{opened:true})
          }
          return json(res,{link,qr:pairingImage(link),ref:data.ref,until:inbox.pairing!.expire})
        }finally{w.pending.delete('phone-link')}
      }
      return json(res,present(op,await w.action(op,x,en),en))
    }catch(e){ if(!res.headersSent)error(safeError(e),400);else res.end() }
  }
  const server=createServer({requestTimeout:15000,headersTimeout:10000},handler(false))
  const phone=createServer({requestTimeout:15000,headersTimeout:10000},handler(true))
  async function openPhone(){
    if(phoneOrigin){
      const u=new URL(phoneOrigin)
      check(u.origin===phoneOrigin && u.protocol==='https:','请使用 HTTPS 来源。')
    }
    const p=await listen(phone,phonePort)
    phoneURL=phoneOrigin||addr(p)
  }
  const actual=await listen(server,port)
  // Keep the state database available for consistent backups. A separate OS-backed
  // SQLite lock is held before Store can process interrupted work on startup.
  let owner:DatabaseSync|undefined
  try {
    mkdirSync(join(home,'tmp'),{recursive:true})
    owner=new DatabaseSync(join(home,'tmp','instance.sqlite'))
    try{owner.exec('BEGIN EXCLUSIVE')}catch{check(false,'数据目录已被占用，请检查运行中的实例。')}
    w=new Workbench(home)
    inbox=new Inbox(w)
  }catch(e){owner?.close();server.close();throw e}
  origin=addr(actual)
  // Expiry does not depend on a desktop page remaining open.
  let cleanupFailed=false
  const sweep=setInterval(()=>{
    if(ended||cleanupFailed||w.pending.has('phone-link')||usb.state(inbox.summary().phone?.ref)!=='cleanup')return
    w.pending.add('phone-link')
    void usb.release().catch(()=>{cleanupFailed=true}).finally(()=>w.pending.delete('phone-link'))
  },3000).unref()
  const stop=slack?connectSlack(inbox):()=>{}
  let closing:Promise<void>|undefined
  close=()=>closing??=(async()=>{
    ended=true;w.paused=true
    clearInterval(sweep)
    inbox.configure('unlink',{})
    stop()
    for(const ctrl of w.controllers.values())ctrl.abort()
    for(const srv of [server,phone])if(srv.listening){srv.close();srv.closeAllConnections()}
    for(let i=0;i<200 && (w.controllers.size || w.state.batches.some(b=>b.preparing||b.candidate?.creating));i++)
      await new Promise(r=>setTimeout(r,50))
    await usb.release().catch(()=>console.error(useEnglish?'Verify USB forwarding on the original device.':'请在原手机检查 USB 转发。'))
    try{w.store.db.close()}finally{owner?.close()}
  })()
  return {w,inbox,origin,close}
}
function openBrowser(origin:string){
  const win=process.platform==='win32'
  const app=win?'rundll32.exe':process.platform==='darwin'?'open':'xdg-open'
  const child=spawn(app,win?['url.dll,FileProtocolHandler',origin]:[origin],{windowsHide:true,stdio:'ignore',detached:true})
  child.on('error',()=>console.log((useEnglish?'Open in your browser ':'请在浏览器打开 ')+origin))
  child.unref()
}
async function main(){
  const port=Number(process.env.QZ_PORT||18766)
  const config=join(root,'qunzhou.local')
  const home=resolve(process.env.QZ_HOME||(existsSync(config)?readFileSync(config,'utf8').trim():join(root,'.working')))
  check(!/^c:/i.test(home),'请指定非系统盘的数据目录。')
  mkdirSync(home,{recursive:true})
  check(!/^c:/i.test(realpathSync.native(home)),'请指定非系统盘的数据目录。')
  const temp=join(home,'tmp')
  mkdirSync(temp,{recursive:true})
  Object.assign(process.env,{TMPDIR:temp,TMP:temp,TEMP:temp,npm_config_cache:join(home,'npm-cache')})
  const open=process.argv.includes('--open')
  try{
    const app=await serve(home,port,Number(process.env.QZ_PHONE_PORT||18767),true,process.env.QZ_PHONE_ORIGIN)
    console.log((useEnglish?'Qunzhou  ':'群舟  ')+pageURL(app.origin))
    if(open)openBrowser(pageURL(app.origin))
    const close=()=>{void app.close().then(()=>process.exit(0))}
    process.once('SIGINT',close);process.once('SIGTERM',close)
  }catch(e:any){
    if(e.code==='EADDRINUSE' && open){
      const r=await fetch(addr(port)+'/health',{signal:AbortSignal.timeout(1200),redirect:'error'})
      const running=r.ok?await r.json() as {app?:string,version?:string}:undefined
      if(running?.app==='qunzhou'&&running.version==='1.0.0'){openBrowser(pageURL(addr(port)));return}
    }
    const conflict=safeError(e)==='数据目录已被占用，请检查运行中的实例。'
    console.error(conflict?(useEnglish?'Data folder in use. Check the running instance.':'数据目录已被占用，请检查运行中的实例。'):
      useEnglish?'Startup failed. Check the service version, local port and data folder.':'无法启动，请检查服务版本、本地端口和数据目录。')
    process.exitCode=1
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main().catch(()=>{console.error(useEnglish?'Check Node.js, the port and a non-system data drive.':'请检查 Node.js、端口和非系统盘数据目录。');process.exitCode=1})
