import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { testDirectory } from './support.ts'
import { message, present } from '../src/locale.ts'
import { serve } from '../src/server.ts'

test('language selection keeps author text and filters untrusted diagnostics on desktop and phone',()=>{
  const unknown='private diagnostic 999'
  const draft={text:'[手机] 结算修复'}
  const task={engine:'codex',text:'修复优惠券超额抵扣',message:unknown,feedback:unknown,
    report:{reason:unknown},history:[{report:{reason:unknown}}],notes:['保留原文']}
  const view={name:'结算示例',lab:true,drafts:[draft],projects:[{lab:true,name:'结算示例'},{name:'保留原文'}],
    batches:[{scenario:'recovery',goal:'修复优惠券并验证订单总额',
      tasks:[{engine:'lab',text:task.text},task],candidate:{message:unknown},
      events:[{msg:'任务 1 · '+unknown},{msg:'任务 1 重新排队，等待续跑 1 项'}]}]}
  for(const english of [true,false]){
    const output=present('view',view,english)
    assert.doesNotMatch(JSON.stringify(output),/private diagnostic|feedback/)
    assert.equal(output.name,english?'Checkout example':'结算示例')
    assert.equal(output.projects[1].name,'保留原文')
    assert.equal(output.batches[0].tasks[1].text,task.text)
    assert.equal(output.batches[0].tasks[1].notes[0],'保留原文')
    assert.equal(output.batches[0].tasks[0].text,english?'Fix excessive coupon deductions':task.text)
    assert.equal(output.drafts[0].text,english?'[Mobile] 结算修复':draft.text)
    assert.match(output.batches[0].events[1].msg,english?/requeued/:/重新排队/)
    assert.doesNotMatch(message(unknown,english),/999/)
  }
  assert.equal(task.message,unknown)
  assert.equal(view.projects[0].name,'结算示例')
})

test('one service provides two entry points with consistent identity and localized errors',async t=>{
  const app=await serve(mkdtempSync(join(testDirectory(),'locale-')),0,0)
  t.after(()=>app.close())
  for(const lang of ['en','zh']){
    const html=await (await fetch(app.origin+'/?lang='+lang)).text()
    assert.match(html,lang==='en'?/lang="en"/:/lang="zh-CN"/)
    const r=await fetch(app.origin+'/api/view',{method:'POST',
      headers:{Origin:'https://unrelated.invalid','X-QZ-Lang':lang}})
    assert.equal(r.status,403)
    assert.equal((await r.json()).error,lang==='en'?'Invalid request origin.':'请求来源无效。')
  }
  assert.deepEqual(await (await fetch(app.origin+'/health')).json(),{app:'qunzhou',version:'0.5.0'})
})
