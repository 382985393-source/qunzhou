// Only translate application text. Code, repository paths and notes are never translated.
const words:Record<string,string>={
  "验收条件最多 12 条，每条不超过 240 字。":"Use up to 12 criteria, 240 characters each.",
  "验收说明":"acceptance evidence",
  "请检查验收条件、证据和版本。":"Check the criterion, evidence and revision.",
  "请先完成当前版本的验收并检查修复任务。":"Complete acceptance checks and inspect the current revision first.",
  "读取失败，请检查连接、项目和只读权限。":"Read failed. Check the connection, project and read permissions.",
  "请输入有效的 PR 编号。":"Enter a valid PR number.",
  "仓库、分支或提交不一致，请检查 PR。":"Repository, branch or commit mismatch. Check the PR.",
  "请先检查连接设置并确认读取。":"Check connection settings and confirm the read.",
  "网页对比不可用，请检查浏览器和预览组件。":"Check your browser and preview component.",
  "网页对比失败，请检查两版的 HTML 路径和选择器。":"Preview failed. Check the HTML path and selector for both versions.",
  "修复验收发现的问题":"Fix the reported acceptance issue",
  "订单结算自动修复与复核": "Repair and review checkout automatically",
  "请确认总指挥的工具、任务上限和授权。": "Confirm the lead tool, task limit and permissions.",
  "未找到另一款审查工具。": "The other review tool is unavailable.",
  "自动修复改动了测试或项目配置，请人工检查。": "The repair changed tests or project configuration. Check it manually.",
  "改动过大，请手动审查。": "The change is too large. Review it manually.",
  "无法匹配审查文件。": "Unable to match files for review.",
  "复核结果无效，请重新复核或手动检查。": "Invalid review result. Retry or inspect the code manually.",
  "复核已中断，请手动检查。": "Review interrupted. Check manually.",
  "计划超出任务上限，未派发。": "The plan exceeds your task limit. No tasks started.",
  "请检查项目、队列和受限测试设置。": "Check the project, queue and restricted tests.",
  "用例数量减少，请人工检查。": "Fewer tests ran. Check manually.",
  "已达到本次调用上限。": "Tool call limit reached.",
  "任务组已变化，请刷新后重试。": "This group changed. Refresh and try again.",
  "已暂停本组后续派发": "Paused new work in this group",
  "已恢复本组派发": "Resumed this group",
  "请确认当前复测通过的版本。": "Confirm the current retested revision.",
  "请使用未参与所选任务的工具复核。": "Select a reviewer that did not work on the selected tasks.",
  "已安排只读复核": "Read-only review queued",
  "正在独立工作区复核": "Reviewing in a separate worktree",
  "复核未提出问题": "No issues reported",
  "复核有待确认项": "Review needs your attention",
  "复核未完成，请手动检查。": "Review incomplete. Check manually.",
  "请确认当前复核记录。": "Confirm the current review.",
  "已人工核对复核记录": "Review checked manually",
  "请确认手机控制权限。": "Confirm the mobile control permission.",
  "请先核对当前复核记录，或改选其他方案。": "Check this review first or select a different result.",
  "手机授权或项目基线已变化，请重新配对。": "The grant or base commit changed. Authorize the project again.",
  "草稿已被处理或项目不匹配，请重新打开收件箱。": "The draft was handled or its project changed. Reopen the inbox.",
  "任务或验收记录已变化，请刷新后再操作。":"Tasks or acceptance records changed. Refresh before continuing.",
  "提交内容有变化或无法核实，请先在任务台核对原任务。":"This submission changed or cannot be verified. Check the original group in Tasks first.",
  "创建分支未完成，请核对当前提交与同名分支。":"Branch creation failed. Check the current commit and branch name.",
  "同一提交标识对应不同内容，请刷新后重试。": "This request ID was used for another goal. Refresh and try again.",
  "工具检查正在进行，请稍候。": "A tool check is already running.",
  "当前结果已变，请重新打开合并审查。": "The result changed. Reopen the merged review.",
  "请选择有复核意见或复测失败的受限测试结果。": "Choose a restricted Node candidate with flagged findings or a failed retest.",
  "请选择可用的修复工具。": "Choose an available repair tool.",
  "已从合并版本新建修复任务": "Started a revision from the merged result",
  "已保留原合并版本，准备修复": "Previous merged version saved for comparison",
  "修复复核问题并补回归测试": "Resolve review findings and add regression tests",
  "修复合并后失败的测试": "Fix the failed integration tests",
  "请移除疑似密钥。": "Remove possible secrets.",
  "未知测试方式。": "Unknown test mode.",
  "请确认允许执行可信项目的测试脚本。": "Confirm that you trust this project and its test scripts.",
  "未找到项目。": "Project not found.",
  "未找到任务组。": "Task group not found.",
  "未找到任务。": "Task not found.",
  "请检查路径或分支名称。": "Check the path and branch name.",
  "网页验收示例":"Web review example",
  "修复结算页的小屏布局":"Fix checkout on small screens",
  "调整订单宽度并显示结算按钮":"Fit the order to the viewport and reveal the checkout button",
  "手机宽度无横向溢出":"No horizontal overflow on mobile",
  "结算按钮完整可见":"Checkout button is fully visible",
  "结算示例": "Checkout example",
  "请确认使用本机编程工具。": "Confirm use of local coding tools.",
  "目标": "the goal",
  "该项目暂时无法拆分。": "This project cannot be planned right now.",
  "本次派发标识": "the request ID",
  "无效的派发标识。": "Invalid request ID.",
  "正在派发，请稍候。": "Already submitting. Please wait.",
  "示例不存在。": "Example not found.",
  "示例正在准备中。": "Preparing the example.",
  "请确认使用可信本地项目及编程工具。": "Confirm the trusted local project and tools.",
  "请选择 1 至 8 个分支。": "Choose 1 to 8 branches.",
  "请刷新分支列表。": "Refresh the branch list.",
  "分支已变化，请刷新。": "A branch changed. Refresh the list.",
  "并行数可选 1 至 4。": "Choose a parallel limit of 1 to 4.",
  "基线已变动，请重新检查项目。": "The base changed. Recheck the project.",
  "请检查当前分支名称。": "Check the current branch name.",
  "已有 10 组任务，请等待。": "10 groups are active. Please wait.",
  "独立 Git 快照就绪": "Isolated Git snapshot ready",
  "快照失败，请新建任务。": "Snapshot failed. Start a new group.",
  "等待前序任务通过。": "Waiting for prerequisites.",
  "有任务未通过，已跳过自动复测": "Some tasks did not pass. Automatic retest skipped.",
  "不同方案修改了相同文件，请先对比再手动选择": "Variants changed the same files. Compare them before selecting.",
  "各项测试通过，开始自动试合并": "All checks passed. Starting a trial merge.",
  "已停止。": "Stopped.",
  "本轮未修改代码。": "No code changes in this attempt.",
  "未读取到已提交改动。": "No committed changes found.",
  "测试通过": "Tests passed",
  "未运行测试": "Tests skipped",
  "已取消。": "Cancelled.",
  "已请求停止": "Stop requested",
  "请等待本批结束或新建任务。": "Wait for this group to finish or create another group.",
  "无可用基线，请新建任务。": "Base unavailable. Create a new group.",
  "请确认重新调用工具。": "Confirm using the tool again.",
  "此版本已经变化，请刷新后再试。": "This revision changed. Refresh and try again.",
  "后续任务状态已变化，请刷新确认。": "Dependent tasks changed. Refresh and confirm again.",
  "该工具不可用。": "Tool unavailable.",
  "修改意见": "the revision notes",
  "当前有任务运行或已交付，请检查状态。": "A task is running or the group is already delivered.",
  "只可选择待审查的改动。": "Select only changes ready for review.",
  "新工作区复测": "Retesting in a clean workspace",
  "复测通过": "Retest passed",
  "请选择已复测通过且已审查的候选。": "Select a reviewed candidate that passed its retest.",
  "当前版本已变，请重新查看。": "The version changed. Review it again.",
  "请选择版本。": "Choose a version.",
  "所选代码已变化，请重新对比。": "The changes were updated. Compare again.",
  "请选择两个不同版本。": "Choose two different revisions.",
  "请刷新项目基线。": "Refresh the project base.",
  "运行中不能归档。": "Cannot archive a running group.",
  "审查意见已达上限。": "Review note limit reached.",
  "意见": "the note",
  "操作不存在。": "Unknown action.",
  "请安装 Git。": "Install Git.",
  "Git 操作未完成，请检查仓库和文件权限。": "Git could not finish. Check the repository and file permissions.",
  "本地仓库路径": "the local repository path",
  "请输入已有的本地 Git 仓库绝对路径。": "Enter an existing local Git repository's absolute path.",
  "请选择 Git 仓库根目录。": "Choose the Git repository root.",
  "该仓库还没有提交，请先提交一次。": "Make an initial commit first.",
  "仅支持常规 Git SHA-1 仓库。": "Only standard Git SHA-1 repositories are supported.",
  "无法读取基线，请确认提交仍在本机，仓库没有使用远程按需下载。": "Could not read the base. Confirm the commit is locally available and fully downloaded.",
  "工作目录已存在，未覆盖。": "Workspace already exists. No files were overwritten.",
  "创建独立工作区失败，请检查磁盘空间或文件名长度。": "Could not create a workspace. Check disk space and filename lengths.",
  "无法读取改动。": "Could not read changes.",
  "发现疑似敏感信息，已阻止展示与导出。": "Potential secret detected. Preview and export blocked.",
  "仅支持 UTF-8 文本改动。": "Only UTF-8 text changes are supported.",
  "无法读取改动清单。": "Could not read the list of changes.",
  "尚无文件变更。": "No changed files.",
  "改动超过 120 个文件，请拆分。": "More than 120 files changed. Split the task.",
  "包含受保护或异常文件名，已停止。": "Protected or unusual filename detected. Stopped.",
  "含二进制变更，请在本地单独审查。": "Review binary changes separately on the host.",
  "不接收链接或子模块变更。": "Symlink and submodule changes are unsupported.",
  "读取本地分支失败，请刷新项目。": "Could not read the branch. Refresh the project.",
  "工作区标识异常。": "Invalid workspace marker.",
  "工作区绑定已改变。": "Workspace binding changed.",
  "请选择改动。": "Select changes first.",
  "合并冲突，请查看重叠文件，修改分工或只选一份改动。": "Merge conflict. Review the overlapping files or pick one version.",
  "原仓库基线已变动，请基于新提交重新运行。": "The base changed. Rerun against the latest commit.",
  "分支名称无效。": "Invalid branch name.",
  "目标分支已存在。": "Target branch already exists.",
  "读取候选提交失败，未切换分支。": "Could not read candidate. Current branch unchanged.",
  "同名分支已存在，未覆盖。": "Branch already exists. Nothing overwritten.",
  "操作未完成，请检查本地目录、权限和可用空间。": "Could not finish. Check the folder, permissions and disk space.",
  "执行超时，已请求停止。": "Timed out. Stop requested.",
  "输出过大，已暂停，请拆小任务。": "Output too large. Split the task.",
  "启动失败，请检查工具和本机权限。": "Could not start. Check the tool and local permissions.",
  "本机缺少所选编程工具。": "Selected coding tool not found.",
  "编程工具退出异常，请核对版本、登录和可用额度。": "The tool stopped unexpectedly. Check its version, sign-in and available quota.",
  "未找到测试工具。": "Test runner not found.",
  "测试命令未通过": "Test command failed",
  "未发现通过的用例": "No passing tests found",
  "请求格式不支持。": "Unsupported request format.",
  "请求过大。": "Request too large.",
  "请检查请求。": "Check the request.",
  "请求来源无效。": "Invalid request origin.",
  "页面不存在。": "Page not found.",
  "请求被拒绝。": "Request denied.",
  "仍有进行中或排队的任务，请先等待或停止。": "Tasks are running or queued. Wait or stop them first.",
  "无法启动手机端口。": "Could not start the mobile port.",
  "请使用 HTTPS 来源。": "Use an HTTPS origin.",
  "无法启动，请检查本地端口和数据目录。": "Could not start. Check the local port and data directory.",
  "启动失败，请检查 Node.js 版本与端口。": "Could not start. Check Node.js and the port.",
  "请选择编程工具。": "Choose a coding tool.",
  "请检查工具并确认远程派发。": "Check the tool and confirm remote access.",
  "请先连接 Slack 并授权。": "Connect and authorize Slack first.",
  "无效操作。": "Invalid action.",
  "配对链接已过期或已使用。": "Pairing link expired or already used.",
  "手机授权已失效。": "Mobile access expired.",
  "任务": "the task",
  "提交标识": "the submission ID",
  "提交标识不正确。": "Invalid submission ID.",
  "手机": "Mobile",
  "当前项目不可用。": "Project unavailable.",
  "手机端不支持此操作。": "Action unavailable on mobile.",
  "本次派发授权已用完。": "This authorization has no runs left.",
  "收件箱已满。": "Inbox full.",
  "已取消中断前的自动复测，请手动选择结果。": "Automatic retest cancelled after interruption. Select changes manually.",
  "上次运行中断，未自动重试。": "Interrupted. No automatic retry.",
  "创建分支时中断，请先在原仓库核对。": "Branch creation interrupted. Check the repository first.",
  "不能在当前任务组返工。": "Cannot revise this task group.",
  "请先处理未完成的前序任务。": "Resolve incomplete prerequisites first.",
  "后续任务已使用此版本，请新建任务组。": "A subsequent task already uses this version. Start a new group.",
  "每批可派发 1 至 8 项任务。": "Assign 1 to 8 tasks per group.",
  "请选择有效工具。": "Choose an available tool.",
  "子任务": "the subtask",
  "请移除任务中的疑似密钥。": "Remove possible secrets from the task.",
  "依赖只能指向前面的任务，且不能重复。": "Dependencies must be distinct earlier tasks.",
  "请先安装所选编程工具。": "Install the selected coding tool.",
  "未获得有效的任务清单，请改用手动拆分。": "The plan was invalid. Split the task manually.",
  "未获得有效的任务清单。": "Invalid plan.",
  "修复订单结算的两个边界问题": "Fix two checkout edge cases",
  "满 99 元免运费，补临界值测试": "Test free shipping at exactly 99",
  "抵扣后金额不为负，补超额券测试": "Prevent negative totals after coupons",
  "比较两种免运费方案": "Compare two free-shipping rules",
  "将包邮门槛调整为 88 元并补测试": "Set the free-shipping threshold to 88 and add tests",
  "检查优惠券回归用例": "Check coupon regression coverage",
  "复现大额优惠券导致负金额": "Reproduce negative totals on oversized coupons",
  "修复优惠券并验证订单总额": "Fix coupon deductions and verify the order total",
  "修复优惠券超额抵扣": "Fix excessive coupon deductions",
  "修复 99 元包邮边界": "Fix the free-shipping boundary at 99",
  "验证抵扣后金额与运费": "Check the final price and shipping fee"
}

export function message(s:string,en:boolean):string{
  if(!s)return ''
  const choose=(value:string)=>en?value:s
  if(Object.hasOwn(words,s))return choose(words[s])
  let m
  if((m=s.match(/^请检查(.{1,30})，上限 (\d+) 字。$/))&&Object.hasOwn(words,m[1]))return choose('Check '+words[m[1]]+', up to '+m[2]+' characters.')
  if((m=s.match(/^(\d+) 项未通过$/)))return choose(m[1]+' failed')
  if((m=s.match(/^已锁定基线 ([0-9a-f]{8})$/)))return choose('Base locked at '+m[1])
  if((m=s.match(/^任务 (\d+) 已安排一次自动修复$/)))return choose('Task '+m[1]+' queued for one repair')
  if((m=s.match(/^任务 (\d+) 被依赖阻塞$/)))return choose('Task '+m[1]+' blocked by a prerequisite')
  if((m=s.match(/^任务 (\d+) 开始 · 第 (\d+) 版$/)))return choose('Task '+m[1]+' started · v'+m[2])
  if((m=s.match(/^任务 (\d+) 已收集 (\d+) 个文件$/)))return choose('Task '+m[1]+' · files captured '+m[2])
  if((m=s.match(/^任务 (\d+) 重新排队(?:，等待续跑 (\d+) 项)?$/)))return choose('Task '+m[1]+' requeued'+(m[2]?', queued dependents '+m[2]:''))
  if((m=s.match(/^试合并任务 ([0-9、]+)$/)))return choose('Trial merge for tasks '+m[1].replaceAll('、',', '))
  if((m=s.match(/^已创建本地分支 (qunzhou\/[a-f0-9]{10})$/)))return choose('Created local branch '+m[1])
  if((m=s.match(/^已记录任务 (\d+) 的审查意见$/)))return choose('Saved note for task '+m[1])
  if((m=s.match(/^(任务 (\d+)|候选) · (.{1,200})$/))){
    const label=en?(m[2]?'Task '+m[2]:'Candidate'):m[1]
    return label+' · '+message(m[3],en)
  }
  return en?'Action unavailable. Check the local service.':'操作未完成，请检查本机服务。'
}

export function present(op:string,data:any,en:boolean){
  if(!data || typeof data!=='object')return data
  if(op==='project'&&data.lab&&en)return {...data,name:words[data.name]||words['结算示例']}
  if(op!=='view'||!data.batches)return data
  const view=structuredClone(data)
  if(en && view.lab)view.name=words[view.name]||words['结算示例']
  if(en)for(const p of view.projects||[])if(p.lab)p.name=words[p.name]||words['结算示例']
  if(en)for(const d of view.drafts||[])d.text=d.text.replace(/^\[手机\] /,'[Mobile] ')
  function result(r:any){
    if(!r)return
    if(r.message)r.message=message(r.message,en)
    if(r.report?.reason)r.report.reason=message(r.report.reason,en)
  }
  for (const b of view.batches){
    if(en&&b.scenario==='web'&&b.criteria)b.criteria=b.criteria.map((line:string)=>words[line]||line)
    if(en&&b.scenario)b.goal=words[b.goal]||b.goal
    if(en&&b.tasks[0]?.engine==='git')b.goal=b.goal.replace(/^审查本地分支 · /,'Local branch review · ')
    for(const t of b.tasks){
      if(en&&t.engine==='lab')t.text=words[t.text]||t.text
      delete t.feedback
      result(t)
      t.history?.forEach(result)
    }
    result(b.candidate)
    result(b.candidate?.review)
    for(const i of b.flow?.issues||[])if(i.retryBarrier)i.retryBarrier=message(i.retryBarrier,en)
    for(const e of b.events||[])e.msg=message(e.msg,en)
  }
  return view
}
