import { mkdirSync, readFileSync, writeFileSync, existsSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { git } from './git.ts'
import { message } from './locale.ts'

const base:Record<string,string> = {
  'shipping.js': 'export function shipping(total) {\n  return total > 99 ? 0 : 8\n}\n',
  'coupon.js': 'export function afterCoupon(price, coupon) {\n  return price - coupon\n}\n',
  'package.json': '{"name":"checkout-lab","private":true,"type":"module"}\n',
  'checkout.test.js': "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { shipping } from './shipping.js'\nimport { afterCoupon } from './coupon.js'\n\ntest('普通订单', () => {\n  assert.equal(shipping(42), 8)\n  assert.equal(afterCoupon(80, 30), 50)\n})\n"
}
export const cases={
  web:['修复结算页的小屏布局','调整订单宽度并显示结算按钮'],
  checkout:['修复订单结算的两个边界问题','满 99 元免运费，补临界值测试','抵扣后金额不为负，补超额券测试'],
  conflict:['比较两种免运费方案','满 99 元免运费，补临界值测试','将包邮门槛调整为 88 元并补测试'],
  failure:['检查优惠券回归用例','复现大额优惠券导致负金额'],
  command:['订单结算自动修复与复核','修复优惠券超额抵扣','修复 99 元包邮边界','验证抵扣后金额与运费'],
  recovery:['修复优惠券并验证订单总额','修复优惠券超额抵扣','修复 99 元包邮边界','验证抵扣后金额与运费']
}
export type Scenario=keyof typeof cases
export async function seed(path:string) {
  if(existsSync(join(path,'.git'))) return
  mkdirSync(path,{recursive:true})
  await git(path,['init','-b','main'])
  for(const [file,body] of Object.entries(base)) writeFileSync(join(path,file),body,{flag:'wx'})
  await git(path,['add','.'])
  await git(path,['commit','-m','Checkout baseline'])
}
export function addBoundaryCase(path:string,en=false) {
  appendFileSync(join(path,'coupon.test.js'),[
    '',en?"test('Coupon equals the order amount', () => {":"test('优惠券与订单金额相等', () => {",
    "  assert.equal(afterCoupon(40, 40), 0)", "})", ""
  ].join('\n'))
}
const sheet=`*{box-sizing:border-box}body{margin:0;background:#ecf2f1;color:#163a36;font:16px/1.55 "Segoe UI","Microsoft YaHei",sans-serif}
main{width:780px;margin:6vh auto;padding:28px;background:white;border:1px solid #cdded9;border-radius:22px}
header,p,footer{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{font-size:13px;letter-spacing:1px;font-weight:600;color:#23675c}
mark{padding:4px 9px;background:#dcf5e7;color:#13674c;border-radius:30px;font-size:11px}
h1{font-size:26px;margin:36px 0 22px}
p{font-size:15px;color:#435f60;margin:16px 0}
strong{font-size:27px}hr{border:0;border-bottom:1px solid #d5e4e1;margin:24px 0}
button{display:none;border:0;border-radius:10px;font:600 16px "Segoe UI","Microsoft YaHei";background:#087866;color:white;width:100%;padding:15px;margin-top:24px}
`
const page=(en:boolean)=>`<!doctype html><html lang="${en?'en':'zh-CN'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="site.css"><main>
<header>${en?'Harbor Books':'海港书店'}<mark>${en?'2 items':'共 2 件'}</mark></header>
<h1>${en?'Order summary':'确认订单'}</h1><p>${en?'Field notebook':'旅行手账'}<b>¥ 79</b></p>
<p>${en?'Sketch pad':'速写本'}<b>¥ 49</b></p><p>${en?'Coupon':'优惠券'}<b>− ¥ 20</b></p>
<hr><footer>${en?'Total':'应付金额'}<strong>¥ 108</strong></footer>
<label>${en?'Test code':'测试码'} <input id="code" autocomplete="off" maxlength="20"></label>
<button id="checkout">${en?'Checkout':'确认结算'}</button><output id="result" hidden></output></main>
<script>
const statusLine=document.querySelector('#result')
function done(){statusLine.hidden=false;statusLine.textContent='${en?'Code accepted':'测试码有效'}'}
if(sessionStorage.getItem('checked')==='1')done()
document.querySelector('#checkout').addEventListener('click',()=>{
  if(document.querySelector('#code').value==='QZ-TEST'){sessionStorage.setItem('checked','1');done()}
  else{statusLine.hidden=false;statusLine.textContent='${en?'Invalid code':'测试码无效'}'}
})
</script></html>`

export async function seedWeb(path:string){
  if(existsSync(join(path,'.git')))return
  mkdirSync(path,{recursive:true})
  await git(path,['init','-b','main'])
  for(const [name,contents] of Object.entries({'index.html':page(false),'en.html':page(true),'site.css':sheet,
    'order.test.js':"const test=require('node:test')\nconst assert=require('node:assert/strict')\ntest('total',()=>assert.equal(79+49-20,108))\n"}))
    writeFileSync(join(path,name),contents,{flag:'wx'})
  await git(path,['add','.'])
  await git(path,['commit','-m','Local page baseline'])
}

export function example(path:string, scenario:Scenario, index:number, attempt=1,en=false){
  if(scenario==='web'){
    // Older example repositories have no input. Update the candidate only.
    for(const name of ['index.html','en.html'])if(!readFileSync(join(path,name),'utf8').includes('id="code"'))
      writeFileSync(join(path,name),page(name==='en.html'))
    writeFileSync(join(path,'site.css'),sheet.replace('width:780px','width:min(780px,94%)').replace('display:none','display:block'))
    writeFileSync(join(path,'layout.test.js'),"const test=require('node:test')\nconst assert=require('node:assert/strict')\nconst css=require('node:fs').readFileSync('site.css','utf8')\ntest('viewport',()=>assert.ok(css.includes('94%')))\ntest('button',()=>assert.ok(css.includes('display:block')))\n")
    return
  }
  if(scenario==='command'){
    if(index===0 && attempt===2){
      writeFileSync(join(path,'coupon.js'),base['coupon.js'].replace('price - coupon','Math.max(0, price - coupon)'))
      return
    }
    scenario='recovery'
  }
  if(scenario==='recovery' && index===2){
    writeFileSync(join(path,'total.test.js'),[
      "import test from 'node:test'", "import assert from 'node:assert/strict'",
      "import { shipping } from './shipping.js'", "import { afterCoupon } from './coupon.js'",
      "", en?"test('Oversized coupon with free shipping', () => {":"test('大额优惠券与包邮门槛同时生效', () => {",
      "  assert.equal(afterCoupon(99, 110) + shipping(99), 0)", "})", ""
    ].join('\n'))
    return
  }
  if(scenario==='recovery'){
    scenario=index===0 && attempt===1?'failure':'checkout'
    index=index===1?0:1
    if(scenario==='failure')index=0
  }
  const coupon=scenario==='failure' || (scenario==='checkout' && index===1)
  const limit=index===1?88:99
  const file=coupon?'coupon':'shipping'
  const fn=coupon?'afterCoupon':'shipping'
  const condition=coupon?'afterCoupon(40, 60)':'shipping('+limit+')'
  if(scenario!=='failure') writeFileSync(join(path,file+'.js'),coupon?
    base['coupon.js'].replace('price - coupon','Math.max(0, price - coupon)'):
    base['shipping.js'].replace('> 99','>= '+limit))
  const title=message(cases[scenario][index+1],en)
  writeFileSync(join(path,file+'.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { "+fn+" } from './"+file+".js'\n\ntest('"+title+"', () => {\n  assert.equal("+condition+", 0)\n})\n")
}
