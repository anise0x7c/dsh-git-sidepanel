# 为 dsh-git-sidepanel 贡献代码

**中文** · [English](CONTRIBUTING.md)

`dsh-git-sidepanel` 是 DeepSeek Harness（DSH）Web GUI 的 Git 源代码管理侧栏。维护者设定方向并负责验收。

## 动手之前先问

新增设置、RPC 操作或宿主服务；任何把仓库内容送出本机的功能；任何删除或改动确认流程的改动——这些情况请先开
issue，而不是直接交成品补丁。

## 环境与命令

使用 Node ≥ 24.21 以及 `packageManager` 锁定的 pnpm。所有临时输出放在被忽略的 `.temp/` 下
（缓存在 `.temp/cache/`）。在 DSH 的 Linux `workspace-write` 沙箱下，安装命令前加
`XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"`。
若机器上还没有 pnpm，先执行一次 `npm i -g pnpm@12.26.0`。

```bash
pnpm install --frozen-lockfile
pnpm build          # 生成 index.js、client.js、client.*.js chunk 与本地 source map（被忽略）
pnpm check          # 类型检查、Biome、node:test、构建新鲜度（只读）
pnpm test           # 先构建，再跑 node:test 套件
pnpm dev            # 串行重建 chunk 与入口并监视两侧；Host 改动仍需重启
```

`pnpm check` 不会重建，先运行 `pnpm build`；生成的入口、chunk 与 source map 被 Git 忽略，切勿手改。
修改源码后重新运行 `pnpm build`。Host 侧的改动需要重启 Host 才会生效；浏览器侧的更新取决于
当前 DSH Web 的开发/重载设置。页面没有更新时刷新页面并核对实际提供的入口与 chunk 产物，不要另起服务器。
chunk 变化会改变写入 `client.js` 的摘要，因此陈旧页面需要重新加载入口才能取得新 chunk。

## 改动放在哪里

宿主与 Git 操作在 `src/host/`，浏览器代码在 `src/client/`，仅类型的线上契约与纯运行时共享模块
（如有界失败文案脱敏）在 `src/shared/`。移动跨模块逻辑前先读[架构说明](ARCHITECTURE.md)，
尤其是[目录地图](ARCHITECTURE.md#directory-map)与
[依赖方向](ARCHITECTURE.md#dependency-direction)。用户可见行为写进[项目 spec](../.spec-driven-dev/dsh-git-sidepanel/spec.md) 与 README。

## 代码约定

- 两空格缩进、单引号、不写分号、不用制表符；注释用英文；导出写简短 JSDoc。所有可见字符串都经
  `ctx.locale.bind('gitSidepanel')`，`en.ts` 与 `zh.ts` 的 key 和占位符一致；面板上不出现英文原文、裸错误码或绝对路径。
- 样式使用标准 CSS Modules，由 Lightning CSS 编译；见[样式指南](STYLE.md)。`<Component>.module.css`
  与组件放在一起，共享原语在 `src/client/styles/`，通过类映射配合 `cx` 使用，使用宿主 `--dsw-*` token 与
  `.row` 几何；菜单触发器保持键盘可达。
- `@deepseek-ai/schemastery` 作为 peer 依赖由 DSH 宿主提供（本地检查用 dev 依赖），且只有
  `src/host/config.ts` 导入它；不要改 `./client` 等入口名。新增客户端 external 前先看 `engines.dsh`
  与模块表上限。
- 绝不在组件或 hook 的 render 体内写 ref 的 `current`；面板的读写、中止与过期应答检查由 read/write runtime 负责，不要放在 hook 中。

## 测试

测试套件刻意保持小规模、只在本机运行：`node:test` 文件由 `pnpm test` 与 `pnpm check`
执行，不依赖浏览器、DSH 安装或额外的测试框架。优先先写会失败的回归测试，不要为了让改动
通过而弱化行为断言。

- `test/git-rules.test.ts` 覆盖最容易出错的纯 Git 解析与提交图规则。
- `test/host.test.ts` 在环回 RPC 路由上用真实的临时 Git 仓库跑主要 Host 流程：发现、状态、
  暂存、提交、历史与差异、分支与标签、stash、远程、fetch/pull/push/sync、初始化与克隆。
- `test/safety.test.ts` 守住关键安全边界：信任栅栏、Session 与仓库身份范围、Git 进程隔离、
  形似选项的输入、脱敏与有界失败文案。
- `test/support/git-repo.ts` 与 `test/support/host.ts` 是仅有的共享辅助文件：临时 Git 仓库与
  最小环回 Host。测试在 `after()` 中清理。

保持这个规模。只在保护核心 Host 行为、安全边界或少量易错纯规则的地方加测试；不要把 UI、
实时刷新、AI 提交或浏览器测试加入每个 PR 的固定门槛。

**手动检查。** 改动界面或交互、以及准备发版时，在已安装的 DSH 中手动检查：

- 打开面板，检查主题与语言；
- 首次打开 Git 标签页、差异标签页与插件详情页的「设置」标签页，确认每个界面只在打开时按需请求自己的 chunk
  （而不是在插件启动时），并在内容出现前显示本地化加载状态；
- 让一个 chunk 加载失败（例如拦截或临时移除对应文件、中断请求），确认显示本地化失败文案与重试按钮，
  同时其他标签页、指南入口、快捷键与菜单仍可使用；恢复 chunk 后点击重试；
- 在 chunk 加载完成前关闭界面，确认迟到的结果被忽略；
- 修改面板、差异或设置表单的源码或样式后，等待 `pnpm build`（或一次完整的 `pnpm dev` 重建）结束，
  刷新或热更新现有页面，确认浏览器请求了新的 chunk 与更新后的 `client.js` 修订，且改动生效；
- 切换仓库；
- 走一遍暂存、丢弃与提交；
- 查看差异与提交图；
- 打开分支和远程菜单，并试一次同步；
- 在插件外修改文件，确认面板会自动更新（必要时用刷新）。

CI 在单个 Ubuntu job（Node 24）上运行 `pnpm build && pnpm check`；脚本与测试要能在
Linux、Windows 与 macOS 运行。

## 安全与隐私

把每个路径、差异、文件名和模型回答都当成不可信输入。

- **保持信任栅栏紧闭。** 两条路由都由 [http/trust.ts](../src/host/http/trust.ts) 守卫：bundle 请求头、未经代理的
  环回 socket、环回 Host 头与同源标记。绝不要用新路由、代理路径或 CORS 例外放宽它。
- **会话 ID 是寻址，不是鉴权。** Host 的 owner Peer 准入与本地信任栅栏才是调用方边界。会话 ID 与 Host 分配的
  仓库标识是目录与日志命名空间；受信本地 Peer 可以访问它知道的任意会话，所以不要把它们描述成按会话的鉴权，也
  不要把插件当作多用户共享 Host 上的隔离机制。
- **绝不从浏览器接收仓库路径。** 宿主从会话解析仓库；Git 走参数向量，绝不经过 shell。执行器会丢弃继承的
  `GIT_*` 变量并禁用 `core.fsmonitor`，不要新增绕过它的 Git 调用路径。本地钩子、凭据助手和传输方式仍属于受
  信任的用户配置。仓库内容留在本机，除非这个功能明确就是关于外发它；那需要维护者同意、指南里的一行说明、尺寸
  上限，以及对明显密钥文件的本地过滤，摘录只能发往配置好的模型提供方。
- **不要删掉确认却不补替代。** 丢弃、全部暂存或冲突中提交，要么保留显式确认，要么补一个同等可见的守卫；过期
  的暂存判断必须失败关闭。用稳定错误码与本地化文案报告失败，并且不得让仓库停在半改状态却不说明。

## 拉取请求（PR）

- 一个 PR 只做一件事。写清用户可见的变化、失败状态、验证了什么、哪部分无法验证，并附上跑过的命令。
- 提交信息用 Conventional Commits，主语用祈使句，例如
  `feat(panel): add a More actions menu to the branch toolbar`；基于 `main` 变基，不要改版本号或推 tag。
  审阅前 CI 必须全绿；AI 辅助的工作必须按 [AI-DECLARATION.md](AI-DECLARATION.md) 声明，机器翻译的指南必须通读。
- 打开 PR 之前：用 `pnpm build` 重新生成产物；`pnpm check` 通过；改到界面、交互或发布产物时
  按上面的手动检查清单验证；中英文 README、项目 spec 与 `CHANGELOG.md` 都与代码一致。

## 发版

本仓库不遵循 SemVer 或任何其它版本规范；版本号和发版时机完全由维护者凭个人喜好决定，major/minor/patch 数字不附带兼容性承诺，也不代表改动大小；下面只固定版本号字符串格式与发布流程。

维护者负责发版。预览版是同一个包的预发布版本，绝不是第二个包、第二个索引源或第二条目录条目。

- **只有一个包名。** 只发布 `dsh-git-sidepanel`；不要创建 `-dev` 包或第二条插件索引条目。`main` 是唯一长期
  分支，改动落在短命分支上，合并后删除。
- **正式版用 `X.Y.Z`。** 在同一个改动里更新 `version` 与 [CHANGELOG.md](CHANGELOG.md)，重新生成被忽略的产物，
  手动 `pnpm publish`（`prepublishOnly` 会运行 `pnpm build && pnpm check`），再推送 `vX.Y.Z`。
  [Release workflow](../.github/workflows/release.yml) 会重跑构建与 `pnpm check`，然后用该版本的
  changelog 段落创建 GitHub Release；门禁失败会中止。不要手动创建 release。改变分发内容时同步更新
  [LICENSE](../LICENSE) 与 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
- **预览版用 `X.Y.Z-dev.N`**，手动 `pnpm publish --tag dev` 发布并打上 `vX.Y.Z-dev.N` tag；工作流会把它标为
  pre-release。`latest` 始终指向最新正式版——每次发布后用 `npm dist-tag ls dsh-git-sidepanel` 确认；不要给
  已发布的版本重打 tag 或重新发布，递增 `N` 即可。工作流不需要 npm 凭据；重试时从 Actions 页面针对已有 tag
  运行，release 正文原地更新。
- **`engines.dsh` 描述该版本实际能跑的 Host 线。** 写给尚未发布 DSH 线的预览版不要在管理器或 Discover 中宣传，改为引导读者从源码目录安装；安装章节要说明预览版怎么取得（版本列表或安装参数里的确切版本号）。
