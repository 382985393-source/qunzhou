import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {setTimeout as wait} from 'node:timers/promises'
import {serve} from '../src/server.ts'
import {environment} from '../src/process.ts'
import {previewEnabled,previewTools} from '../src/preview.ts'
import {testDirectory} from './support.ts'

test('the phone module tree avoids unsupported WebView 71 syntax and the newer UUID API',()=>{
  for(const file of ['phone.js','pulse.js','common.js','lang.js']){
    const source=readFileSync(new URL('../web/'+file,import.meta.url),'utf8')
    assert.doesNotMatch(source,/\?\.|\?\?|\.randomUUID\s*\(|\.replaceAll\s*\(/,file)
  }
})

test('mobile language changes preserve unsent notes and draft identity after a lost reply',async t=>{
  if(!previewEnabled())return t.skip('Optional browser unavailable')
  const root=mkdtempSync(join(testDirectory(),'mobile-'))
  const app=await serve(root,0,0)
  t.after(()=>app.close())
  const {w}=app
  w.invoke=async()=>{throw Error('No AI calls in a local example')}
  const {id}=await w.start({scenario:'web',nonce:randomUUID()})
  for(let i=0;i<500&&w.view.batches[0].busy;i++)await wait(50)
  const b=w.batch(id)
  assert.equal(b.candidate?.stage,'ready')
  const temp=join(root,'tmp')
  mkdirSync(temp,{recursive:true})
  const {executable,library}=previewTools()
  const browser=await createRequire(import.meta.url)(library).chromium.launch({executablePath:executable,headless:true,
    chromiumSandbox:true,env:{...environment('test'),TEMP:temp,TMP:temp,TMPDIR:temp},args:['--disable-background-networking']})
  t.after(()=>browser.close())
  for(const lang of ['zh','en']){
    const r=await fetch(app.origin+'/api/pair',{method:'POST',headers:{'Content-Type':'application/json',
      Origin:app.origin,'X-Qunzhou':'1','X-QZ-Lang':lang},body:JSON.stringify({project:b.project,engine:'codex'})})
    assert.ok(r.ok)
    const url=(await r.json() as {link:string}).link
    const p=await browser.newPage({viewport:{width:360,height:680}})
    p.setDefaultTimeout(12000)
    const errors:string[]=[],nonces:string[]=[]
    p.on('pageerror',(e:Error)=>errors.push(e.name))
    await p.addInitScript(()=>Object.defineProperty(crypto,'randomUUID',{value:undefined}))
    await p.goto(url)
    const press=(s:string)=>p.locator(s).first().press('Enter')
    await p.waitForSelector('#goal')
    const old=w.state.drafts.length
    await p.locator('#goal').fill('Example draft')
    await press('.phonetask summary')
    await p.locator('[data-unsaved]').first().fill('Unsent note')
    // Simulate a browser that cannot carry session storage over a page load.
    await p.evaluate(()=>sessionStorage.clear())
    const other=lang==='zh'?'en':'zh'
    await press('.switchLang')
    await p.waitForURL((u:URL)=>u.searchParams.get('lang')===other)
    assert.equal(await p.locator('#goal').inputValue(),'Example draft')
    assert.equal(await p.locator('[data-unsaved]').first().inputValue(),'Unsent note')
    assert.equal(await p.locator('[data-do=draft]').textContent(),other==='en'?'Send draft':'发送草稿')
    assert.equal(new URL(p.url()).hash,'')
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true)
    await p.route('**/api/submit',async(route:any)=>{
      nonces.push(route.request().postDataJSON().nonce)
      if(nonces.length===1){await route.fetch();await route.abort()}else await route.continue()
    })
    await press('[data-do=draft]')
    await p.waitForSelector('#notice.bad')
    assert.equal(w.state.drafts.length,old+1)
    await press('.switchLang')
    await p.waitForURL((u:URL)=>u.searchParams.get('lang')===lang)
    await press('[data-do=draft]')
    await p.waitForFunction(()=>document.querySelector<HTMLInputElement>('#goal')?.value==='')
    assert.equal(w.state.drafts.length,old+1)
    assert.equal(nonces.length,2)
    assert.equal(nonces[0],nonces[1])
    assert.match(nonces[0],/^[a-f0-9]{32}$/)
    await press('[data-do=merged]')
    await p.waitForSelector('.diff .file')
    await press('[data-do=merged]')
    assert.equal(await p.locator('[data-do=merged]').textContent(),lang==='zh'?'查看合并差异':'View merged changes')
    await p.locator('#goal').fill('Preserve while editing')
    await p.locator('#goal').focus()
    const evidence=b.candidate!.evidence
    b.candidate!.evidence={0:{sha:b.candidate!.rev!.sha,type:'fail',note:'Example',at:Date.now()}}
    w.store.save()
    await p.waitForSelector('#showFresh',{timeout:4500})
    assert.equal(await p.locator('#goal').inputValue(),'Preserve while editing')
    assert.ok(await p.locator('#goal').evaluate((e:Element)=>e===document.activeElement))
    assert.match(await p.locator('.mobilePulse [data-do=jump]').first().innerText(),
      lang==='zh'?/验收未通过/:/Acceptance failed/)
    assert.equal(await p.locator('#credits').isVisible(),true)
    await press('[data-do=jump]')
    assert.equal(await p.locator('#goal').inputValue(),'Preserve while editing')
    await press('[data-do=merged]')
    await p.waitForSelector('.diff .file')
    b.candidate!.evidence=evidence
    w.store.save()
    await p.waitForSelector('#showFresh',{timeout:4500})
    assert.ok(await p.locator('.diff .file').count()>0)
    assert.ok(!await p.locator('.mobilePulse').innerText().then((v:string)=>/验收未通过|Acceptance failed/.test(v)))
    app.inbox.configure('unlink',{})
    await p.waitForSelector('.placeholder',{timeout:4500})
    assert.equal(await p.locator('#goal').count(),0)
    assert.deepEqual(errors,[])
    await p.close()
  }
})
