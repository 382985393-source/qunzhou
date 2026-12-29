import { createRequire } from 'node:module'
import { existsSync,mkdirSync,readFileSync,writeFileSync } from 'node:fs'
import { join,dirname,isAbsolute,resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, environment } from './process.ts'
import { sensitive,raw } from './git.ts'
import { id,type Preview } from './store.ts'

const require=createRequire(import.meta.url)
const local=join(dirname(fileURLToPath(import.meta.url)),'..','preview.local')
const unavailable='网页对比不可用，请检查浏览器和预览组件。'
const failed='网页对比失败，请检查两版的 HTML 路径和选择器。'
const ext:Record<string,string>={html:'text/html',htm:'text/html',css:'text/css',png:'image/png',jpg:'image/jpeg',
  jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',svg:'image/svg+xml',woff:'font/woff',woff2:'font/woff2',ico:'image/x-icon'}
function resource(path:string){
  return path.length<=300&&path.split('/').every(part=>part&&part[0]!=='.'&&!/[\\:\0-\x1f?#]/.test(part))&&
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
export function previewEnabled(){try{tools();return true}catch{return false}}
export async function captureSite(repo:string,home:string,base:string,sha:string,file:unknown,css:unknown){
  check(typeof file==='string'&&resource(file)&&/\.html?$/i.test(file)&&
    typeof css==='string'&&css.length<=150&&!sensitive(css)&&!/[\r\n\0]/.test(css),failed)
  const proof:Preview={key:id(),path:file,selector:css,at:Date.now(),frames:[]}
  const output=join(home,'proofs',proof.key)
  check(previewEnabled(),unavailable)
  const {executable,library}=tools()
  let browser:any
  try{
    mkdirSync(output,{recursive:true})
    const temp=join(home,'tmp')
    mkdirSync(temp,{recursive:true})
    browser=await require(library).chromium.launch({executablePath:executable,headless:true,timeout:18000,
      env:{...environment('test'),TEMP:temp,TMP:temp,TMPDIR:temp},args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
    const deadline=Date.now()+45000
    for(const width of [1366,390])for(const commit of [base,sha]){
      const height=width===390?844:850
      const context=await browser.newContext({viewport:{width,height},javaScriptEnabled:false,serviceWorkers:'block'})
      const origin='https://preview.invalid'
      const target=origin+'/'+file.split('/').map(encodeURIComponent).join('/')
      let missing=0,requests=0,total=0
      const page=await context.newPage()
      await context.route('**/*',async(route:any)=>{
        try{
          const req=route.request(),url=new URL(req.url())
          check(url.origin===origin&&req.method()==='GET'&&++requests<=100&&Date.now()<deadline,failed)
          const path=decodeURIComponent(url.pathname.slice(1))
          check(resource(path)&&(!req.isNavigationRequest()||url.href===target),failed)
          const type=ext[path.split('.').pop()!.toLowerCase()]
          const r=await raw(repo,['cat-file','blob',commit+':'+path])
          total+=r.data.length
          check(!r.code&&total<=16_000_000,failed)
          if(/^(text\/|image\/svg)/.test(type))check(!sensitive(r.data.toString('utf8')),failed)
          await route.fulfill({status:200,contentType:type,body:r.data,headers:{
            'Content-Security-Policy':"default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; base-uri 'none'; form-action 'none'",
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
      const buffer=await page.screenshot({type:'png',animations:'disabled',timeout:6000})
      check(buffer.length<6_000_000&&page.url()===target,failed)
      writeFileSync(join(output,proof.frames.length+'.png'),buffer,{flag:'wx'})
      proof.frames.push({width,height,missing,...state})
      await context.close()
    }
    return proof
  }catch{check(false,failed)}
  finally{if(browser)await browser.close().catch(()=>{})}
}
export function screen(home:string,proof:Preview,index:number){
  check(Number.isInteger(index)&&index>=0&&index<4&&/^[a-f0-9]{16}$/.test(proof.key),failed)
  const png=readFileSync(resolve(home,'proofs',proof.key,index+'.png'))
  check(png.length<6_000_000&&png.subarray(1,4).toString()==='PNG',failed)
  return {src:'data:image/png;base64,'+png.toString('base64')}
}
