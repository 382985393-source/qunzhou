import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { locate, execute, agentArgs, type Tool } from './process.ts'

type Name='codex'|'claude'|'git'|'npm'|'python'|'node'
type Status='ok'|'signedIn'|'signIn'|'unknown'|'incompatible'|'failed'|'missing'
type ToolCheck={name:Name,status:Status}
export const names:Name[]=['codex','claude','git','node','npm','python']

// Reduce CLI output to a closed status set. Never return account metadata.
export function loginState(name:'codex'|'claude',code:number,output:string):Status{
  if(name==='claude'){
    try{
      const result=JSON.parse(output)
      if(result.loggedIn===true&&code===0)return 'signedIn'
      if(result.loggedIn===false)return 'signIn'
    }catch{}
    return 'unknown'
  }
  if(code===0&&/\blogged in\b/i.test(output)&&!/\bnot logged in\b/i.test(output))return 'signedIn'
  if(/\bnot logged in\b/i.test(output))return 'signIn'
  return 'unknown'
}
export async function checkTools(home:string):Promise<ToolCheck[]>{
  const cwd=join(home,'tmp','tool-check')
  mkdirSync(cwd,{recursive:true})
  async function status(name:Name):Promise<Status>{
    const bin:Tool|undefined=name==='node'?{bin:process.execPath,args:[]}:locate(name)
    if(!bin)return 'missing'
    const run=(args:string[],includeDiagnostics=false)=>execute(bin,args,{
      cwd,role:name==='codex'||name==='claude'?'agent':'test',limit:180000,timeout:10000,probe:true,includeDiagnostics})
    try{
      if(name!=='codex'&&name!=='claude')return (await run(['--version'])).code===0?'ok':'failed'
      const help=await run(name==='codex'?['exec','--help']:['--help'])
      if(help.code!==0)return 'failed'
      const text=help.data.toString('utf8')
      const options=agentArgs(name,true).filter(arg=>arg.startsWith('--')||arg==='-p')
      if(!options.every(option=>text.includes(option)))return 'incompatible'
      const auth=await run(name==='codex'?['login','status']:['auth','status','--json'],name==='codex')
      return loginState(name,auth.code,auth.data.toString('utf8'))
    }catch{return 'failed'}
  }
  return Promise.all(names.map(async name=>({name,status:await status(name)})))
}
