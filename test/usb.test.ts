import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtempSync} from 'node:fs'
import {UsbBridge} from '../src/usb.ts'
import {serve} from '../src/server.ts'
import {testDirectory} from './support.ts'
import {seed} from '../src/lab.ts'

const link='http://127.0.0.1:41200/#'+'a'.repeat(43)
function fake(){
  const state={serial:'SAMPLE',target:'',source:'',input:'',locked:false,launch:true,removed:0,commands:[] as string[]}
  const bridge=new UsbBridge(async(args,input)=>{
    state.commands.push(args.join(' '))
    if(args[0]==='-d')return state.serial
    assert.equal(args[0],'-s')
    assert.equal(args[1],state.serial)
    if(args[2]==='get-state')return 'device'
    if(args[2]==='shell'){
      if(input?.startsWith('dumpsys'))return 'isStatusBarKeyguard='+state.locked
      state.input=input||''
      return state.launch?'Status: ok\nComplete':'unable to launch'
    }
    if(args[3]==='--list')return state.target?'UsbFfs '+state.source+' '+state.target:''
    if(args[3]==='--no-rebind'){
      assert.ok(!state.target)
      state.source=args[4]
      state.target=args[5]
      return ''
    }
    assert.equal(args[3],'--remove')
    assert.equal(args[4],state.source)
    state.target=''
    state.removed++
    return ''
  })
  return {state,bridge}
}

test('USB limits transport and link, preserves other mappings, discards a failed launch',async()=>{
  const {bridge,state}=fake()
  for(const invalid of [link.replace('127.0.0.1','example.invalid'),link+';echo',link.replace('http:','https:')])
    await assert.rejects(bridge.connect(invalid,'x'))
  assert.deepEqual(state.commands,[])
  state.serial='network:123'
  await assert.rejects(bridge.connect(link,'x'))
  state.serial='SAMPLE'
  state.locked=true
  await assert.rejects(bridge.connect(link,'x'),/解锁/)
  assert.equal(state.target,'')
  state.locked=false
  state.target='tcp:12345';state.source='tcp:41200'
  await assert.rejects(bridge.connect(link,'x'),/占用/)
  assert.equal(state.removed,0)
  state.target=''
  state.launch=false
  await assert.rejects(bridge.connect(link,'x'),/默认浏览器/)
  assert.equal(state.target,'')
  assert.equal(state.removed,1)
  state.launch=true
  await bridge.connect(link,'x')
  assert.ok(!state.commands.join('').includes('a'.repeat(43)))
  assert.equal(bridge.state('x'),'connected')
  assert.equal(bridge.state('y'),'cleanup')
  state.serial='OTHER'
  await assert.rejects(bridge.release(),/接回原手机/)
  assert.equal(state.removed,1)
  state.serial='SAMPLE'
  state.target='tcp:22222'
  await bridge.release()
  assert.equal(state.target,'tcp:22222')
  assert.equal(bridge.state(),'idle')
})

test('USB API binds only the chosen project, no elevated grant, session or QR in the desktop response',async t=>{
  const {bridge,state}=fake()
  const home=()=>mkdtempSync(join(testDirectory(),'usb-'))
  const app=await serve(home(),0,0,false,undefined,bridge)
  t.after(()=>app.close())
  const dir=home();await seed(dir)
  const p=await app.w.add(dir)
  const post=(op:string,body:any)=>fetch(app.origin+'/api/'+op,{method:'POST',headers:{
    Origin:app.origin,'X-Qunzhou':'1','X-QZ-Lang':'en','Content-Type':'application/json'},body:JSON.stringify(body)})
  const req={project:p.id,direct:true,control:true,revise:true,confirm:true,previous:null}
  assert.equal((await post('usb',{...req,confirm:false})).status,400)
  assert.deepEqual(await (await post('usb',req)).json(),{opened:true})
  assert.ok(state.input.includes('/?lang=en#'))
  const code=app.inbox.pairing!.code
  const paired=app.inbox.exchange(code)
  const view=await (await post('view',{})).json()
  assert.equal(view.links.usb,'connected')
  assert.equal(view.links.phone.project,p.id)
  assert.equal(view.links.phone.remaining,0)
  assert.equal(view.links.phone.control,false)
  assert.equal(view.links.phone.revise,false)
  assert.ok(![code,paired.session,state.serial].some(v=>JSON.stringify(view).includes(v)))
  assert.equal((await post('usb',req)).status,400)
  assert.equal((await post('unlink',{previous:'stale'})).status,400)
  assert.equal(state.removed,0)
  assert.equal((await post('unlink',{previous:view.links.phone.ref})).status,200)
  assert.equal(state.removed,1)
  await assert.rejects(app.inbox.mobile('view',{},paired.session))
  state.launch=false
  const failed=await post('usb',req)
  assert.equal(failed.status,400)
  assert.match((await failed.json()).error,/default browser/)
  assert.equal(app.inbox.summary().phone,null)
  state.launch=true
  assert.equal((await post('usb',req)).status,200)
  await app.close()
  assert.equal(state.removed,3)
})
