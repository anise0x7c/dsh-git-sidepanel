# 静默异常审查（2026-12-05）

> 状态：已修复（工作区，未提交）· 基线：`36c7bc1`（v1.3.0）· 范围：`src/**`、`scripts/**`
>
> 本文是一次静态审查的完整结果与修复计划，审查期间**未修改任何源码**。修复时请直接更新本文的“状态”列，不要重新编号。

## 1. 背景与目标

插件里存在大量“捕获后不留下任何痕迹”的异常处理。典型症状：

- 功能静默降级：实时刷新不再工作，但面板不报错，只能靠猜；
- 错误原因错位：Git 无法启动被报成“仓库不存在”“分支不存在”；
- 失败不可复现：提交信息生成跳过某个文件、拒绝请求、拒收 JSON 时，没有任何一行日志说明原因。

目标是让**每一条异常路径至少有一个可观测落点**，同时不改变现有 wire 协议、状态码和用户可见文案。本文不讨论测试代码与生成产物（`index.js`、`client.js`）中的同类问题。

## 2. 审查方法与统计口径

- 对 `src/**/*.ts` 全量检查 `try/catch`、`.catch(...)`、`EventEmitter` 的 `error` 事件、`finally` 清理与“失败折叠为空值”的返回路径；`scripts/` 只做抽查。
- 共 **68 个 `try`、50 个 `catch` 点位**；另有 1 处空 `.catch(() => {})`、1 处 `error` 监听丢弃错误对象、8 处把失败折叠成正常空值/不可用状态、2 处 `finally` 中的 `close()` 可能覆盖原始异常。
- 其中 **22 个 `catch` 分支既无日志、也不进入任何失败状态**：13 处归入 P0，9 处归入 P2。P0 表格另有 2 处（P0-03、P0-15）是非 `catch` 形态；P1 的 8 处也不经过 `catch`，而是显式的“失败→空值”映射。

分级：

| 级别 | 定义 | 处理策略 |
| --- | --- | --- |
| P0 | 完全无痕，且会造成功能静默降级或错误拒绝 | 必须补日志，只改可观测性 |
| P1 | 异常被折叠成正常空值，导致错误码/提示误导 | 先补日志；错误码修正单独提交 |
| P2 | 有意的软降级（宿主能力缺失、浏览器存储受限等） | 低优先级，按需加 debug 日志 |

## 3. P0：完全无痕，功能静默降级

| 编号 | 位置 | 吞掉什么 | 现象 | 建议落点 | 状态 |
| --- | --- | --- | --- | --- | --- |
| P0-01 | [admission.ts:42](../src/host/admission.ts#L42-L45) | `Connection.requestRejection/admit` 抛出的错误 | 所有请求回 403 `forbidden`（“Request refused.”），Host 侧无记录；凭据存储损坏与正常拒绝不可区分 | dispatch 前 `console.error`（不进 output 频道）；只记录 reason 与 `err.name/message`，绝不记录 header 或凭据 | 已修复 · 插件频道 `admission` |
| P0-02 | [registry.ts:219-227](../src/host/watch/registry.ts#L219-L227) | `fs.watch` 启动异常 | `watching:false`，日志只有 “repositories (0)”；表现为实时刷新莫名不生效 | `logWarning('watch', ...)`，带 path 与 `err.code`（path 已在既有日志出现） | 已修复 · `watch`（Git 频道） |
| P0-03 | [registry.ts:223](../src/host/watch/registry.ts#L223) | watcher 的 `error` 事件对象 | watcher 死亡后只关闭仓库，原因被丢弃 | `onFailure` 接收 error 并记录；仍保持“关闭仓库、回退轮询”的现有行为 | 已修复 · `watch`（插件频道；错误事件在请求作用域之外） |
| P0-04 | [suggest.ts:102-108](../src/host/suggest.ts#L102-L108) | `sessionProjections.snapshot` 抛错 | 静默回退到默认路由；投影服务坏了与“本来没有投影”不可区分 | `logCommitError`，scope 如 `route:session` | 已修复 · commit 频道 `suggest` |
| P0-05 | [suggest.ts:115-121](../src/host/suggest.ts#L115-L121) | `agentDefaultModel.currentSelection` 抛错 | 最终只剩 `model-unavailable`，看不出哪一层失败 | `logCommitError`，scope 如 `route:default` | 已修复 · commit 频道 `suggest` |
| P0-06 | [suggest.ts:163-168](../src/host/suggest.ts#L163-L168) | 已暂存侧 diff 读取失败 | 静默改读 worktree；部分暂存时可能描述错一侧，或得到空片段 | commit 频道记一条 warning（`logOutput('commit','warning',...)`，或新增 `logCommitWarning`），记录原因与“已回退到 worktree” | 已修复 · commit 频道 warning（只记稳定码） |
| P0-07 | [suggest.ts:219-225](../src/host/suggest.ts#L219-L225) | 单个文件的 excerpt 读取失败 | 文件从 prompt 静默消失；Prompt 日志只报 excerpt 数，不报被跳过几个 | 统计 `unreadable` 数量，写入现有 Prompt 日志（只记数量，不记路径/内容） | 已修复 · Prompt 行新增 `unreadable files` |
| P0-08 | [trust.ts:56-60](../src/host/http/trust.ts#L56-L60) | Host 头无法解析 | 回 403 通用文案；合法请求因畸形头被拒时无法定位 | `console.warn`，只记录 `reason=host-header`（不记录原值） | 已修复 · 插件频道 `trust` |
| P0-09 | [trust.ts:66-70](../src/host/http/trust.ts#L66-L70) | Origin 无法解析 | 同上 | `console.warn`，只记录 `reason=origin`（不记录原值） | 已修复 · 插件频道 `trust` |
| P0-10 | [respond.ts:59-64](../src/host/http/respond.ts#L59-L64) | `JSON.parse` 失败 | 统一变成 `null` → 400 “A JSON object body is required.” | `console.warn`，记录 `reason=json-parse` 与累计字节数 | 已修复 · 插件频道 `body`（含超限与形状错误） |
| P0-11 | [respond.ts:66](../src/host/http/respond.ts#L66) | 请求流 `error` 事件 | 与畸形 JSON、超限不可区分 | `console.warn`，记录 `reason=request-error` 与 `err.code`（客户端中断可降为 debug） | 已修复 · 插件频道 `body` |
| P0-12 | [session.ts:24-29](../src/host/session.ts#L24-L29) | `workingDirectory.get` 抛错 | 退回 `session.header.cwd`；可能解析到错误目录且无提示 | `logWarning('session', ...)`，记录原因与“已回退到 header” | 已修复 · 插件频道 `session`（带会话标记） |
| P0-13 | [useLiveUpdates.ts:68-83](../src/client/panel/hooks/useLiveUpdates.ts#L68-L83) | `watch` RPC 失败 | 静默转回 5 秒轮询，浏览器控制台也无记录 | `console.warn`，仅在 `watching` 由 true→false 时打一次，避免轮询刷屏 | 已修复 · `console.warn`，按回退回合去重 |
| P0-14 | [useLiveUpdates.ts:96-111](../src/client/panel/hooks/useLiveUpdates.ts#L96-L111) | 轮询中的 `watch` 失败 | 同上 | 同上，按状态变化去重 | 已修复 · `console.warn`，按回退回合去重 |
| P0-15 | [useLiveUpdates.ts:92](../src/client/panel/hooks/useLiveUpdates.ts#L92) | `unwatch` 拒绝被空 `.catch(() => {})` 吞掉 | 旧订阅最多残留 `WATCH_IDLE_MS`（15 秒），无任何记录 | 至少 `console.warn`；或记录 panelId 与原因 | 已修复 · `console.warn` |

## 4. P1：失败被折叠成正常空值

这些位置不会有异常逃逸，但**调用方看到的结果与“本来就没有数据”完全相同**。`runGit` 会在 GUI 的 Git 输出频道留一行 warning，但浏览器拿到的是正常空值。P1-01、P1-03～P1-05 与复查时新增的 P1-09 已在批次 4 改为区分“Git 自己定义的空答案”和“Git 失败”；下表保留基线描述以便回溯。

| 编号 | 位置 | 失败被当成 | 建议 | 状态 |
| --- | --- | --- | --- | --- |
| P1-01 | [exec.ts:162-171](../src/host/git/exec.ts#L162-L171) `findRepositoryRoot` | 非 `ENOENT` 失败 → `null` → 面板显示“不是仓库” | 至少记录 warning；错误码修正另做 | 已修复 · 仅 `not a git repository` / `must be run in a work tree` 当空答案；其余走 `gitFailure`（503/409），`runGit` 已记 warning |
| P1-02 | [exec.ts:178-183](../src/host/git/exec.ts#L178-L183) `readGitDirectory` | 任意失败 → `null` → watcher 静默关闭 | 记录 warning，与 P0-02 串成一条可读链路 | 已修复 · `watch`（Git 频道）+ `runGit` warning |
| P1-03 | [branches.ts:95-98](../src/host/git/branches.ts#L95-L98) `branchExists` | 任意失败 → `false` → 404 “No local branch” | 记录 warning；`ENOENT` 应映射 `git-unavailable`（行为修正单独提交） | 已修复 · 退出码 1 = 不存在；其余走 `gitFailure`（spawn 失败 503，其余 409） |
| P1-04 | [remotes.ts:105-110](../src/host/git/remotes.ts#L105-L110) `currentBranch` | 失败 → `null` → 误判 detached HEAD | 同上 | 已修复 · `symbolic-ref --quiet` 退出码 1 = detached HEAD；其余走 `gitFailure` |
| P1-05 | [remotes.ts:126-139](../src/host/git/remotes.ts#L126-L139) `upstreamOf` | 失败 → `null` → 误判“无 upstream” | 同上 | 已修复 · 空输出 = 无 upstream；读取失败走 `gitFailure`，不再回 409 `no-upstream` |
| P1-06 | [references.ts:132-161](../src/host/git/references.ts#L132-L161) `readGraphReferences` | `!refs.ok` → `NO_GRAPH_REFERENCES` → 丢颜色 | 记录 warning，保持返回值不变 | 不改 · 保留降级；`runGit` 已记且仅记一条 Git warning，再记会重复（批次 4 结论） |
| P1-07 | [suggest.ts:244-266](../src/host/suggest.ts#L244-L266) `recentSubjects` | `!result.ok` → `[]` → 英文回退 | commit 频道记一条 warning | 已修复 · commit 频道 warning |
| P1-08 | [trigger.ts:89-100](../src/client/menu/trigger.ts#L89-L100) `bindMenuTrigger` | 返回形状不符 → `null` → 菜单静默不可用 | 与抛错分支一致补 `console.warn` | 已修复 · `console.warn` |
| P1-09 | [remotes.ts:123-131](../src/host/git/remotes.ts#L123-L131) `headExists` | 任意失败 → `false` → 误判 unborn（批次 4 复查发现，与 P1-03 同类） | 与 P1-03 同规则：退出码 1 = 没有 HEAD | 已修复 · 退出码 1 = 无 HEAD；其余走 `gitFailure` |

## 5. P2：有意的软降级

| 编号 | 位置 | 说明 | 状态 |
| --- | --- | --- | --- |
| P2-01 | [ToastHost.ts:54-63](../src/client/toast/ToastHost.ts#L54-L63) | `require` 宿主模块失败 → 回退共享通知；模块缺失是预期，加载期抛错也被吞 | 不改 · 宿主模块缺失属预期，保留注释 |
| P2-02 | [host-file-icon.ts:44-54](../src/client/host-file-icon.ts#L44-L54) | 同上，回退通用文件图标 | 不改 · 同上 |
| P2-03 | [view-preference.ts:21-27](../src/client/panel/view-preference.ts#L21-L27) | `localStorage` 属性读取失败 → 无存储 | 已修复 · `console.warn` |
| P2-04 | [view-preference.ts:34-39](../src/client/panel/view-preference.ts#L34-L39) | `getItem` 失败 → 默认 list | 已修复 · `console.warn` |
| P2-05 | [view-preference.ts:50-58](../src/client/panel/view-preference.ts#L50-L58) | `setItem` 失败 → 选择不持久化 | 已修复 · `console.warn` |
| P2-06 | [clipboard.ts:27-36](../src/client/menu/clipboard.ts#L27-L36) | 异步剪贴板失败 → 回退 `execCommand` | 已修复 · `console.warn` |
| P2-07 | [clipboard.ts:44-53](../src/client/menu/clipboard.ts#L44-L53) | 回退也失败 → 最终提示 `copyFailed`，但原因丢失 | 已修复 · `console.warn` |
| P2-08 | [useHistory.ts:110-121](../src/client/panel/hooks/useHistory.ts#L110-L121) | 引用刷新失败 → 返回 `null`，不提示、不重试 | 已修复 · `console.warn` |
| P2-09 | [caller.ts:80-89](../src/client/data/caller.ts#L80-L89) | 响应不是 JSON（如代理 HTML 错误页）→ 只剩 HTTP 状态码 | 已修复 · `console.warn`（状态码与 content-type） |
| P2-10 | [registry.ts:234-242](../src/host/watch/registry.ts#L234-L242) | 关闭已关闭的 watcher；合理忽略，保留注释即可 | 不改 · 关闭已关闭的 watcher 属正常 |
| P2-11 | [build.ts:129-132](../scripts/build.ts#L129-L132) | 产物读取失败被 `''` 顶替，最终报 “stale”，权限问题会误导 | 已修复 · `ENOENT` 之外的读取失败改为报错 |

## 6. 非 `catch` 形态的相邻缺口

| 编号 | 位置 | 问题 | 状态 |
| --- | --- | --- | --- |
| X-01 | [host-entry.ts:102-111](../src/host-entry.ts#L102-L111) | dispatch 失败只把失败信封回给浏览器，Host 进程无记录。该 `catch` 位于 `runWithOutputSession` **之外**，直接调 `logError` 会被 output 频道丢弃（见 §9.2） | 已修复 · 插件频道 `dispatch`（只记未预期异常；已命名的失败已被浏览器看到，不重复记录以免轮询刷屏） |
| X-02 | [output.ts:71-89](../src/host/output.ts#L71-L89) | `logOutput` 在无 Session 时静默返回，因此 dispatch 之前的 trust / admission / respond / session 阶段没有可用日志频道 | 已修复 · 新增 `plugin` 频道，允许无会话条目 |
| X-03 | [ignore.ts:76-78](../src/host/git/ignore.ts#L76-L78) | `finally` 里的 `await descriptor.close()` 若失败，会覆盖原始异常 | 已修复 · 记录 close 失败，不再覆盖原始异常 |
| X-04 | [files.ts:157-178](../src/host/git/files.ts#L157-L178) | 同上 | 已修复 · 同上 |
| X-05 | [registry.ts:11-16](../src/host/watch/registry.ts#L11-L16) | 注释明确声明 watcher 故障“never user-visible”。这是设计意图，但与可诊断性冲突：应保留回退行为，同时补一条 Host 日志 | 已修复 · 保留回退行为，补 `watch` warning |

## 7. 已正确处理（对照基准）

新增代码应比照这些模式，而不是比照 P0：

- **记录后重抛**：[files.ts:51](../src/host/git/files.ts#L51) / [:76](../src/host/git/files.ts#L76) / [:173](../src/host/git/files.ts#L173)、[ignore.ts:52](../src/host/git/ignore.ts#L52) / [:73](../src/host/git/ignore.ts#L73)、[suggest.ts:339](../src/host/suggest.ts#L339) / [:469](../src/host/suggest.ts#L469)、[caller.ts:77](../src/client/data/caller.ts#L77)。
- **进入失败状态并可重试**：`useRepoStatus`、`useBranches`、`useChangeActions`、`useCommitDetails`、`useCommitExpansion`、`useOutputLog`、`useRemoteActions`、[DiffPanel.ts:111-116](../src/client/diff/DiffPanel.ts#L111-L116)。
- **`console.warn` 客户端约定**：[plugin.ts:96](../src/client/plugin.ts#L96) / [:100](../src/client/plugin.ts#L100) / [:128](../src/client/plugin.ts#L128)、[bus.ts:79](../src/client/menu/bus.ts#L79)、[trigger.ts:94](../src/client/menu/trigger.ts#L94)、[clipboard.ts:74](../src/client/menu/clipboard.ts#L74)。

## 8. 修复批次与验收

### 批次 1～3 与批次 5 的一部分：已完成（未提交）

- 覆盖：P0-01～P0-15、P1-02、P1-07、P1-08、P2-03～P2-09、P2-11、X-01～X-05。
- dispatch 只记录**未预期**异常（不是 `GitGraphError`）：已命名的失败已经带稳定码回给浏览器，且在坏状态下会被轮询反复触发，若也记录会在一小时内用同一条消息填满频道。
- 新增 `plugin` 输出频道（`OutputChannel` 增加 `plugin`），日志面板因此有第三个标签。该频道是唯一接受“无会话”条目的频道：无会话条目对所有面板可见，带会话标记的条目仍然隔离。
- `trust` / `respond` / `admission` / `session` 保持叶子模块，通过可选的 reporter 回调上报，由 `host-entry` / `rpc` 落到 `logPluginWarning` / `logPluginError`；没有给叶子模块新增项目内依赖。
- watcher：启动失败与 Git 元数据目录缺失发生在请求作用域内，写入 Git 频道；`error` 事件在 fs 回调里到达，此时已离开作用域，写入插件频道（见 §9.2）。
- 失败行统一由 `output.ts` 的 `reasonLine` / `clipFailureText` 截断到 300 字符，避免每个模块各写一份规则。
- 唯一的 wire 文案变化：未知输出通道的 400 从 “must be \"git\" or \"commit\"” 改为列出 `plugin`。这是新增通道的必要结果，状态码与错误码不变。
- 文档同步：`docs/DETAIL.md`、`docs/DETAIL.zh.md`、`docs/ARCHITECTURE.md`、`CHANGELOG.md`。
- 测试：`test/unit/host-output.test.ts`（插件频道可见性/清空）、`test/unit/host-boundaries.test.ts`（trust/body/admission/session reporter）、`test/host-watch-lifecycle.test.ts`（三类 watcher 失败）、`test/host.test.ts`（坏请求体与 dispatch 失败）、`test/host-suggest.test.ts`（双路由失败、不可读文件数）、`test/ui/output.test.ts`（第三个标签）、`test/unit/client-wiring.test.ts`（形状不符时 warn）。

### 批次 4：失败分类修正（已完成，未提交）

- 覆盖 P1-01、P1-03～P1-05，并修复复查时发现的 P1-09（`headExists`，与 P1-03 同类）。
- 规则集中到 [exec.ts](../src/host/git/exec.ts) 的 `gitFailure`：spawn 失败（`ENOENT`、`EACCES` 等字符串退出码）→ `git-unavailable`(503)；超时（`timedOut`）→ `git-command-failed`(409)；其它非零退出 → `git-command-failed`(409)，消息保留 Git 自己打印的 stderr/stdout。只有 Git 用来表达“否”的退出码才被调用方当作答案：`show-ref --verify --quiet` 与 `rev-parse --verify --quiet` 的 1、`symbolic-ref --quiet` 的 1、`for-each-ref` 的成功空输出。
- `findRepositoryRoot` 只把 `fatal: not a git repository` 与 `fatal: this operation must be run in a work tree`（bare 仓库）当作“不是仓库”，其余 128（如 `detected dubious ownership`）按失败上报。Git 对损坏或不可读的仓库也报 `not a git repository`，这种情况无法从消息上区分，仍按“不是仓库”处理，`runGit` 会留下 warning。
- 用户可见变化：Host 无法执行 Git 或仓库不可读时，`status` 回 503/409 而不是 `repo: null`；`checkout` 回 `git-unavailable`/`git-command-failed` 而不是 404 `unknown-branch`；`pull`/`push`/`sync` 回真实失败而不是 409 `no-upstream`；`publish` 回真实失败而不是 409 `no-current-branch`/`unborn-branch`。真正的否定答案（缺失 ref、detached HEAD、unborn、无 upstream、非仓库目录、bare 仓库）行为不变。
- P1-06 不改：`readGraphReferences` 保持降级（丢掉特殊配色以免历史读取失败），因为 `runGit` 已为该失败写了一条 Git warning；历史读取本身在 Git 不可用时仍会失败。
- 每处失败仍由 `runGit` 写一条 Git 频道 warning；`gitFailure` 只做分类，不重复记录，符合“每条失败路径恰好一条日志”。
- 测试：[host-exec.test.ts](../test/unit/host-exec.test.ts)（spawn/超时/异常退出分类）、[host-git-answers.test.ts](../test/host-git-answers.test.ts)（真实仓库的否定答案 + 不可执行 Git 时五个查找全部回 `git-unavailable`）、[host.test.ts](../test/host.test.ts)（PATH 指向不可执行 Git 时 `status` 与 `checkout` 回 503，不再返回空仓库）。

### 统一验收标准

1. 每条失败路径恰好产生一条日志，包含稳定的 scope 与 reason；单行不超过 300 字符。
2. 不记录 header、Origin/Host 原值、凭据、diff 正文、prompt 正文、生成结果。
3. wire 状态码、错误码与用户文案不变（批次 4 除外）。
4. 涉及日志的测试断言新增日志；原有“结果值”断言不得放宽。
5. 通过 `pnpm check`（typecheck + lint + test + build 一致性）。

## 9. 实施约束与坑

### 9.1 日志分三层

- **dispatch 之后**（已解析出 Session）：`logInfo` / `logWarning` / `logError` 进 Git 频道，`logCommit*` 进 AI 提交频道。
- **dispatch 之前**（trust、admission、body 读取、session 解析）以及 `host-entry` 的兜底 `catch`：使用 `logPluginWarning` / `logPluginError`。插件频道接受无会话条目，因此这些失败既能在面板里看到，也不依赖进程控制台；带会话标记时仍只对该会话可见。
- **任何时候都不该出现**：直接调 `logWarning` 却发现面板没有这条记录。除插件频道外，频道仍要求一个已解析的 Session。

### 9.2 `AsyncLocalStorage` 边界（已实测并决定设计）

`host-entry` 的 `catch` 在 `runWithOutputSession` 之外，`getStore()` 为 `undefined`：

```js
const { AsyncLocalStorage } = require('node:async_hooks')
const als = new AsyncLocalStorage()
async function inner() { throw new Error('x') }
async function outer() {
  try { await als.run({ v: 1 }, inner) }
  catch { console.log(als.getStore()) } // undefined
}
```

同理，`resolveSessionDirectory` 失败发生在进入作用域之前。修复时没有把日志下沉到 `dispatch`，而是让 `plugin` 频道本身接受无会话条目：`runWithOutputSession` 之外调用 `logPluginWarning` / `logPluginError` 是**正确**的，调用 `logWarning` 则会被丢弃。

watcher 的 `error` 事件是另一条边界：事件在 `fs.watch` 回调里到达，早已离开发起 `watch` 请求的作用域，因此它必须写插件频道，而不是 Git 频道。

### 9.3 不要扩大日志内容

- trust / admission 的日志只记 reason，不记原始 header 值（可能被攻击者控制）。
- suggest 只记数量与阶段，不记文件路径或 diff。
- watcher 日志可以记仓库路径（既有 `Opened repository (path)` 已这么做）。

### 9.4 测试对这些行为的锁定

| 测试 | 锁定的行为 | 加日志是否受影响 |
| --- | --- | --- |
| [host-boundaries.test.ts:208](../test/unit/host-boundaries.test.ts#L208) | `isTrustedRequest` 对畸形 Host/Origin 返回 `false` | 否 |
| [host-boundaries.test.ts:267](../test/unit/host-boundaries.test.ts#L267) | `readJsonBody` 对畸形/超限/流错误返回 `null` | 否 |
| [host-watch-lifecycle.test.ts:15](../test/host-watch-lifecycle.test.ts#L15) | 空闲状态 `watching:false` | 否 |
| [live.test.ts:144](../test/ui/live.test.ts#L144) | 面板在 `watching:false` 时回退轮询 | 否（注意去重） |
| [client-wiring.test.ts:179](../test/unit/client-wiring.test.ts#L179) | “hook 抛错时 warn 恰好一次”；形状不符时也 warn 一次 | 已改为断言 warn，P1-08 的修复由该用例锁定 |
| [menu-fallback.test.ts:75](../test/ui/menu-fallback.test.ts#L75) | 宿主通知抛错时仍完成提交并 warn | 否（与本审查的菜单绑定路径无关） |
| [host-output.test.ts](../test/unit/host-output.test.ts) | 插件频道的无会话可见性、会话隔离与清空边界 | 是（新增 3 个用例） |
| [host.test.ts](../test/host.test.ts) | 坏请求体留一行、未预期 dispatch 异常留一行且已命名失败不重复记录 | 是（新增 3 个用例） |
| [output.test.ts](../test/ui/output.test.ts) | 第三个标签、独立空状态与清空 | 是（新增 2 个用例） |
| [host-git-answers.test.ts](../test/host-git-answers.test.ts) | 否定答案（缺 ref、detached、unborn、无 upstream、非仓库、bare）与 Git 失败的区分 | 否 |
| [host-exec.test.ts](../test/unit/host-exec.test.ts) | `gitFailure` 对 spawn 失败、超时与异常退出的分类 | 否 |

### 9.5 “否定答案”与“Git 失败”的区分

新增读取 Git 的辅助函数时先回答两个问题：

1. **这个退出状态是不是 Git 用来表达“否”的？** 只有下面几种属于答案，其余都是失败：`show-ref --verify --quiet`、`rev-parse --verify --quiet` 与 `symbolic-ref --quiet` 的退出码 1；`for-each-ref` 的成功空输出；`rev-parse --show-toplevel` 的 `not a git repository` / `must be run in a work tree`。
2. **失败该回什么？** 统一用 `gitFailure(result, '<子命令>')`：无法执行 Git → `git-unavailable`(503)，其余 → `git-command-failed`(409) 并保留 Git 的 stderr。不要自己拼错误码，也不要在失败分支里再写一条日志——`runGit` 已经为该调用写过一行。

## 10. 附录 A：全量 `catch` 清单（50 处）

| # | 位置 | 处置 |
| --- | --- | --- |
| 1 | [host-entry.ts:105](../src/host-entry.ts#L105) | X-01 |
| 2 | [admission.ts:42](../src/host/admission.ts#L42) | P0-01 |
| 3 | [trust.ts:58](../src/host/http/trust.ts#L58) | P0-08 |
| 4 | [trust.ts:68](../src/host/http/trust.ts#L68) | P0-09 |
| 5 | [respond.ts:62](../src/host/http/respond.ts#L62) | P0-10 |
| 6 | [session.ts:27](../src/host/session.ts#L27) | P0-12 |
| 7 | [suggest.ts:105](../src/host/suggest.ts#L105) | P0-04 |
| 8 | [suggest.ts:118](../src/host/suggest.ts#L118) | P0-05 |
| 9 | [suggest.ts:165](../src/host/suggest.ts#L165) | P0-06 |
| 10 | [suggest.ts:221](../src/host/suggest.ts#L221) | P0-07 |
| 11 | [suggest.ts:339](../src/host/suggest.ts#L339) | OK（记录后重抛） |
| 12 | [suggest.ts:469](../src/host/suggest.ts#L469) | OK（映射后重抛） |
| 13 | [ToastHost.ts:59](../src/client/toast/ToastHost.ts#L59) | P2-01 |
| 14 | [ignore.ts:52](../src/host/git/ignore.ts#L52) | OK（重抛） |
| 15 | [ignore.ts:73](../src/host/git/ignore.ts#L73) | OK（重抛） |
| 16 | [plugin.ts:96](../src/client/plugin.ts#L96) | OK（warn） |
| 17 | [plugin.ts:100](../src/client/plugin.ts#L100) | OK（warn） |
| 18 | [plugin.ts:128](../src/client/plugin.ts#L128) | OK（warn） |
| 19 | [registry.ts:225](../src/host/watch/registry.ts#L225) | P0-02 |
| 20 | [registry.ts:238](../src/host/watch/registry.ts#L238) | P2-10 |
| 21 | [host-file-icon.ts:51](../src/client/host-file-icon.ts#L51) | P2-02 |
| 22 | [caller.ts:77](../src/client/data/caller.ts#L77) | OK（转 failure） |
| 23 | [caller.ts:83](../src/client/data/caller.ts#L83) | P2-09 |
| 24 | [files.ts:51](../src/host/git/files.ts#L51) | OK（重抛） |
| 25 | [files.ts:76](../src/host/git/files.ts#L76) | OK（重抛） |
| 26 | [files.ts:173](../src/host/git/files.ts#L173) | OK（重抛） |
| 27 | [view-preference.ts:24](../src/client/panel/view-preference.ts#L24) | P2-03 |
| 28 | [view-preference.ts:37](../src/client/panel/view-preference.ts#L37) | P2-04 |
| 29 | [view-preference.ts:56](../src/client/panel/view-preference.ts#L56) | P2-05 |
| 30 | [bus.ts:79](../src/client/menu/bus.ts#L79) | OK（warn） |
| 31 | [trigger.ts:94](../src/client/menu/trigger.ts#L94) | OK（warn） |
| 32 | [clipboard.ts:33](../src/client/menu/clipboard.ts#L33) | P2-06 |
| 33 | [clipboard.ts:51](../src/client/menu/clipboard.ts#L51) | P2-07 |
| 34 | [clipboard.ts:74](../src/client/menu/clipboard.ts#L74) | OK（warn） |
| 35 | [useOutputLog.ts:90](../src/client/panel/hooks/useOutputLog.ts#L90) | OK（失败状态） |
| 36 | [useOutputLog.ts:133](../src/client/panel/hooks/useOutputLog.ts#L133) | OK（失败状态） |
| 37 | [useBranches.ts:75](../src/client/panel/hooks/useBranches.ts#L75) | OK（失败状态） |
| 38 | [useLiveUpdates.ts:75](../src/client/panel/hooks/useLiveUpdates.ts#L75) | P0-13 |
| 39 | [useLiveUpdates.ts:104](../src/client/panel/hooks/useLiveUpdates.ts#L104) | P0-14 |
| 40 | [useChangeActions.ts:165](../src/client/panel/hooks/useChangeActions.ts#L165) | OK（失败状态） |
| 41 | [useChangeActions.ts:213](../src/client/panel/hooks/useChangeActions.ts#L213) | OK（失败状态） |
| 42 | [useChangeActions.ts:245](../src/client/panel/hooks/useChangeActions.ts#L245) | OK（失败状态） |
| 43 | [useHistory.ts:95](../src/client/panel/hooks/useHistory.ts#L95) | OK（失败状态） |
| 44 | [useHistory.ts:116](../src/client/panel/hooks/useHistory.ts#L116) | P2-08 |
| 45 | [useHistory.ts:141](../src/client/panel/hooks/useHistory.ts#L141) | OK（失败状态） |
| 46 | [useRemoteActions.ts:139](../src/client/panel/hooks/useRemoteActions.ts#L139) | OK（失败状态） |
| 47 | [useRemoteActions.ts:299](../src/client/panel/hooks/useRemoteActions.ts#L299) | OK（刷新后重抛） |
| 48 | [useRepoStatus.ts:95](../src/client/panel/hooks/useRepoStatus.ts#L95) | OK（失败状态） |
| 49 | [useCommitDetails.ts:99](../src/client/panel/hooks/useCommitDetails.ts#L99) | OK（失败状态） |
| 50 | [useCommitExpansion.ts:95](../src/client/panel/hooks/useCommitExpansion.ts#L95) | OK（失败状态） |

## 11. 附录 B：非 `catch` 形态清单

| 位置 | 形态 | 处置 |
| --- | --- | --- |
| [registry.ts:223](../src/host/watch/registry.ts#L223) | `on('error', onFailure)` 丢弃 error | P0-03 |
| [useLiveUpdates.ts:92](../src/client/panel/hooks/useLiveUpdates.ts#L92) | `.catch(() => {})` | P0-15 |
| [exec.ts:162-171](../src/host/git/exec.ts#L162-L171) | `!result.ok` → `null` | P1-01 |
| [exec.ts:178-183](../src/host/git/exec.ts#L178-L183) | `!result.ok` → `null` | P1-02 |
| [branches.ts:95-98](../src/host/git/branches.ts#L95-L98) | `result.ok` → `false` | P1-03 |
| [remotes.ts:105-110](../src/host/git/remotes.ts#L105-L110) | `!result.ok` → `null` | P1-04 |
| [remotes.ts:126-139](../src/host/git/remotes.ts#L126-L139) | `!result.ok` → `null` | P1-05 |
| [references.ts:132-161](../src/host/git/references.ts#L132-L161) | `!refs.ok` → `NO_GRAPH_REFERENCES` | P1-06 |
| [suggest.ts:244-266](../src/host/suggest.ts#L244-L266) | `!result.ok` → `[]` | P1-07 |
| [trigger.ts:89-100](../src/client/menu/trigger.ts#L89-L100) | 形状不符 → `null` | P1-08 |
| [build.ts:129-132](../scripts/build.ts#L129-L132) | `.catch(() => '')` | P2-11 |

## 12. 维护说明

- 修复某一项时，把对应行的状态改为 `已修复（提交 <sha>）`，并在 §3～§5 的表格中保留原记录，便于回溯。本次修复记录于 2026-12-05 的工作区（基线 `36c7bc1`），提交 sha 待补充；批次 1～4 都在同一个未提交的工作区里。
- 表格中的 `#L` 锚点指向基线 `36c7bc1` 的行号；修复后行号有偏移，需要逐条定位时请以符号名（函数名、错误码）为准。
- 新发现的同类问题追加新编号（P0-16、P1-09…），不要复用或重排既有编号。
- 本次没有新增独立日志模块：截断规则在 `output.ts`（`reasonLine` / `clipFailureText`），插件频道也在同一模块。若以后再抽 `src/host/diagnostics.ts`，请在 `docs/ARCHITECTURE.md` 的目录图中登记，并同步更新本文 §9.1。
- 本文静态审查于 2026-12-05，未在真实 GUI 中逐项复现；修复批次验收时仍需按 `AGENTS.md` 做冒烟验证。
- 注意：`docs/` 会随 npm 包发布（`package.json` 的 `files` 包含 `docs`）。若希望本文只留在仓库内，需要单独调整打包清单。
