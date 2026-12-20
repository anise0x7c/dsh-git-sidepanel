# dsh-git-sidepanel 仓库审查与锐评

审查日期：2026-12-20  
审查对象：`/home/anise/项目/dsh-plugins-local/dsh-git-graph`  
审查范围：Host 执行与信任边界、Git 操作正确性、客户端状态与交互、测试与工程治理、文档与发布配置。

## 结论摘要

这不是玩具仓库：类型严格、测试量大、安全细节不少，`pnpm check` 实际跑通（TypeScript、Biome、1108 项测试、构建产物新鲜度全部通过）。但如果你问它现在配不配叫“可信的 Git 面板”，答案是不配。

最严重的问题不是代码风格，而是：

- 会丢用户的已暂存改动；
- 会渲染出错误的 diff；
- 取消暂存重命名会留下错误状态；
- 只打开面板就可能触发仓库配置里的命令；
- 多标签页会让 Host 监控系统互相拆台。

这个仓库现在最大的问题，是把大量精力花在自造规范、门禁和测试基础设施上，却没有用真实 Git 操作和真实浏览器把这些主干路径打穿。

## 验证边界

- 实际运行：`XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime" pnpm check`，通过；输出显示 1108 项测试通过、TypeScript 与 Biome 通过、`index.js/client.js` 及 source map 最新。
- 复现环境：Node v26.15.0、Git 2.56.1；真实 Git 探针在 `/tmp` 临时目录执行，未修改仓库文件。
- 未运行：`pnpm verify:contract`（需要显式 DSH 安装根目录/网络环境），因此不作为通过项。
- 审查结束时工作区未产生受版本控制的改动。

---

## P0：会造成数据丢失、错误结果或安全边界失真

### 1. “放弃更改”会连已暂存内容一起毁掉，新文件甚至直接被删

文件分组把同一个文件同时放在 Staged 和 Changes 两组里，但放弃操作没有区分“丢弃工作区改动”还是“丢弃暂存区改动”。

- 前端永远只发 `path + untracked`：`src/client/panel/change-confirm.ts:35-45`
- Host 对所有 tracked 路径一律 `git restore --source=HEAD --staged --worktree`：`src/host/git/changes.ts:57-80`

真实 Git 复现结果：

1. 一个文件已暂存 `staged`，工作区又加了 `unstaged`；在 **Changes（未暂存）** 组点放弃后，文件直接回到 `HEAD` 的 `v1`，**已暂存的 `staged` 一起被抹掉**。
2. 一个新建文件 `git add` 后又修改，在未暂存组点放弃后，`git restore --source=HEAD --staged --worktree -- fresh` **退出码 0，文件从索引和工作区同时消失**。
3. “Discard all” 逐项执行同一逻辑，失败即中断且前序操作不回滚：`src/client/panel/change-confirm.ts:41-47`。

这不是边缘情况，是“部分暂存 + 放弃未暂存更改”的日常操作。必须先修改协议语义：放弃未暂存行应当用 index 恢复 worktree，保留暂存内容；放弃已暂存内容必须单独明确；新建已暂存文件不能直接抹掉整个文件。对应的真实 Git 回归测试目前不存在。

### 2. diff 解析器会把 hunk 内容误认成文件头，整行吞掉

`src/host/git/diff.ts:195-241` 的 `parseUnifiedDiff` 在识别 hunk 行之前，先无条件判断：

- `line.startsWith('--- ')` → 当作 old file header
- `line.startsWith('+++ ')` → 当作 new file header

但 diff 中删除一行 `-- foo` 会输出 `--- foo`，新增一行 `++ bar` 会输出 `+++ bar`。直接调用 `parseUnifiedDiff` 复现：

```diff
@@ -1,3 +1,3 @@
 select 1;
--- a removed line starting with double dash
+++ an added line starting with double plus
 select 3;
```

结果：`additions: 0, deletions: 0`，两行从 hunk 中消失，`oldPath/newPath` 被覆盖成那两行文本。这是 SQL、Markdown、Lua 等文件里非常普通的内容。解析器必须知道“当前是否在 hunk 中”，或按 hunk 计数消费行，而不是用全局前缀猜。

### 3. 重命名文件取消暂存只传新路径，状态会被拆坏

前端 stage/unstage 永远只发送 `entry.path`：`src/client/panel/hooks/useChangeActions.ts:191-198`。对重命名来说原始路径 `origPath` 被丢了。

Host 的 unstage 对已暂存重命名只执行 `git restore --staged -- new`；真实 Git 复现结果：

```text
2 R. ... R100 new
old
```

取消暂存后变成：

```text
1 D. ... old   <- 仍暂存着删除
? new          <- 新路径变未跟踪
```

用户本来想取消重命名，结果得到一个更乱的中间状态。stage/unstage/discard 都必须携带 `origPath` 或直接基于 index 状态操作，并覆盖“重命名后又被修改”的组合状态。

### 4. 只打开面板就可能执行仓库配置里的命令；Git 环境变量还直接透传

`src/host/git/exec.ts:243-258` 只设置 `GIT_TERMINAL_PROMPT`、`GIT_MERGE_AUTOEDIT`、`GIT_OPTIONAL_LOCKS` 等，**没有隔离 `GIT_DIR`、`GIT_WORK_TREE`、`GIT_INDEX_FILE`、`GIT_CONFIG_*`、`GIT_SSH_COMMAND` 等变量**，也没有禁用 `core.fsmonitor`。

真实复现：

- 在仓库 `.git/config` 设置 `core.fsmonitor` 指向一个脚本，仅执行插件每 5 秒/700 毫秒轮询会发出的 `git status --porcelain=v2 --branch -z`，脚本标记文件就被创建了。也就是说，**打开一个本地仓库，不需要用户点任何写操作，读取状态就可能触发仓库配置命令**。
- 设置 `GIT_DIR=/tmp/b/.git` 后对 `/tmp/a` 执行 `git status`，Git 用 b 的 metadata 去比较 a 的工作树并报告 ` M f`。插件后续的 stage/commit/reset 就在“另一套索引 + 当前工作树”上运行，轻则状态错误，重则写坏别的仓库。

规范里写了“Git 配置的 transports、credential helpers、hooks 属于本地信任边界”，但这不能为“自动轮询就会触发 fsmonitor”开脱。最低限度：调用 Git 前清洗上述环境变量，读取类命令显式加 `-c core.fsmonitor=false`，写操作禁用或确认 hooks 策略，并在 README 里如实说明 Git 配置/钩子仍具备代码执行能力，而不是写“没有 shell”。

### 5. panelId 跨标签页必然碰撞；watcher 订阅还会被并发 unwatch 拆掉

`src/client/constants.ts:75-85` 的 `nextPanelId` 使用模块级自增，每个页面实例都从 `git-panel-1` 开始。Host 的 `src/host/watch/registry.ts:187-190` 却只用 panelId 作为全局 key（还不带 Session 维度）：

- 两个标签页都打开面板 → 两个 `git-panel-1` 互相覆盖订阅、关闭对方 watcher、重置计数器。
- panelId 可预测，`unwatch` 还在 Session 校验之前执行（`src/host/rpc.ts:182-188`），发一个 `panel: "git-panel-1"` 就能踢掉别的面板的实时更新。
- `src/client/panel/hooks/useLiveUpdates.ts:112-126` 在仓库切换时先发 `unwatch` 再发新的 `watch`，两个请求并发竞态：晚到的旧 `unwatch` 会删掉刚建立的新订阅。

另外，`src/host/git/exec.ts:361-366` 的 `readGitDirectory` 对 linked worktree 只返回 `worktrees/<name>` gitdir，而 refs/common 目录在 common git dir；`src/host/watch/registry.ts:218-268` 监听的是前者和其 `refs`，所以 worktree 的外部提交/分支变更收不到。

---

## P1：错误分类、状态竞态、性能与信任边界

### 6. 输出超限被误报为“Git 不可用”，超时信息也丢了

`src/host/git/exec.ts:179-208` 把 `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` 写进 `result.code` 字符串；`src/host/git/exec.ts:301-311` 的 `gitOrThrow` 把任何字符串 `code` 当成 spawn 失败，抛出 `git-unavailable` 503。实测 17MB 输出：

```text
runGit: ok=false, code=ERR_CHILD_PROCESS_STDIO_MAXBUFFER, timedOut=false
gitOrThrow: git-unavailable 503 Git could not be run on the Host.
```

而 `CHANGELOG.md:20-22` 和 Host 规格声称输出上限失败与超时是“分开报告”的。实际是：spawn 失败、输出超限都变成同一个 `git-unavailable`；`gitOrThrow` 的普通超时又只得到笼统 `git-command-failed`。调用方还各自复制 `if typeof result.code === 'string'` 分类逻辑（diff/history/status/remotes 到处都是），迟早继续漂移。

### 7. 切换仓库时旧的提交图仍可显示；客户端没有真正的取消/硬超时

- `src/client/panel/hooks/useHistory.ts:84-129` 在 `repoId` 变化时只设置 loading，不清理 `graph/references`。如果仓库 B 的 status 先返回、history 后返回，`src/client/panel/views/InitialPanelState.tsx:17-25` 已结束 loading，SplitView 会短暂在 B 的界面下渲染 A 的提交图和引用颜色，直到 B 的 history 到达。
- `src/client/data/caller.ts:71-121` 的 fetch 没有 signal、没有超时、没有取消。守卫只是“丢掉晚到的结果”，服务端 Git 进程和网络请求继续跑。
- `src/client/panel/hooks/useLiveUpdates.ts:128-197` 的 700ms poll 没有 in-flight 限制，Host 一卡就不断堆叠 `watch` 请求。
- `src/host/suggest.ts:637-694` 的 60 秒 deadline 只调用 `controller.abort()`；provider 不尊重 signal 时，`for await` 可以永久挂起，输出字符串也无上限增长。

### 8. 错误文本无界返回、凭据/路径未统一脱敏

- `src/host/git/remotes.ts:181-189` 的 `runRemote` 把 stdout+stderr 原始拼接后塞进 `GitGraphError`；`gitOrThrow` 同样塞原始 stderr/stdout，最大可到输出上限。
- 客户端 `src/client/git/format.ts:226-256` 的 `errorText` 对未映射 code 直接返回 `failure.message`，会显示到 UI/Toast；错误里可能包含绝对路径、远端 URL 中的 token/凭据或大段输出。
- `src/host/git/remotes.ts:36-69` 的 `readRemotes` 把含 userinfo/query token 的完整 URL 发给浏览器并显示在表单里。
- `src/host-entry.ts:150-174` 的 `dispatch` 对非 `GitGraphError` 直接记录原始 `error.message` 并返回 500；Node 文件错误通常带绝对路径，和“日志不泄露绝对仓库路径”的承诺不符。

### 9. 性能模型的规模上限很脆

- 状态读取是整仓库 `status --porcelain=v2 --untracked-files=all -z`（`src/host/git/status.ts:161-168`），每 5 秒轮询、扫描工作树；大仓库/大量未跟踪文件直接触及 16MB cap 后整个 status 报错，而不是降级。
- `repository-sync-states` 对最多 50 个仓库每仓库跑 `status + remote -v` 两条 Git，6 并发分批（`src/host/rpc.ts:249-270`），打开 Repositories 分区就是上百个 Git 子进程。
- watcher 对仓库根做递归 `fs.watch`，没有排除 `node_modules`/`.git` 等大目录（`src/host/watch/registry.ts:214-269`）。monorepo 很容易耗尽 inotify watch。
- history 用 offset 分页，每次重新 `git log --skip N`（`src/host/git/history.ts:47-64`），越往下翻越贵且引用变化会造成偏移重复/漏行；客户端把已加载提交无限追加并渲染 DOM。

### 10. “Session-scoped” 不是鉴权

路由层只要求 owner Peer + 本地 trust fence；`src/host/session.ts:21-56` 的 `resolveSessionDirectory` 接受任意 `sessionId` 并查 Session，没有把请求者绑定到该 Session。`repoId` 只是“这个 session 的目录表里的 id”，调用者换一个 sessionId 就能拿另一个 Session 的 repositories/status/output，甚至清它的日志或改它的仓库（如果 owner Peer 本身代表多个用户/远程连接，这就是越权）。本地单用户模型下风险有限，但文档和 spec 把“Session 私有”写得像安全边界，属于过度承诺。

---

## P2：工程治理、测试与文档的结构性问题

### 11. 测试很多，但真正关键的路径被“自造世界”遮住了

- 83 个测试文件、约 3.66 万行测试，产品源码约 3.2 万行。核心 UI 测试跑在自造的 `test/support/mini-react.ts`（1200+ 行）和 `test/support/ui-panel.ts` 上，不经过真实 React 调度、StrictMode、浏览器 CSS/布局/焦点/默认行为。
- `scripts/verify-contract.ts:109-143` 注释明确说 “never renders”，React 是假的；`scripts/prepare-contract.ts:12-20` 只安装 DSH `0.3.0-rc.4`，而包声称支持 `>=0.2.2-rc.5 <0.4.0-0`。React 18 分支、0.2.2 admission fallback、Windows 路径/进程组基本都靠单测假数据过关。
- CI 只跑 `ubuntu-latest`（`.github/workflows/check.yml`），但源码里有大量平台分支（`process.platform`、symlink、Windows drive、进程组、O_NOFOLLOW）。macOS/Windows 从没真正 CI 过。
- 很多测试断言源码字符串或实现细节，例如 `test/tooling.test.ts:51-82` 用正则检查 `scripts/build.ts` 的配置文字；重构工具链就要改测试，价值低于维护成本。
- 1108 项测试全绿，却漏掉了上面 4 个真实 Git 复现的 P0。这说明测试数量掩盖了测试有效性问题。

### 12. 门禁和文档治理明显过度设计，且门禁没有约束住真正的大文件

- `AGENTS.md` 11KB、`docs/ARCHITECTURE.md` 62KB、`docs/STYLE.md` 10KB、`spec.md` 29KB 加 14 个 requirement 文件、自造 CSS Modules 转译器 `scripts/css-modules.ts`、自造架构 AST 门禁、hook 治理基线、样式所有权门禁。这个体量已经接近一个小型 IDE 插件的完整流程，远超一个 Git 侧栏的复杂度。
- hook 基线给超标者记白名单（`test/support/hook-baseline.ts:24-55`），其中 `GitPanel` 22 个直接 hook 调用、`useRemoteActions` 21 个返回成员、`usePanelSurfaces` 19 个、`useChangeActions` 319 行/183 行/13 成员都被“批准”存在；而 `test/support/hook-shape.ts:53-68` 只量 `panel/hooks/` 和 `GitPanel`，930 行的 `src/client/panel/views/ScmToolbar.tsx` 与 714 行的 `src/client/panel/GitPanel.tsx` 本体几乎不受该规则约束。门禁存在感很强，但对最该拆的 UI 与组装层开了天窗。

### 13. 可访问性和交互细节远没有测试宣称的那么“打磨过”

- `src/client/panel/rows.tsx:159-190` 的 `role="button"` 行内部嵌多个真实 `<button>`（stage/unstage/discard），混杂交互元素，键盘 Enter/Space 冒泡可能同时触发行打开 diff 和内部动作按钮。
- `src/client/panel/menu-popover.tsx:54-83` 的 `useMenuDismiss` 只处理 Esc 和外部点击，没有菜单打开后聚焦首项、上下方向键、Home/End、typeahead；`role="menu"`/`menuitem` 语义和实际键盘模型不匹配。
- `src/client/panel/FloatingPanel.tsx:41-72` 用 `role="alertdialog"` 却没有 `aria-modal`、没有焦点陷阱、没有背景 inert，Escape 只绑在内部 div 的 onKeyDown 上；焦点离开后 Esc 对表单无效。确认对话关闭也不统一恢复焦点（picker/ref 有手动恢复，confirm 基本没有）。
- Source Control 菜单嵌套三四层、几十行挤在一个下拉里，“可发现性”和操作效率都不好；当前分支在 picker 中仍可点但被静默 no-op，属于欺骗性交互。

### 14. 文档与发布事实存在不一致

- README 写“no shell, no saved credentials”，但实际 Git hooks/fsmonitor/credential helpers/transports 都能执行命令或使用凭据：`README.md`、`README.zh.md`。
- `CHANGELOG.md:20-22` 宣称输出上限与超时分开报告，但实现是 `git-unavailable`，见第 6 点。
- 中英文 README 结构已经漂移；仓库里还留着未被引用/发布的 `screenshots.json`、`assets/icon-180.png` 等陈旧资产。
- `scripts/prepare-contract.ts` 每次从 npm 网络安装未锁定的传递依赖（只固定直接包版本、`--package-lock=false`），却把它叫做 contract gate；可复现性不如主 lockfile。

---

## 建议的真实修复顺序

1. **先修数据完整性 P0**：把 discard/unstage 的 API 拆成明确的 index/worktree 操作；重命名、新建已暂存文件、部分暂存文件全部用真实 Git fixture 覆盖。不要先改文案或加门禁。
2. **再修 Git 执行边界**：清洗 Git 环境变量，读取命令禁 `fsmonitor`，明确 hooks 策略；把 spawn 失败/超时/输出超限/普通退出失败做成结构化错误码，统一所有调用方；限制并脱敏错误文本。
3. **修状态与并发**：panelId 改随机不可猜测且按 session 隔离；watcher 订阅不可被旧 unwatch 竞态破坏；仓库切换立即清空旧 graph/references；给 fetch 增加 AbortSignal 和超时，轮询加 in-flight 保护；历史分页改游标或至少限制总行数。
4. **补真实世界的测试**：至少一个 Playwright/真实浏览器 smoke（真实 React、两个标签页、丢弃/重命名、右键菜单、picker 键盘、Escape/焦点、主题）；contract matrix 覆盖 0.2.2 与 0.3；CI 增加 Windows/macOS。删掉断言源码字符串的伪测试，保留行为测试。
5. **最后再砍复杂度**：减少嵌套菜单和巨型 hook/视图，收紧或删除形式主义门禁，对齐 README/spec/changelog。否则继续加门禁、加文档、加自造测试框架，只会让工程体量继续膨胀，而用户第一次在重命名文件上点“放弃更改”时，就会发现地基是空的。

---

## 附：审查中可复用的探针命令思路

以下操作均在临时 Git 仓库中执行，不依赖本仓库工作树：

- **部分暂存文件放弃测试**：新建文件并提交 → 修改、暂存 → 再修改 → 执行 `git restore --source=HEAD --staged --worktree -- <path>`，观察暂存内容是否一起丢失。
- **新建已暂存文件放弃测试**：新建文件 `git add` 后再改 → 执行同一命令，观察文件是否从工作区消失。
- **重命名取消暂存测试**：`git mv old new` → 执行 `git restore --staged -- new`，观察是否留下 `D old + ? new`。
- **diff 解析测试**：构造包含删除 `-- foo` 和新增 `++ bar` 的 hunk，调用 `parseUnifiedDiff` 检查 additions/deletions 是否为 0。
- **fsmonitor 自动执行测试**：在临时仓库设置 `core.fsmonitor` 指向写标记文件的脚本，执行 `git status --porcelain=v2`，确认标记文件生成。
- **GIT_DIR 透传测试**：准备 a/b 两个仓库，设置 `GIT_DIR=/path/to/b/.git` 后在 a 中执行 `git status`，观察其使用 b 的索引/对象。
- **输出超限分类测试**：在临时仓库提交 17MiB 文本文件，运行插件 `runGit(repo, ['show', 'HEAD:big.txt'])`，确认返回 `ERR_CHILD_PROCESS_STDIO_MAXBUFFER` 后 `gitOrThrow` 却报 `git-unavailable`。
