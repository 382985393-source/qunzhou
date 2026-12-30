import { check, execute, locate } from './process.ts'
import { basename } from 'node:path'

type Run=(args:string[],input?:string)=>Promise<string>
type Binding={serial:string,endpoint:string,ref:string}
const unavailable='请仅连接一台已授权的 USB 安卓手机。'
const cleanup='USB 转发清理未确认，请接回原手机再重试。'
const launch='未能在手机上打开群舟，请检查默认浏览器。'

export function adbRunner(home:string):Run{
  return async (args,input)=>{
    const tool=locate('adb')
    check(tool&&!tool.args.length&&/^adb(\.exe)?$/i.test(basename(tool.bin)),'未找到 ADB，请安装 Android 平台工具并重启群舟。')
    const result=await execute(tool,args,{cwd:home,role:'test',stdin:input,timeout:8000,limit:20000})
    check(result.code===0,unavailable)
    return result.data.toString('utf8').trim()
  }
}

function mapping(list:string,port:string){
  return list.split(/\r?\n/).map(s=>s.trim().split(/\s+/)).find(a=>a.at(-2)===port)?.at(-1)
}

// The device identifier stays in memory. Never use a device, command, URL or
// port supplied by an HTTP client. Only the one physical USB transport qualifies.
export class UsbBridge {
  run:Run
  private binding?:Binding
  private cleaning?:Promise<void>
  constructor(run:Run){this.run=run}
  state(ref?:string){
    return !this.binding?'idle':this.binding.ref===ref?'connected':'cleanup'
  }
  async device(){
    const serial=await this.run(['-d','get-serialno'])
    check(/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(serial)&&serial!=='unknown'&&!serial.startsWith('emulator-'),unavailable)
    check(await this.run(['-s',serial,'get-state'])==='device',unavailable)
    return serial
  }
  async connect(link:string,ref:string){
    check(!this.binding&&!this.cleaning,cleanup)
    check(/^http:\/\/127\.0\.0\.1:\d{1,5}\/(?:\?lang=en)?#[\w-]{43}$/.test(link),'USB 连接仅支持本机手机端口。')
    const serial=await this.device()
    const locked=await this.run(['-s',serial,'shell','-T'],
      "dumpsys window policy | grep -m 1 -o 'isStatusBarKeyguard=[a-z]*' || true\n")
    check(!locked.includes('isStatusBarKeyguard=true'),'请解锁手机后重新连接 USB。')
    const endpoint='tcp:'+new URL(link).port
    const run=(...args:string[])=>this.run(['-s',serial,...args])
    check(!mapping(await run('reverse','--list'),endpoint),'手机端口已被占用，请保留原转发并检查连接。')
    // Never replace or claim an existing reverse rule.
    await run('reverse','--no-rebind',endpoint,endpoint)
    this.binding={serial,endpoint,ref}
    try{
      check(mapping(await run('reverse','--list'),endpoint)===endpoint,launch)
      // Pass the short-lived link over stdin, not the host process command line.
      const result=await this.run(['-s',serial,'shell','-T'],
        "am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '"+link+"'\n")
      check(/^Status:\s*ok\s*$/mi.test(result),launch)
    }catch{
      await this.release()
      check(false,launch)
    }
  }
  async release(){
    if(this.cleaning)return this.cleaning
    if(!this.binding)return
    const saved=this.binding
    const {serial,endpoint}=saved
    const run=(...args:string[])=>this.run(['-s',serial,'reverse',...args])
    this.cleaning=(async()=>{
      try{
        check(await this.device()===serial,cleanup)
        if(mapping(await run('--list'),endpoint)===endpoint){
          await run('--remove',endpoint)
          check(mapping(await run('--list'),endpoint)!==endpoint,cleanup)
        }
        if(this.binding===saved)this.binding=undefined
      }catch{check(false,cleanup)}
    })()
    try{await this.cleaning}finally{this.cleaning=undefined}
  }
}
