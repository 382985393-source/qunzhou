import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, dirname, isAbsolute } from 'node:path'

export class Problem extends Error {}
export const check: (v:unknown, reason:string) => asserts v = (v, reason) => {
  if (!v) throw new Problem(reason)
}
export function safeError(e:unknown) {
  return e instanceof Problem ? e.message : '操作未完成，请检查本地目录、权限和可用空间。'
}
export function input(value:unknown, max:number, label:string) {
  check(typeof value === 'string' && value.trim() && value.length <= max && !value.includes('\0'), '请检查'+label+'，上限 '+max+' 字。')
  return value.trim()
}
const windows = process.platform === 'win32'
const baseKeys = /^(path|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|localappdata|appdata|home|userprofile|homedrive|homepath|programfiles|programfiles\(x86\)|commonprogramfiles|processor_architecture|lang|lc_all|username|term|codex_home|claude_config_dir|https?_proxy|all_proxy|no_proxy|node_extra_ca_certs|ssl_cert_file)$/i
const minimalKeys = /^(path|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|lang|lc_all)$/i
export function environment(role:'git'|'test'|'agent') {
  const keys = role === 'agent' ? baseKeys : minimalKeys
  const env = Object.fromEntries(Object.entries(process.env).filter(([k])=> keys.test(k)))
  Object.assign(env, { NO_COLOR:'1', GIT_TERMINAL_PROMPT:'0' })
  if(process.env.npm_config_cache)env.npm_config_cache=process.env.npm_config_cache
  if (role==='git') Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:windows?'NUL':'/dev/null',
    GIT_OPTIONAL_LOCKS:'0', GIT_LFS_SKIP_SMUDGE:'1', GIT_AUTHOR_NAME:'Qunzhou',GIT_COMMITTER_NAME:'Qunzhou',
    GIT_AUTHOR_EMAIL:'workbench@example.invalid',GIT_COMMITTER_EMAIL:'workbench@example.invalid'})
  return env
}

export type Tool = { bin:string, args:string[] }
export type Engine = 'codex'|'claude'|'lab'|'git'
export function locate(name:'codex'|'claude'|'git'|'python'|'npm'|'adb'):Tool|undefined {
  const names = windows ? [name+'.exe',name+'.cmd'] : [name]
  for (const dir of (process.env.PATH||'').split(windows?';':':')) {
    const clean = dir.replace(/^"|"$/g,'')
    if (!isAbsolute(clean)) continue
    for(const n of names) {
      const file = join(clean,n)
      if (!existsSync(file)) continue
      if (!n.endsWith('.cmd')) return {bin:file,args:[]}
      // Only known npm launchers, no cmd.exe or interpolation of user input.
      const script = ({codex:'@openai/codex/bin/codex.js',claude:'@anthropic-ai/claude-code/cli.js',
        npm:'npm/bin/npm-cli.js'} as Record<string,string>)[name]
      if (!script) continue
      const entry=join(dirname(file),'node_modules',script)
      if (existsSync(entry)) return {bin:process.execPath,args:[entry]}
    }
  }
}

type ExecOptions = {cwd:string, role?:'git'|'test'|'agent', stdin?:string|Buffer, timeout?:number,
  signal?:AbortSignal, limit?:number, keepTail?:boolean, probe?:boolean, includeDiagnostics?:boolean}
export type Result = {code:number, data:Buffer, elapsed:number}
export async function execute(tool:Tool, args:string[], options: ExecOptions):Promise<Result> {
  const {cwd,signal,role='git',timeout=60_000,limit=2_000_000}=options
  check(!signal?.aborted,'已停止。')
  const start=Date.now()
  return new Promise((resolve,reject)=>{
    const env=environment(role)
    if(options.probe)Object.assign(env,{DISABLE_AUTOUPDATER:'1',DISABLE_TELEMETRY:'1',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',NO_UPDATE_NOTIFIER:'1',npm_config_offline:'true'})
    const proc=spawn(tool.bin,[...tool.args,...args],{cwd,windowsHide:true,detached:!windows,
        env,stdio:['pipe','pipe','pipe'],shell:false})
    let problem='', chunks:Buffer[]=[],size=0
    function stop(why:string) {
      if (problem) return
      problem=why
      if (!proc.pid || proc.exitCode!==null) return
      if (windows) {
        const result=spawnSync(join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),
          ['/PID',String(proc.pid),'/T','/F'],{windowsHide:true,stdio:'ignore',timeout:6000})
        if (result.status!==0) proc.kill()
      } else {
        try {process.kill(-proc.pid,'SIGKILL')} catch { proc.kill() }
      }
    }
    const cancel=()=>stop('已停止。')
    const timer=setTimeout(()=>stop('执行超时，已请求停止。'),timeout)
    signal?.addEventListener('abort',cancel,{once:true})
    const collect=(b:Buffer)=>{
      if(problem) return
      chunks.push(b); size+=b.length
      if(size>limit) {
        if(options.keepTail) {chunks=[Buffer.concat(chunks).subarray(-limit)];size=limit}
        else stop('输出过大，已暂停，请拆小任务。')
      }
    }
    proc.stdout.on('data',collect)
    if(options.includeDiagnostics)proc.stderr.on('data',collect)
    else proc.stderr.resume()
    proc.stdin.on('error',()=>{})
    proc.stdin.end(options.stdin)
    proc.on('error',()=>{problem='启动失败，请检查工具和本机权限。'})
    proc.on('close',code=>{
      clearTimeout(timer)
      signal?.removeEventListener('abort',cancel)
      if(problem) reject(new Problem(problem))
      else resolve({code:code??-1,data:Buffer.concat(chunks),elapsed:Date.now()-start})
    })
  })
}

export function agentArgs(engine:'codex'|'claude',plan=false) {
  if(engine==='codex') return ['exec','--ephemeral','--ignore-user-config','--sandbox',
    plan?'read-only':'workspace-write','-']
  return ['-p','--no-session-persistence','--restricted','--strict-mcp-config','--permission-mode',
    plan?'dontAsk':'acceptEdits','--tools',plan?'Read,Glob,Grep':'Read,Glob,Grep,Edit,Write']
}
export async function ask(engine:'codex'|'claude', cwd:string, prompt:string, signal:AbortSignal, plan=false) {
  const cli=locate(engine)
  check(cli,'本机缺少所选编程工具。')
  const r=await execute(cli,agentArgs(engine,plan),{cwd,signal,role:'agent',stdin:prompt+'\n',
    timeout:plan?150_000:1_800_000,limit:200_000,keepTail:true})
  check(r.code===0,'编程工具退出异常，请核对版本、登录和可用额度。')
  return r.data.toString('utf8').trim()
}

export type TestMode='node'|'npm'|'python'|'off'
export type Finding={file:number,line:number,assertion:boolean}
export type Report={status:'pass'|'fail'|'none', elapsed:number, count?:number, reason?:string,
  failed?:number,skipped?:number,total?:number,findings?:Finding[]}
export async function verify(cwd:string, mode:TestMode, signal:AbortSignal, files:{path:string}[]=[]):Promise<Report>{
  if(mode==='off')return {status:'none',elapsed:0}
  const tool=mode==='node'?{bin:process.execPath,args:[]}:locate(mode)
  check(tool,'未找到测试工具。')
  const args=mode==='node'?['--permission','--allow-fs-read='+cwd,'--test','--test-isolation=none','--test-reporter=tap']
    :mode==='npm'?['--offline','--no-audit','--no-fund','test']:['-I','-c',
      ['import sys, unittest',
        'class Result(unittest.TextTestResult):',
        '    passed = 0',
        '    def addSuccess(self, test):',
        '        super().addSuccess(test)',
        '        self.passed += 1',
        'suite = unittest.defaultTestLoader.discover(".")',
        'r = unittest.TextTestRunner(resultclass=Result).run(suite)',
        'print("\\n# tests", r.testsRun)',
        'print("# pass", r.passed)',
        'print("# fail", len(r.failures) + len(r.errors) + len(r.unexpectedSuccesses))',
        'print("# skipped", len(r.skipped) + len(r.expectedFailures))',
        'sys.exit(0 if r.wasSuccessful() else 1)'].join('\n')]
  const r=await execute(tool,args,{cwd,signal,role:'test',timeout:180_000,limit:200_000,keepTail:true})
  const out = r.data.toString('utf8')
  return testReport(mode,cwd,files,out,r.code,r.elapsed)
}

// Keep only counters and validated references to files already in the diff.
// Never persist TAP lines, arbitrary test titles, paths, or process output.
export function testReport(mode:TestMode,cwd:string,files:{path:string}[],out:string,code:number,elapsed:number):Report {
  const summary=new Map<string,number>()
  for(const m of out.matchAll(/^# (tests|pass|fail|skipped|cancelled|todo) (\d{1,8})\r?$/gm))summary.set(m[1],Number(m[2]))
  const node=mode==='node'
  const count=mode==='npm'?undefined:summary.get('pass')??0
  const counted=node||mode==='python'
  const failed=counted?(summary.get('fail')??0)+(summary.get('cancelled')??0):undefined
  const skipped=counted?(summary.get('skipped')??0)+(summary.get('todo')??0):undefined
  const ok=code===0 && count!==0 && !failed
  const findings:Finding[]=[]
  if(node && !ok) {
    const standard=(p:string)=>p.replaceAll('\\\\','/').replaceAll('\\','/')
    const paths=files.map(f=>standard(join(cwd,f.path)))
    for(const failure of out.split(/^\s*not ok \d+ [^\r\n]*\r?\n/m).slice(1,33)){
      const details=failure.split(/^\s*\.\.\.\r?$/m,1)[0].slice(0,4096)
      const loc=details.match(/^\s*location: ['"]([^\r\n]+):(\d{1,7}):\d+['"]\r?$/m)
      if(!loc)continue
      const file=paths.indexOf(standard(loc[1])), line=Number(loc[2])
      if(file>=0 && line>0 && findings.length<6 && !findings.some(f=>f.file===file&&f.line===line)){
        findings.push({file,line,assertion:/^\s*code: ['"]ERR_ASSERTION['"]\r?$/m.test(details)})
      }
    }
  }
  return {status:ok?'pass':'fail', elapsed,count,failed,skipped,total:counted?summary.get('tests'):undefined,findings,
    reason:ok?undefined:failed?failed+' 项未通过':code?'测试命令未通过':'未发现通过的用例'}
}
