import { check } from './process.ts'
import { sensitive } from './git.ts'
import type { Interaction, Outcome, Preview, WebStep } from './store.ts'

export function interaction(value:unknown,button:string):Interaction|undefined{
  if(value===undefined)return
  const invalid='请确认脚本权限，并检查控件和结果选择器。'
  check(value&&typeof value==='object',invalid)
  const options=value as Record<string,unknown>
  const valid=(v:unknown):v is string=>typeof v==='string'&&v.length<=150&&!/[\r\n\0]/.test(v)&&!sensitive(v)
  function step(input:unknown):WebStep{
    check(input&&typeof input==='object',invalid)
    const {field,result,expected,reload,value='test',page=''}=input as Record<string,unknown>
    check(valid(field)&&valid(result)&&result.trim()&&valid(expected)&&typeof reload==='boolean'&&
      (value==='test'||value==='invalid'||value==='empty')&&valid(page)&&(!page||
        /^[^?#:]+[.]html?$/i.test(page)&&page.split('/').every(s=>s&&s[0]!=='.'&&!s.includes('\\'))),invalid)
    return {field:field.trim(),result:result.trim(),expected:expected.trim(),reload,value,page:page.trim()}
  }
  const extra=options.more??[]
  check(options.confirm===true&&valid(button)&&button.trim()&&Array.isArray(extra)&&extra.length<=4,invalid)
  return {...step(options),more:extra.map(x=>{
    check(x&&valid(x.button)&&x.button.trim(),invalid)
    return {...step(x),button:x.button.trim()}
  })}
}
export function passedInteraction(p:Preview){
  const n=1+(p.interaction?.more?.length??0)
  return !!p.interaction&&p.frames.length===4&&[1,3].every(i=>{
    const f=p.frames[i]
    return f.outcome==='pass'&&!f.missing&&(n===1&&!f.steps||f.steps?.length===n&&f.steps.every(x=>x==='pass'))
  })
}

// Only fixed keyboard actions on one visible control. No custom code from
// form fields, arbitrary URLs, credentials, or host input devices.
export async function exercise(page:any,button:string,flow:WebStep,allow:(page:string)=>string):Promise<Outcome>{
  const single=async(selector:string)=>{
    const handle=await page.evaluateHandle(`(()=>{
      const matches=document.querySelectorAll(${JSON.stringify(selector)})
      if(matches.length!==1)return null
      const el=matches[0],r=el.getBoundingClientRect()
      if(!el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||el.matches(':disabled')||
        !r.width||!r.height||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||
        !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))return null
      return el
    })()`)
    return handle.asElement()
  }
  const outcome=`(()=>{
    const matches=document.querySelectorAll(${JSON.stringify(flow.result)})
    if(matches.length!==1)return false
    const el=matches[0],r=el.getBoundingClientRect()
    return !!(r.width&&r.height&&el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&
      r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&
      (el.innerText||'').includes(${JSON.stringify(flow.expected)}))
  })()`
  let phase:Outcome='field'
  try{
    if(flow.field){
      const input=await single(flow.field)
      if(!input||!await input.evaluate((e:HTMLElement)=>e.matches('textarea,input:not([type]),input[type=text],input[type=search]')))return phase
      await input.fill(flow.value==='empty'?'':flow.value==='invalid'?'QZ-INVALID':'QZ-TEST',{timeout:1500})
    }
    phase='control'
    const target=await single(button)
    if(!target)return phase
    const next=allow(flow.page||'')
    const here=()=>page.url().split('#')[0]
    if(here()===next&&await page.evaluate(outcome))return 'unchanged'
    const moving=here()!==next
    await target.press('Enter',{timeout:3500})
    phase='navigation'
    if(moving)await page.waitForURL((url:URL)=>url.href.split('#')[0]===next,{timeout:3800,waitUntil:'load'})
    if(here()!==next)return phase
    phase='result'
    await page.waitForFunction(outcome,undefined,{timeout:2200})
    if(flow.reload){
      phase='reload'
      await page.reload({waitUntil:'load',timeout:4000})
      await page.waitForFunction(outcome,undefined,{timeout:2200})
    }
    return here()===next?'pass':'navigation'
  }catch{return phase}
}
