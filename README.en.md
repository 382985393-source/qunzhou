# Qunzhou · 群舟

[简体中文](README.md) · [Release notes](CHANGELOG.en.md) · 0.5.2 prerelease · [Community License 1.0](LICENSE)

Qunzhou is a local multi-agent coding workbench. Run Codex CLI and Claude Code in separate Git worktrees or import committed local branches. Review changes, locate failed tests and compare revisions. Retest selected changes in a fresh worktree before creating a local branch.

## License and attribution

**v0.5.2 · Source available** · [Community License 1.0](LICENSE) · [Attribution and prior MIT notice](NOTICE.md)

Personal use, learning, modification, internal business use and free sharing are free of charge. Paid resale, rebranding for sale, bundling with a paid product and paid SaaS require a separate written commercial license. Optional official services may cost extra. Use this repository’s Issues to request a private contact channel. Do not post sensitive information.

See Connections and the mobile review footer for attribution. Modified versions must retain the original name, visible copyright credit, license and notices, describe changes and be labeled unofficial. Do not impersonate the project or misuse its name or logo. Prior MIT grants and third-party terms remain unchanged.

## Start

On Windows, use Node.js 24.10 or newer and Git 2.51. Extract the source to a writable folder on a non-system drive. There are no npm runtime dependencies. Open `start-en.cmd` for English, `start-zh.cmd` or `start.cmd` for Chinese. You can also run `npm start` from the project folder.

The [English](http://127.0.0.1:18766/?lang=en) and [Chinese](http://127.0.0.1:18766/?lang=zh) pages share one service and task history. Save notes before switching. User input, code and filenames retain their original language. Closing the tab leaves the service running. Wait for tasks to finish or stop them, then use the shutdown control under **Connections**. For a server without a browser window, run `node --disable-warning=ExperimentalWarning src/server.ts`.

## Decide what needs attention

1. Open **Needs my input** and filter by project. Failed tasks show affected work and what can resume. Active and paused groups appear separately. Only matching, mutual revision links in one project and at the same commit fold into one chain. All tasks stay in history. Check any broken links.
2. Choose **Check project** to inspect the commit, tools, common test entry points and declared dependencies. This reads committed files without running tests or installing packages. **Remember test mode** saves the project preference. AI lead uses restricted Node tests.
3. Choose **Use goal lines** to populate editable acceptance criteria. Use up to 12 lines of 240 characters each. Include typical, boundary and failure cases. Criteria accompany planning, execution and review.
4. Open **Acceptance** on the merged candidate. Choose test evidence, page evidence, a manual pass or a failure, record an observation and save each row. Test evidence requires a passing retest with counted passes. Page evidence requires a comparison for this revision. Verify relevance yourself. Missing or failed criteria block branch creation. Check again after reintegration or a revision.
5. The report includes observations, page checks, the latest remote status and tool launch attempts with cumulative time for this group. Concurrent durations add up. Attempts do not measure cost. Check text and paths before sharing.

### Lost responses and multiple tabs

- If the dispatch reply is lost, Qunzhou checks the local receipt once against the original input. This lookup cannot start a tool. If the outcome remains uncertain, check **Tasks** before resubmitting, especially during planning. Opening a new form generates a new request ID.
- Editing an outcome or observation marks it **Unsaved**. Changes survive switching views within the page. Save or discard them before delivery, report export or candidate replacement. Unsaved text lives in the current page’s memory. Save before reloading, switching language or closing the page. Other windows see saved records only.
- Changes in another tab can invalidate older actions. Copy any unsaved text you need before discarding stale edits, then review the current version. Reports are checked again before export. Reload tabs left open across an upgrade.

### Try web review

On **Tasks**, select **Web review**. After three tests pass, choose **Compare pages**. The 390 px baseline should overflow horizontally and hide checkout. The candidate should fit and show the button. Verify both criteria before creating an example branch.

- Page comparison needs Chrome or Edge and a trusted local copy of `playwright-core` (tested with 1.57.0). Use an install resolvable by the project, set `QZ_PREVIEW_LIB` to the absolute package directory, or put that path on one line in `preview.local` beside the launchers. Set `QZ_PREVIEW_BROWSER` to select an executable by absolute path. The optional component is supplied separately. Other features work without it.
- Enter an HTML path relative to the repository that exists in both commits. A CSS selector is optional. Isolated browser contexts read static Git files with scripts and external resources blocked. Images cover the initial 1366 × 850 and 390 × 844 viewports. The first matching element is checked for visibility and bounds. Check missing assets, occlusion, dynamic pages, sign-in and interactions separately.
- After resolving review findings in a restricted Node project, select a point on a candidate image, describe the change and confirm the revision. The coding tool receives coordinates and text. Images stay under `proofs` in local data. Recapturing clears earlier page evidence and keeps prior files on disk. Code review remains available if capture fails.

## Check local tools

Open **Connections** and select **Run check**. Qunzhou checks that Git, Node.js, npm and Python start, then checks required CLI options and sign-in status for Codex CLI and Claude Code. The check sends no coding tasks. If prompted, sign in from a terminal and repeat the check. Verify an unknown status in the terminal. A successful sign-in does not guarantee quota or task execution.

## Start with one goal

On **Tasks**, choose **Run example** under **AI lead**. A local script runs three dependent assignments, keeps the passing shipping result, repairs one coupon assertion failure and passes four tests in the merged worktree. The sample review flags missing coverage when the coupon equals the order amount. Open the finding to inspect the line. Choose **Fix and recheck**. The new group adds the missing test and should pass five tests. Return via **Original candidate** or compare the revisions.

For your projects, open a flagged candidate, select a different tool and confirm. Qunzhou starts a new group from the exact candidate with issue types, files, line numbers and your optional instructions. It runs one fix. If restricted Node tests and the merged retest pass, the original reviewer checks the new candidate once in read-only mode. A failed merged retest alone also allows one fix without rerunning every task. Each new repair group requires confirmation and may use your subscription. The previous record stays available. To accept a finding after manual inspection, choose **Mark checked**. Creating a branch still needs a separate confirmation.

For a trusted repository, choose **Start with a goal**. Load the project, enter your goal, select Codex CLI or Claude Code and set the task and parallel limits. Confirm to plan read-only and dispatch automatically. Excessive task counts, invalid dependencies or a changed base stop dispatch. To edit a plan first, choose **Manual setup** and **AI plan**.

- **Call limit** includes one planning call and up to 1–8 task calls. Optional repairs add at most one per task. Optional review adds one. With two tasks and both options on, the limit is six tool launches. Each may use several model requests. This does not cap monetary cost. Manual revisions and manual reviews require separate confirmation.
- **Automatic repair** is off by default. A first attempt must fail a restricted Node assertion at a matching changed file. A new worktree starts from that revision and preserves its history. Changes to recognized tests, package manifests or lockfiles, or a drop in test count, stop automatic integration. Check test quality yourself. Tool errors, stops and restarts never automatically replay a job.
- **Cross-review** is off by default. After an automatic merge passes its retest, the other tool reviews the goal and candidate changes read-only in a separate worktree. Overlap between independent results requires manual selection. In a merged review you can also request a tool that did not work on the selected tasks. Only recognized problem types and matching locations are retained. A diff over 60,000 characters, incomplete review or flagged issue requires another review or a manual decision. A clear review cannot guarantee correctness.
- **Pause group** holds new work in the group. Active steps continue. Resuming a group leaves a global pause in place. **Stop all** cancels active and queued steps in this group.

## Try a recovery

1. On **Tasks**, select **Recovery**. The first coupon test fails, the second task passes its shipping tests and the third waits for both.
2. Select task 01. In **Tests**, open the reported file and line to inspect the change. Select **Revise**, keep the two example checkboxes selected, then choose **Run example fix**.
3. Compare v2 and v1. Task 02 keeps its result. Task 03 runs after the fix passes. The final retest should show four passing tests. Download the patch and report from the merged review.
4. To try competing approaches, start **Merge conflict**, open **Compare** and pick one result. **Checkout** and **Failed test** offer two other examples.

All six examples use local scripts and consume no model credits. Git operations, tests and branch creation run in the example repository. Filter groups by status or search by project, task or tool.

## Review existing work

On **New task**, enter the absolute path to a trusted local Git repository. Load the project and choose branch review. The picker shows up to 200 recent local branches that include the current HEAD plus additional commits. This also works with commits made by another IDE or an Orca workspace in the same repository. Import captures the selected tree without carrying over its commit history. Refresh the project base after HEAD changes.

## Use your subscription

1. Install and sign into the tools separately. Check `codex exec --help` or `claude --help`. Detection only confirms a launcher is present. Windows supports executables and standard npm launchers. Qunzhou does not ask for keys or check quota.
2. Choose a trusted repository with a commit. Tasks start from that commit. Uncommitted edits, untracked files and local dependencies stay in the original checkout. Dependencies are not installed automatically.
3. Enter the goal. Split by line, add assignments manually, compare alternatives or confirm a read-only AI planning call. Edit the plan and choose tools and prerequisites. Use 1–8 tasks per group, with a concurrency limit of 1–4. Up to four execution slots are shared globally. Pausing the queue lets active tasks finish.
4. Select the test mode and confirm dispatch. Tools receive task and project context and may use your subscription. Codex CLI must support `--ignore-user-config`, `--ephemeral` and workspace-write sandboxing. Claude Code must support `--restricted`, `--strict-mcp-config`, `--permission-mode acceptEdits` and the specified file tools. There is no unrestricted fallback.
5. Select a changed line to add a note. Save it or request a revision. A revision may use another tool. Confirm which blocked dependents should resume after all prerequisites pass. Unrelated completed tasks keep their results. If later work already used that revision, start a new group. Prior patches remain available. Stopped or interrupted work is never replayed automatically.
6. Select the desired results. Dependent work already includes its prerequisites. Git comparisons distinguish files inherited unchanged from a common task from files edited independently. Resolve competing alternatives by picking one. Git conflicts block the candidate. After changing a selection, merge and test again. After review and confirmation, Qunzhou creates a new local `qunzhou/…` branch. The original checkout stays in place. Nothing is pushed or merged into the main branch. A changed base blocks delivery. Check any downloaded patch with `git apply --check <file>` before applying it.

### Integration and comparison

- For multiple tasks with restricted Node tests, opt into automatic trial merge and retest. If a task fails or independent results change the same file, choose manually. The automatic step stops at a candidate. Creating a branch needs confirmation.
- Compare two tasks or two revisions of the same task side by side. Only current reviewable work can be selected. The preview shows up to 3,500 lines and 4,000 characters per line. Use the patch and worktree for complete changes.
- Restricted Node tests can report passed, failed and skipped counts. A location is shown only for a matching changed file. It may identify the test definition. Inspect the underlying cause before revising.

## Tests and boundaries

| Mode | Behavior |
| --- | --- |
| Restricted Node.js | Uses the built-in test runner with read access to the test worktree. Requires a successful exit and at least one passing test. Child processes or writes can fail. |
| npm test | Runs the repository script in offline mode. Uses the exit code only. |
| Python unittest | Runs isolated discovery, counts passes, failures and skips separately and rejects empty or fully skipped suites. |
| Diff only | Enables review and patch download. Blocks branch creation. |

- Use trusted projects and tests. Worktrees separate file changes. They do not sandbox untrusted code. npm and Python scripts run with user permissions and could write files or use the network. The Node permission model also has limits.
- Use regular SHA-1 Git repositories with UTF-8 text changes, up to 120 files and about 4 MB of diff. No submodule setup, LFS download or dependency installation. Binary changes, links, protected paths and suspected secrets can block collection. Scanning can miss secrets. Isolate or sanitize sensitive projects first.
- Errors use controlled messages. Raw process output stays out of the UI. Time limits are 3 minutes for tests, 150 seconds for planning and 30 minutes per coding task. Check test coverage and business behavior separately.
- State and worktrees default to `.working` under the application. Set `QZ_HOME` or store a single absolute UTF-8 path in `qunzhou.local` in the application directory. The environment takes precedence. Use a non-system drive. Data on C is blocked. Stop the older service and back up its data before upgrading. An existing non-system folder can be reused. Choosing a new path does not import history. When changing drives, update the example path and Git worktree pointers too.
- SQLite uses the experimental built-in Node module. Keep task text, notes, changes and copies private. Archive only changes visibility. It does not free disk space. Only one instance can use each data folder. Check for a running service if it is in use. Keep the folder out of public repositories.
- The desktop service trusts local users and processes. It checks Host, Origin, JSON and a custom request header. Keep the desktop port on loopback. Never proxy it to the network or share the runtime folder.

## Mobile and Slack

**Mobile review** — Under **Connections**, choose one project and generate a one-time link. Pairing starts a separate listener at `127.0.0.1:18767`. Use an existing trusted tunnel from the same loopback port on your phone to the desktop mobile port. Alternatively, use a controlled HTTPS proxy to the mobile port only. Preserve the original Host and set `QZ_PHONE_ORIGIN` to the HTTPS origin without a trailing slash. Qunzhou does not set up tunnels, firewall rules or certificates. Keep links and sessions private. A link is valid once for five minutes and grants one device access for one hour. The phone can read tasks and patches for one project, add notes and send drafts. It cannot create branches. Revocation blocks future access and cannot retract content already viewed.

**Mobile controls** — Disabled by default. A separately confirmed grant lets the paired phone pause new work, resume or stop active groups within one project. Direct dispatch is a separate permission. Resuming authorized work may use your subscription. A phone cannot accept reviews or create branches. Refresh for current status. Stale commands are rejected. Replacement or revocation ends further access for the previous session.

**Slack** — Optionally enable [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/) on your app, use an app token with `connections:write`, subscribe to `app_mention` with `app_mentions:read` and add the app to the intended channel. Provide the following through the service environment only. Keep the values out of source, screenshots, command history and shared documents.

| Variable | Purpose |
| --- | --- |
| `QZ_SLACK_TOKEN` | App token |
| `QZ_SLACK_TEAM` | Allowed workspace ID |
| `QZ_SLACK_CHANNEL` | Allowed channel ID |
| `QZ_SLACK_USER` | Allowed member ID |

Slack stays off without configuration. Only mentions from the allowed identity are accepted. The latest 2,000 intake identifiers are used for deduplication. Qunzhou does not send messages or return code to Slack. Review drafts in the desktop inbox.

Both channels default to drafts. New phone drafts are linked to the paired project. Check it before dispatch. Select a project manually for unbound legacy drafts. Refreshing the list within the phone page preserves unsent goals and notes. Separately confirmed direct dispatch allows one project and tool, up to five single tasks with restricted Node tests in an hour. Revoke future access and manage existing tasks on the desktop. A restart clears temporary grants.

## Mobile handoff, Feishu and GitHub

**Send to AI lead** sends the goal to the paired project's desktop inbox. Confirm the task limit and execution on the desktop. Refresh the phone to see progress and the merged diff. This path cannot start a run directly or approve criteria.

Feishu and GitHub default to off. Supply settings in the service environment before launch. Use the absolute path of an existing project in Qunzhou. Each connector binds to one non-example project. Only a confirmed manual read contacts the service. Use minimal read permissions. Keep credentials out of repositories, drafts and screenshots.

- **Feishu** — Set `QZ_FEISHU_ROOT`, `QZ_FEISHU_APP_ID` and `QZ_FEISHU_SECRET` for an [internal app](https://open.feishu.cn/document/server-docs/authentication-management/access-token/tenant_access_token_internal), `QZ_FEISHU_CHAT` (chat_id) and `QZ_FEISHU_SENDER` (open_id). Post `/qz Fix checkout` in that chat and use **Read Feishu drafts** in **Inbox**. Qunzhou reads up to 50 [messages](https://open.feishu.cn/document/uAjLw4CM/ukTMukTMukTM/reference/im-v1/message/list) from the last 24 hours. Only unedited task text from the allowed member is kept, deduplicated and held for desktop confirmation. No replies are sent.
- **GitHub** — Set `QZ_GITHUB_ROOT`, `QZ_GITHUB_REPO` (`owner/repo`) and optionally `QZ_GITHUB_TOKEN`. Enter an [existing PR](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) number in **Acceptance** for a delivered branch. Repository, branch and commit must match. The app reads [checks](https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference), [commit statuses](https://docs.github.com/en/rest/commits/statuses#get-the-combined-status-for-a-specific-reference) and [reviews](https://docs.github.com/en/rest/pulls/reviews#list-reviews-for-a-pull-request). It keeps status, position, counts and deduplication data only. Each list is limited to 100, with additional pages rejected. Marking feedback as checked is local. A failed refresh marks the previous result stale. The app never pushes, opens PRs, posts comments or executes feedback.

Both connectors were tested with simulated responses. Validate permissions and live results in an authorized project before organizational use.

## Development checks

Run `npm test`. The suite creates separate repositories under `.working/tests` and preserves evidence. Set `QZ_TEST_HOME` to choose a test folder. Mock adapters exercise selected tool paths without model requests. Override the desktop and mobile ports with `QZ_PORT` and `QZ_PHONE_PORT`.

## Background

Feature research included [stablyai/orca](https://github.com/stablyai/orca) and its [MIT license](https://github.com/stablyai/orca/blob/main/LICENSE). Qunzhou is independently implemented. This package contains no Orca source, brand assets or services. Install or configure Codex CLI, Claude Code, Git, Node.js and Slack separately as needed. Qunzhou uses [Community License 1.0](LICENSE). External tools and services retain their own terms.
