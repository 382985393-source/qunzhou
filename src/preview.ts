import { createRequire } from 'node:module'
import { existsSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs'
import { join,dirname,isAbsolute,resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, environment } from './process.ts'
import { sensitive,raw } from './git.ts'
import { interaction, exercise } from './interaction.ts'
import { id,type Preview } from './store.ts'

const require=createRequire(import.meta.url)
const local=join(dirname(fileURLToPath(import.meta.url)),'..','preview.local')
const unavailable='网页对比不可用，请检查浏览器和预览组件。'
const failed='网页对比失败，请检查两版的 HTML 路径和选择器。'
const ext:Record<string,string>={js:'text/javascript',mjs:'text/javascript',html:'text/html',htm:'text/html',css:'text/css',png:'image/png',jpg:'image/jpeg',
  jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',ico:'image/x-icon'}
function resource(path:string,dynamic=false){
  return (dynamic||!/[.]m?js$/i.test(path))&&path.length<=300&&path.split('/').every(part=>part&&part[0]!=='.'&&!/[\\:\0-\x1f?#]/.test(part))&&
    !sensitive(path)&&Object.hasOwn(ext,path.split('.').pop()?.toLowerCase()||'')
}
function tools(){
  const path=process.env.QZ_PREVIEW_LIB||(existsSync(local)?readFileSync(local,'utf8').trim():'')
  const executable=[process.env.QZ_PREVIEW_BROWSER,...['ProgramFiles','ProgramFiles(x86)'].flatMap(n=>[
    join(process.env[n]||'','Google','Chrome','Application','chrome.exe'),join(process.env[n]||'','Microsoft','Edge','Application','msedge.exe')])]
    .find(p=>p&&isAbsolute(p)&&existsSync(p))
  check(executable&&(!path||isAbsolute(path)),unavailable)
  return {executable,library:require.resolve(path||'playwright-core')}
}
export {tools as previewTools}
export function previewEnabled(){try{tools();return true}catch{return false}}
export async function captureSite(repo:string,home:string,base:string,sha:string,file:unknown,css:unknown,options?:unknown){
  check(typeof file==='string'&&resource(file)&&/\.html?$/i.test(file)&&
    typeof css==='string'&&css.length<=150&&!sensitive(css)&&!/[\r\n\0]/.test(css),failed)
  const flow=interaction(options,css)
  const proof:Preview={interaction:flow,key:id(),path:file,selector:css,at:Date.now(),frames:[]}
  const output=join(home,'proofs',proof.key)
  check(previewEnabled(),unavailable)
  const {executable,library}=tools()
  let browser:any,watchdog:ReturnType<typeof setTimeout>|undefined
  try{
    mkdirSync(output,{recursive:true})
    const temp=join(home,'tmp')
    mkdirSync(temp,{recursive:true})
    browser=await require(library).chromium.launch({executablePath:executable,chromiumSandbox:true,headless:true,timeout:18000,
      env:{...environment('test'),TEMP:temp,TMP:temp,TMPDIR:temp},args:['--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
    const deadline=Date.now()+45000
    watchdog=setTimeout(()=>{void browser.close().catch(()=>{})},45000)
    for(const width of [1366,390])for(const commit of [base,sha]){
      const height=width===390?844:850
      const context=await browser.newContext({viewport:{width,height},javaScriptEnabled:!!flow,offline:true,acceptDownloads:false,serviceWorkers:'block'})
      const origin='https://preview.invalid'
      const target=origin+'/'+file.split('/').map(encodeURIComponent).join('/')
      let expected=target,missing=0,requests=0,total=0
      const page=await context.newPage()
      page.on('pageerror',()=>missing++)
      page.on('dialog',(d:any)=>{missing++;void d.dismiss().catch(()=>{})})
      page.on('popup',(p:any)=>{missing++;void p.close().catch(()=>{})})
      if(flow){
        await context.routeWebSocket('**/*',(ws:any)=>{missing++;void ws.close()})
        page.on('console',(msg:any)=>{if(msg.type()==='warning'&&msg.text()==='QZ_CSP_BLOCK')missing++})
        await context.addInitScript("document.addEventListener('securitypolicyviolation',()=>console.warn('QZ_CSP_BLOCK'))")
      }
      await context.route('**/*',async(route:any)=>{
        try{
          const req=route.request(),url=new URL(req.url())
          check(url.origin===origin&&req.method()==='GET'&&++requests<=100&&Date.now()<deadline,failed)
          const path=decodeURIComponent(url.pathname.slice(1))
          check(resource(path,!!flow)&&(!req.isNavigationRequest()||url.href===expected&&req.frame()===page.mainFrame()),failed)
          const type=ext[path.split('.').pop()!.toLowerCase()]
          const r=await raw(repo,['cat-file','blob',commit+':'+path])
          total+=r.data.length
          check(!r.code&&total<=16_000_000,failed)
          if(/^(text\/|image\/svg)/.test(type))check(!sensitive(r.data.toString('utf8')),failed)
          await route.fulfill({status:200,contentType:type,body:r.data,headers:{
            'Content-Security-Policy':"default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'none'; "+
              (flow?"sandbox allow-scripts allow-same-origin; script-src 'self' 'unsafe-inline'":"script-src 'none'"),
            'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}})
        }catch{missing++;await route.abort().catch(()=>{})}
      })
      const response=await page.goto(target,{timeout:10000,waitUntil:'load'})
      check(response?.ok()&&page.url()===target&&Date.now()<=deadline,failed)
      const state=await page.evaluate(`(()=>{
        const selector=${JSON.stringify(css)}
        const el=selector?document.querySelector(selector):null
        const rect=el?.getBoundingClientRect()
        const visible=!!(el&&rect&&el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&rect.width>0&&rect.height>0&&
          rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight)
        return {overflow:document.documentElement.scrollWidth>innerWidth+1,visible:selector?visible:undefined}
      })()`)
      if(flow){
        state.steps=[]
        for(const step of [{...flow,button:css},...flow.more||[]]){
          const outcome=await exercise(page,step.button,step,path=>{
            if(path)expected=origin+'/'+path.split('/').map(encodeURIComponent).join('/')
            return expected
          })
          if(missing&&outcome==='pass')state.outcome='blocked'
          else state.outcome=outcome
          state.steps.push(state.outcome)
          if(state.outcome!=='pass')break
        }
      }
      const buffer=await page.screenshot({type:'png',animations:'disabled',timeout:6000})
      check(buffer.length<6_000_000&&(!flow?page.url().split('#')[0]===target:new URL(page.url()).origin===origin),failed)
      writeFileSync(join(output,proof.frames.length+'.png'),buffer,{flag:'wx'})
      if(flow&&missing){
        state.outcome='blocked'
        state.steps[state.steps.length-1]='blocked'
      }
      proof.frames.push({width,height,missing,...state})
      await context.close()
    }
    return proof
  }catch{check(false,failed)}
  finally{clearTimeout(watchdog);if(browser)await browser.close().catch(()=>{})}
}
export function screen(home:string,proof:Preview,index:number){
  check(Number.isInteger(index)&&index>=0&&index<4&&/^[a-f0-9]{16}$/.test(proof.key),failed)
  const png=readFileSync(resolve(home,'proofs',proof.key,index+'.png'))
  check(png.length<6_000_000&&png.subarray(1,4).toString()==='PNG',failed)
  return {src:'data:image/png;base64,'+png.toString('base64')}
}
