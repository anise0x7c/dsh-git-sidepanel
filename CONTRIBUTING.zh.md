# 为 dsh-git-sidepanel 贡献代码

**中文** · [English](CONTRIBUTING.md)

`dsh-git-sidepanel` 是 DeepSeek Harness（DSH）Web GUI 的 Git 源代码管理侧栏。
维护者设定方向并负责验收。环境准备、命令与每道门禁检查什么见
[开发](README.zh.md#开发)；本指南只写压在它们之上的规则。

## 动手之前先问

以下情况请先开 issue，而不是直接交一份成品补丁：

- 新增设置、RPC 操作或宿主服务；
- 任何把仓库内容送出本机的功能；
- 任何删除或改动确认流程的改动。

## 改动放在哪里

动逻辑跨模块边界之前先读[架构说明](docs/ARCHITECTURE.md)，它的
[目录地图](docs/ARCHITECTURE.md#directory-map)与
[依赖方向](docs/ARCHITECTURE.md#dependency-direction)决定新代码的归处。宿主与
文件操作在 `src/host/`，浏览器代码在 `src/client/`，线上契约在 `src/shared/`。
用户看到的东西写进[项目 spec](.spec-driven-dev/dsh-git-sidepanel/spec.md)与
README 概览，不要写进 `docs/ARCHITECTURE.md`。

## 改动流程

1. **改所属模块。** 遵循下面的约定；不要为了绕开测试就跨运行时边界。
2. **重新生成产物。** 用 `pnpm build`。产物被 Git 忽略，只随 npm 包发布——切勿
   手改，也不要改入口名。
3. **成对更新文档。** [README.md](README.md) 配 [README.zh.md](README.zh.md)，
   同步[项目 spec](.spec-driven-dev/dsh-git-sidepanel/spec.md)，再加一条
   [CHANGELOG.md](CHANGELOG.md) 记录。
4. **跑 `pnpm check`**；动到注册、上下文菜单或 Slot 契约时再加
   `pnpm verify:contract`。运行时显式传入 `--dsh-root <路径>` 或设置
   `DSH_ROOT`，检查不会猜测安装位置。CI 会把固定版本的公开 DSH 注册表包安装到
   `.temp/dsh-contract`，在便携门禁之后运行同一项契约检查，失败会阻断流程。
   本地后一条跑不了就说明，不要写成已验证。

## 在运行中的 GUI 里验证

门禁全绿不等于面板渲染正确。使用现有的 Web GUI，不要另起服务器，并确认服务端
提供的就是你构建的 bundle：`/plugins/events` 的 `graph.entries` 里有本插件的
`url` 与 `rev`，拿来对照即可。

改过的交互和它邻近的交互都要冒烟测试——菜单改动意味着指针与键盘两种调用方式、
作用在选中行上的动作、以及关闭后的焦点。如果你无法操作页面，就报告手上的证据
（产物、Slot 状态、契约检查），把点查留给审阅者。

## 代码约定

- 两空格缩进、单引号、不写分号、不用制表符；注释用英文；导出写简短 JSDoc。
- 所有可见字符串都经 `ctx.locale.bind('gitSidepanel')`，key 在 `en.ts` 与 `zh.ts`
  里同时存在且占位符一致。不要有英文原文、裸错误码或绝对路径出现在面板上。
- 样式用 `--dsw-*` token；`.dshgg-row` 负责行高、内边距、hover 与焦点环。菜单
  触发器保持键盘可达。
- 运行时依赖只保留 `@deepseek-ai/schemastery`：DSH 用它校验插件导出的
  `Config`，且只有 `src/host/config.ts` 可以导入（架构门禁同时约束这两点）。
  新增客户端 external 前先看 `engines.dsh` 与模块表上限。

## 测试

只用 `node:test`——不引入第三方测试框架，也不引入 DOM 库。

- 纯规则：单元测试，不需要构建、DOM 或 Git 进程。
- 宿主行为：真实 Git 夹具，在模块级 `after()` 里清理。
- 渲染行为：`test/ui/<surface>.test.ts`，通过
  [ui-panel](test/support/ui-panel.ts) 挂载；扩展
  [mini-react](test/support/mini-react.ts)，不要去摸组件内部。
- 替身照抄真实宿主的载荷与顺序，从
  [fake context](test/support/fake-ctx.ts) 起步。

优先先写会失败的回归测试；不要为了让改动通过而弱化断言，也不要把有意的架构违规
改成通过用例。覆盖失败状态：新操作要有错误码、中止路径、空输入与超大输入的测试；
新交互要有它禁用的状态、以及它绝不能覆盖的状态的测试。

## 安全与隐私

把每个路径、差异、文件名和模型回答都当成不可信输入。

- **保持信任栅栏紧闭。** 两条路由都由 [http/trust.ts](src/host/http/trust.ts)
  守卫：bundle 自带的请求头、未经代理的环回 socket、环回 Host 头、同源标记。
  绝不要新增会放宽它的路由、代理路径或 CORS 例外。
- **会话 ID 是寻址，不是鉴权。** Host 的 owner Peer 准入与本地信任栅栏才是调用方
  边界。会话 ID 与 Host 分配的仓库标识是目录与日志的命名空间；受信本地 Peer 可以
  访问它知道的任意会话，所以不要把二者描述成按会话的鉴权，也不要把插件当作多用户
  共享 Host 上的隔离机制提供。会话标签仍然用于区分输出行、监听订阅与仓库标识，避免
  跨面板误伤。
- **绝不从浏览器接收仓库路径。** 宿主从会话解析仓库；Git 走参数向量，绝不经过
  shell。执行器会丢弃继承的 `GIT_*` 变量并禁用 `core.fsmonitor`，不要新增绕过它
  的 Git 调用路径。本地钩子、凭据助手和传输方式仍属于受信任的用户配置。
- **仓库内容留在本机**，除非这个功能明确就是关于外发它。那需要维护者同意、指南里
  的一行说明、尺寸上限，以及对明显密钥文件的本地过滤；摘录只能发往配置好的模型
  提供方。
- **不要删掉确认却不补替代。** 全暂存、丢弃、在合并冲突中提交，要么保留显式确认，
  要么补一个同等可见的守卫。过期的暂存判断必须失败关闭。
- **用稳定错误码与本地化文案报告失败**，并且不得让仓库停在半改状态却不说明。

## 拉取请求（PR）

- 一个 PR 只做一件事。一个功能、一个被改的默认值、一个被删的确认框，就是三个 PR。
- 写清用户可见的变化、失败状态、你验证了什么、哪部分你无法验证，并附上跑过的命令。
- 提交信息用 Conventional Commits，主语用祈使句，例如
  `feat(panel): add a More actions menu to the branch toolbar`；基于 `main` 变基。
  不要改版本号或推 tag。
- 审阅前 CI 必须全绿。
- 欢迎 AI 辅助的工作，但必须按 [AI-DECLARATION.md](AI-DECLARATION.md) 声明。机器
  翻译的指南必须通读：改动了已记录行为的翻译就是缺陷。

### 审阅看什么

| 维度 | 问题 |
| --- | --- |
| 范围 | 是不是只做了一件事？ |
| 行为 | 改动与它的失败状态写清了吗？ |
| 安全 | 放宽了栅栏、把内容送出本机，还是删掉了守卫？ |
| 测试 | 覆盖了失败状态，还是只有正常路径？ |
| 文档 | 中英文指南与 changelog 是否与代码同步？ |
| 产物 | 是否由源重新生成并通过 `pnpm check`？ |
| 规范 | locale key、`--dsw-*`、`.dshgg-row`、键盘可达性？ |

## 发版

维护者负责发版。预览版是同一个包的预发布版本，绝不是第二个包、第二个索引源或
第二条目录条目。

- **只有一个包名。** 发布的就是 `dsh-git-sidepanel`。不要发布 `-dev` 后缀的包，
  也不要新增第二条插件索引条目：索引按包名去重，第二条会被当成另一个插件。
- **`main` 是唯一长期分支。** 改动落在短命分支上，进入 `main` 后即删除。一个只
  被 `main` 快进过去的 `dev/*` 分支本身不承载任何提交；哪些版本包含什么，tag 与
  changelog 已经说清了。
- **正式版用 `X.Y.Z`，由推送的 tag 发布。** `version` 与
   [CHANGELOG.md](CHANGELOG.md) 条目写在同一个改动里，重新生成产物（产物不进入
   Git），先手动 `pnpm publish`（`prepublishOnly` 会重建产物并运行
   `pnpm check`，注册表拿到的是打 tag 的那个状态），再推送 `vX.Y.Z` tag。
   [Release workflow](.github/workflows/release.yml) 接手后续：冻结安装、构建、
   `pnpm check`、安装固定版本的公开 DSH 注册表根并运行 `pnpm verify:contract`，
   最后用该版本的 changelog 段落创建 GitHub Release；门禁或契约检查失败会中止
   发布。不要手动创建 release。[LICENSE](LICENSE) 与
  [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) 要在改变分发内容的同一个改动里
  保持最新。
- **预览版用下一个正式版的预发布号** —— `X.Y.Z-dev.N` —— 手动
  `pnpm publish --tag dev` 发布并打上 `vX.Y.Z-dev.N` tag，同一个工作流再把它
  标为 pre-release。`latest` 必须始终指向最新的正式版：每次发布后用
  `npm dist-tag ls dsh-git-sidepanel` 确认；不要给已发布的版本重打 tag 或重新
  发布，递增 `N` 即可。
- **工作流不需要 npm 凭据。** 它只用 job 自带的 token 创建 GitHub Release，npm
  发布留在本地。重试时从 Actions 页面针对已有 tag 运行：release 正文原地更新。
- **`engines.dsh` 描述该版本实际能跑的 Host 线。** 版本范围不含当前宿主时，自带的
  管理器与 Discover 都会拒绝安装，所以写给尚未发布 DSH 线的预览版在那边装不上；
  不要在那里宣传它，改为引导读者从源码目录安装。
- **安装章节要说明预览版怎么取得** —— 插件的版本列表，或安装参数里的确切版本号。
  dist-tag 或参数形式变了，这句话要跟着改。

## 打开 PR 之前

- [ ] `pnpm check` 通过；动过边界时 `pnpm verify:contract` 也通过，并显式指定
  `--dsh-root` 或 `DSH_ROOT`。
- [ ] 产物来自 `pnpm build`。
- [ ] 中英文指南、changelog 与代码说法一致。
- [ ] 失败状态有测试；没有删守卫却不补替代。
- [ ] 声明了 AI 参与。
