# 为 dsh-git-sidepanel 贡献代码

**中文** · [English](CONTRIBUTING.md)

`dsh-git-sidepanel` 是 DeepSeek Harness（DSH）Web GUI 的 Git 源代码管理侧栏。维护者设定方向并负责验收。

## 动手之前先问

新增设置、RPC 操作或宿主服务；任何把仓库内容送出本机的功能；任何删除或改动确认流程的改动——这些情况请先开
issue，而不是直接交成品补丁。

## 环境与命令

使用 Node ≥ 24.21 以及 `packageManager` 锁定的 pnpm。所有临时输出放在被忽略的 `.temp/` 下（缓存与浏览器在
`.temp/cache/`，专用真实 DSH 安装、数据与运行文件在 `.temp/dsh-test/`，Playwright 输出在 `.temp/e2e/`）。在 DSH 的 Linux `workspace-write` 沙箱下，安装命令前加 `XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime"`。

```bash
pnpm install --frozen-lockfile
pnpm build          # 生成 index.js、client.js 与本地 source map（被忽略）
pnpm check          # 类型检查、Biome、node:test、构建新鲜度（只读）
pnpm test           # 先构建，再跑便携测试套件
pnpm test:dsh       # 真实 DSH Host 集成测试（需要专用 DSH）
pnpm e2e:install    # 一次：把 Playwright Chromium 安装到 .temp/cache/ms-playwright
pnpm test:e2e       # 重建产物，再运行真实 DSH Chromium E2E
node --import tsx scripts/prepare-contract.ts --profile 0.3
DSH_ROOT="$PWD/.temp/dsh-contract/0.3" pnpm verify:contract --profile 0.3
```

`pnpm check` 不会重建，先运行 `pnpm build`；生成的入口与 source map 被 Git 忽略，切勿手改。
真实 DSH 套件需要 `DSH_TEST_INSTALL_DIR`（专用的 DSH 0.3.x 副本，包含
`node_modules/@deepseek-ai/dsh/lib/bin.js`）与 `DSH_TEST_HOME`（专用数据根目录）。从已有安装复制副本：
`node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <DSH install root>`；源目录只读，默认目标为
`<DSH_TEST_HOME>/../install`（`--install`、`--home` 与 `--force` 可覆盖）。变量缺失、版本不在 0.3.x 范围，
或路径指向日常安装或 `~/.dsh` 时会明确失败并给出 provision 说明，绝不回退或静默跳过。可选变量为
`DSH_TEST_NODE`（或 `DSH_NODE_EXECUTABLE`）、`DSH_TEST_KEEP=1`、`DSH_TEST_STARTUP_TIMEOUT_MS` 与
`DSH_TEST_STOP_TIMEOUT_MS`。两个套件都加载构建产物；`pnpm test:dsh` 需先运行 `pnpm build`，
`pnpm test:e2e` 会在启动 Playwright 前自行重建。`pnpm verify:contract` 必须显式传入 `--dsh-root <路径>` 或设置 `DSH_ROOT`，
不会猜测安装位置；`prepare-contract.ts` 把 `scripts/contract/0.3/` 中提交的模板复制到
`.temp/dsh-contract/0.3` 并运行 `npm ci`。动到注册、上下文菜单或 Slot 契约时运行 0.3 profile，跑不了的
检查要说明，不能写成已验证。

## 改动放在哪里

宿主与 Git 操作在 `src/host/`，浏览器代码在 `src/client/`，线上契约在 `src/shared/`。移动跨模块逻辑前先读
[架构说明](docs/ARCHITECTURE.md)，尤其是[目录地图](docs/ARCHITECTURE.md#directory-map)与
[依赖方向](docs/ARCHITECTURE.md#dependency-direction)。用户可见行为写进[项目 spec](.spec-driven-dev/dsh-git-sidepanel/spec.md) 与 README。

## 代码约定

- 两空格缩进、单引号、不写分号、不用制表符；注释用英文；导出写简短 JSDoc。所有可见字符串都经
  `ctx.locale.bind('gitSidepanel')`，`en.ts` 与 `zh.ts` 的 key 和占位符一致；面板上不出现英文原文、裸错误码或绝对路径。
- 样式使用标准 CSS Modules，由 Lightning CSS 编译；见[样式指南](docs/STYLE.md)。`<Component>.module.css`
  与组件放在一起，共享原语在 `src/client/styles/`，通过类映射配合 `cx` 使用，使用宿主 `--dsw-*` token 与
  `.row` 几何；菜单触发器保持键盘可达。
- 运行时依赖只保留 `@deepseek-ai/schemastery`，且只有 `src/host/config.ts` 导入它；不要改 `./client` 等入口名。
  新增客户端 external 前先看 `engines.dsh` 与模块表上限。
- 绝不在组件或 hook 的 render 体内写 ref 的 `current`；异步守卫取自 `src/client/panel/hooks/guards.ts`。

## 测试

单元、宿主与渲染 UI 测试只用 `node:test`——不要引入另一个测试框架。纯单元测试不依赖构建、DOM 或 Git；
路由测试使用真实的临时 Git 仓库，并在 `after()` 清理。优先先写会失败的回归测试，不要为了让改动通过而弱化行为
断言。进程内路由测试只保留真实 Host 无法按需触发的边界、错误路径与失败/竞态注入，不重复
`test/dsh` 已覆盖的行为。测试分为四层：

- **纯单元**测试覆盖规则，不依赖构建、DOM 或 Git 进程。
- **jsdom 渲染 UI** 在 `test/ui/*.test.ts` 中通过真实 jsdom 文档、真实 React 19 与 ReactDOM
  （`createRoot`、`act`）挂载构建产物。断言角色、ARIA、焦点与 DOM 结果；扩展共享支持代码，不要伪造
  React 状态。保留替身只用于注入真实 Host 无法按需触发的确定性失败与竞态，不能用来替代真实 Host
  行为。jsdom 菜单测试只保留最小 recorder/capture seam 与插件纯逻辑；宿主菜单手势、排序、禁用、
  焦点恢复与原生 Toast 由 `test/e2e/menus.spec.ts` 与 `test/e2e/panel.spec.ts` 覆盖。
  `test/support/fixtures.ts` 只提供 jsdom 渲染输入。
- **真实 DSH Host 集成** 在 `test/dsh/*.test.ts`（`pnpm test:dsh`）中用 `node:test` 针对每次运行启动的
  专用真实 DSH 0.3.x 实例、链接本检出目录的 `git-sidepanel-test` profile 与临时 Git 仓库运行。它需要
  上述 `DSH_TEST_INSTALL_DIR`、`DSH_TEST_HOME` 与构建后的产物。
- **真实 DSH 端到端** 在 Playwright `test/e2e/*.spec.ts` 中用真实 Chromium 驱动真实 DSH 页面、主题与
  菜单，辅助文件在 `test/e2e/support/{page,repo}.ts`。每个 spec 各自启动专用的真实 DSH 实例与临时 Git
  仓库。`pnpm test:e2e` 先重建产物，把输出留在 `.temp/e2e/artifacts`，缺少 Chromium 时给出安装命令并
  失败。不要用文本匹配检查作者编写或生成的 CSS；CSS Module 编译由
  `test/css-modules.test.ts` 覆盖。
- `0.3` 契约 profile 用提交的 `scripts/contract/0.3/package.json` 与 `package-lock.json` 锁定受支持的
  0.3 DSH 线，绝不手工解析版本。`verify:contract` 用该 profile 的真实 React/ReactDOM 渲染已注册组件，
  并检查 0.3 Host 的准入形状。CI 在 Ubuntu（Node 24/26）、Windows 与 macOS（Node 24）运行
  `pnpm build && pnpm check`，并在 Ubuntu 运行 0.3 契约 job、真实 DSH Host 集成与浏览器 E2E；脚本与
  测试要能在三个平台运行。

## 安全与隐私

把每个路径、差异、文件名和模型回答都当成不可信输入。

- **保持信任栅栏紧闭。** 两条路由都由 [http/trust.ts](src/host/http/trust.ts) 守卫：bundle 请求头、未经代理的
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
- 打开 PR 之前：用 `pnpm build` 重新生成产物；`pnpm check` 通过；动过边界时 0.3 契约 profile 通过；改到
  Host 路由时 `pnpm test:dsh` 通过，改到交互、焦点或样式契约时 Playwright E2E 通过；中英文 README、
  项目 spec 与 `CHANGELOG.md` 都与代码一致。

## 发版

维护者负责发版。预览版是同一个包的预发布版本，绝不是第二个包、第二个索引源或第二条目录条目。

- **只有一个包名。** 只发布 `dsh-git-sidepanel`；不要创建 `-dev` 包或第二条插件索引条目。`main` 是唯一长期
  分支，改动落在短命分支上，合并后删除。
- **正式版用 `X.Y.Z`。** 在同一个改动里更新 `version` 与 [CHANGELOG.md](CHANGELOG.md)，重新生成被忽略的产物，
  手动 `pnpm publish`（`prepublishOnly` 会运行 `pnpm build && pnpm check`），再推送 `vX.Y.Z`。
  [Release workflow](.github/workflows/release.yml) 会对锁定的 0.3 profile 重跑契约检查、构建与 `pnpm check`，
  然后用该版本的 changelog 段落创建 GitHub Release；门禁或契约检查失败会中止。不要手动创建 release。改变分发
  内容时同步更新 [LICENSE](LICENSE) 与 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
- **预览版用 `X.Y.Z-dev.N`**，手动 `pnpm publish --tag dev` 发布并打上 `vX.Y.Z-dev.N` tag；工作流会把它标为
  pre-release。`latest` 始终指向最新正式版——每次发布后用 `npm dist-tag ls dsh-git-sidepanel` 确认；不要给
  已发布的版本重打 tag 或重新发布，递增 `N` 即可。工作流不需要 npm 凭据；重试时从 Actions 页面针对已有 tag
  运行，release 正文原地更新。
- **`engines.dsh` 描述该版本实际能跑的 Host 线。** 写给尚未发布 DSH 线的预览版不要在管理器或 Discover 中宣传，改为引导读者从源码目录安装；安装章节要说明预览版怎么取得（版本列表或安装参数里的确切版本号）。
