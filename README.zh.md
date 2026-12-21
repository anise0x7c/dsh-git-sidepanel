# dsh-git-sidepanel

[![AI-DECLARATION: copilot](https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2)](https://ai-declaration.md)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/badge/license-MIT-3da639?labelColor=555)](LICENSE)

**中文** · [English](README.md)

![右侧栏中的源代码管理面板，以及旁边的提交图](assets/cover.zh.png)

一个类 VS Code 系编辑器风格的 Git 侧栏，提供你熟悉的工作流 😉。



## 功能

- **打磨过的 UI**: Code OSS 的 Git Graph; 沿用宿主的文件图标和类原生样式，
  使用原生 Toast，悬浮面板提供磨砂玻璃背景以及出入动画。
- **仓库创建与克隆**: 在没有 Git 仓库的文件夹中确认初始分支和对象哈希算法
  （SHA-1 或 SHA-256）即可新建仓库，不生成起始文件或初始提交；也可将远程仓库
  克隆到新文件夹。
- **多仓库与视图分区**: 工具栏菜单可以显示「存储库」分区，列出会话目录自身及其下最多
  四层的工作树，并按最近的包含关系缩进为树形层级（不显示辅助线）；行图标遵循 Code OSS，
  普通仓库使用仓库图标，子模块使用 archive 图标，链接工作树使用 worktree 图标；选中的
  普通仓库显示染色的选中仓库图标，选中的子模块或工作树保留各自图标并染色。父级仓库行
  还提供展开箭头，可收起或展开其子树。仓库列表只占一个可漫游的键盘 Tab 停靠点：方向键
  在行间移动，左右方向键收起或展开子树，或移到父级仓库或首个可见子级仓库，Home/End
  跳到首尾，上下文菜单键打开该行的操作。写操作运行期间，父级仓库的展开控件仍可点击并
  通过键盘操作，收起或展开子树不会选中仓库，也不会运行 Git。整个面板
  （状态、分支、提交图、差异与全部 Git 操作）可切换
  到任意发现的仓库；每个仓库行不再显示路径，并在更多操作菜单左侧提供一个自适应按钮：
  没有远程仓库、分离头指针或尚无提交时不显示；分支跟踪上游时执行同步，否则执行发布分支，
  需要时先切换到该行的仓库。工具栏选择器中的分支与跟踪上游的仓库行同步按钮都用上下箭头和
  数量显示领先/落后，所有同步动作统一使用双箭头图标，刷新使用单箭头。更多操作菜单仍可从
  行尾按钮或右键打开，可直接对该仓库执行源代码管理操作；工作区菜单与行菜单不提供「显示日志输出」，
  该入口保留在工具栏菜单中。即使「存储库」分区隐藏，面板仍会发现在会话目录下的仓库，
  并直接打开第一个发现的仓库，而不是显示「没有 Git 仓库」空状态。「存储库」、工作区、
  提交图三个分区可独立显示或隐藏（「存储库」默认隐藏）。工具栏用同一个选择器显示当前
  仓库与分支，打开后的浮动面板以两栏分别列出所有已发现的仓库与目标仓库的分支，两栏
  各自滚动，面板较窄时改为上下堆叠。顶部的筛选框同时过滤两栏，方向键、Home/End 可在
  列表内移动并跳过不可用的行，当前应用的仓库与当前分支都有标记；当前分支所在行标为
  当前但处于禁用状态，指针点击和键盘激活都无法触发它。选择仓库或分支立即生效，面板
  保持打开；点击「关闭」或按 Escape 只关闭面板。所有仓库操作都按 Host 分配的 ID 寻址。
- **AI 提交信息**: 一键根据改动生成提交信息；DSH 插件页中本插件组件的页面可以
  配置语言、模型、描述范围与补充指令。
- **菜单、提示与键盘访问**: 下拉菜单打开时聚焦第一个可用命令，可用方向键、Home/End
  和键入搜索在跳过不可用命令的同时移动，左右方向键原地展开或收起分组，按 Escape 将
  焦点交还触发器。**Checkout to...** 将本地与远程跟踪分支、标签直接列在各自标题下，
  打开一个 stash 选择器会收起其他已打开的同类选择器，同一份 stash 列表不会重复出现。
  打开的提示是模态对话框：后方界面不可交互且对辅助技术隐藏，Tab 与 Shift+Tab 被限制
  在打开中的提示内，Escape 在整份文档上生效（仅在空闲时取消，IME 组字时不取消），
  关闭后焦点回到打开它的控件或菜单触发器。每个更改行都有独立的选中按钮用于打开差异，
  因此行内的暂存、取消暂存和丢弃控件各自激活，不会顺带打开差异。
- **保持克制**: Git 在 Host 的 RPC 路由上以参数数组执行，不经过 shell。插件不保存
  凭据，执行时丢弃继承的 Git 专用环境变量，并禁用仓库配置的 fsmonitor 命令
  （包括状态轮询）。正常的本地 Git 配置仍然生效并属于本地信任边界：配置的
  钩子（hooks）、凭据助手和传输方式仍可能执行命令或使用已保存的凭据。路由位于
  Host 的 owner Peer 准入与本地信任栅栏之后；会话 ID 与仓库 ID 是寻址与目录
  命名空间，不是按会话的鉴权，因此任何能访问本地路由、知道某个会话 ID 的受信
  Peer 都可以访问该会话。不要把本插件当作多用户共享 Host 上的隔离机制部署。

## 界面截图

![整体效果](assets/full-ui-preview.png)

*右侧栏中的源代码管理标签页：工作区更改、提交框，以及带分支与标记徽标的
提交图。*



## 安装与打开

### 1. 从源码仓库添加
克隆本仓库后，先用锁定的 pnpm 安装并构建
（`pnpm install --frozen-lockfile && pnpm build`），再在 DSH 的
**插件 → 添加插件**中安装该目录，或直接对该目录调用 `install_bundle`。
生成的入口不提交到 Git，因此未构建的检出目录无法加载；发布到 npm 的包
已包含产物，从 npm 安装不需要构建。插件要求 DSH
`>=0.3.0-rc.4 <0.4.0-0`，可在 Windows、macOS 与 Linux 的 DSH Web 界面中运行。
从右侧栏的引导页打开，或在桌面应用以及
Windows/macOS 的 Web 界面中按 `Ctrl+Shift+G`（macOS 为 `Cmd+Shift+G`）；
Linux 浏览器没有默认快捷键，请在 DSH 的快捷键设置中自行指定。

修改源码后需要重新构建产物。Host 侧的改动只有在 Host 重启后才会生效；浏览器
侧的更新行为取决于当前 DSH Web 的开发/重载设置。如果打开的页面没有更新，
请刷新页面并核对实际提供的产物，而不是另起一个服务器。

### 2. DSH Market/插件市场

在 [dshmarket](https://github.com/dsh-market/dsh-market) 中搜索并安装
`dsh-git-sidepanel`，需要安装插件市场。

### 3. DSH 自带的插件管理器
点击 DSH 右侧栏的插件按钮，然后选择页面右上角的 `添加插件`，在输入框内输入
`dsh-git-sidepanel` 并确定。



## 开发

开发时使用 Node ≥ 24.21 以及 `packageManager` 中锁定的 pnpm 版本（12.26.0）。
这个下限不是开发偏好：受支持的 DSH 0.3 线运行在 Node 24 上，`engines.node`
声明的也是同一范围，因此能加载本插件的 Node 也能构建它。若机器上还没有 pnpm，先执行一次 `npm i -g pnpm@12.26.0`；
`packageManager` 锁定会让之后的所有命令都使用 12.26.0。

```bash
pnpm install --frozen-lockfile  # 严格按提交的依赖图安装
pnpm build                     # 生成 Host 与浏览器两侧产物
pnpm test                      # 先构建，再运行便携测试套件
pnpm check                     # 只读质量门禁：类型、Biome、测试、产物新鲜度
pnpm lint:fix                  # 应用安全的 Biome lint/导入/格式化修复
pnpm format                    # 只做格式化
pnpm dev                       # 同时监视两侧；Host 改动仍需重启
pnpm test:dsh                  # 真实 DSH Host 集成测试（需要专用 DSH，见下文）
pnpm verify:contract           # 真实 DSH 契约门禁；--profile 0.3，需显式 --dsh-root 或 DSH_ROOT
pnpm e2e:install               # 下载 Playwright Chromium 到 .temp/cache/ms-playwright（一次）
pnpm test:e2e                  # 先构建，再运行真实 DSH Chromium E2E 冒烟测试
```

在 DSH 的 `workspace-write` 沙箱下于 Linux 安装会以
`ERR_PNPM_STORE_DIR_OPEN_OPERATION_LOCK` 失败：pnpm 12 把存储锁放在工作区
之外的 `$XDG_RUNTIME_DIR`。改用

```bash
mkdir -p .temp/cache/runtime
XDG_RUNTIME_DIR="$PWD/.temp/cache/runtime" pnpm install --frozen-lockfile
```

即可；pnpm 随后把存储放在 `node_modules/` 下。该变通只适用于 Linux——普通
终端以及 macOS/Windows 使用上面的原命令。项目的所有临时输出（缓存、日志、
截图、探针 HTML）都放在被忽略的 `.temp/` 下。

`pnpm check` 中的便携测试套件覆盖纯单元测试、使用真实临时 Git 仓库的进程内 Host 路由
测试（只保留真实 Host 无法按需触发的边界、错误路径与失败/竞态注入，不重复 `test/dsh`
已覆盖的行为），以及 jsdom 渲染 UI 测试：后者在真实 jsdom 文档中用真实 React 19 与 ReactDOM
（`createRoot` + `act`）以及真实 hooks、effects、context、事件委托、焦点与 DOM 状态
挂载构建产物；`jsdom` 仅作为该环境所需的开发依赖，保留的替身只用于注入确定性的失败与
竞态。jsdom 菜单测试只保留最小 recorder/capture seam 与插件纯逻辑；真实 DSH 的菜单手势、
排序、禁用、焦点恢复与原生 Toast 在 `test/e2e/menus.spec.ts` 与 `test/e2e/panel.spec.ts`
中覆盖，`test/support/fixtures.ts` 只提供渲染输入。

真实 DSH 行为由两道独立门禁覆盖。`pnpm test:dsh` 用 `node:test` 跑 Host 集成测试，
每个测试文件各自启动专用的真实 DSH 0.3.x Web 实例，使用链接本检出目录的专用
`git-sidepanel-test` profile 与临时 Git 仓库。`pnpm test:e2e` 用 Playwright 与真实
Chromium 驱动真实 DSH 页面、主题与菜单，每个 spec 各自启动专用的真实 DSH 实例和临时
Git 仓库。先运行一次 `pnpm e2e:install`（需要网络），把
固定版本的浏览器安装到被忽略的 `.temp/cache/ms-playwright`；`pnpm test:e2e` 会重建
产物，把报告、截图与 trace 留在 `.temp/e2e/`，缺少浏览器时给出安装命令并失败，而不是
跳过。

两个真实 DSH 套件都需要 `DSH_TEST_INSTALL_DIR` 指向专用的只读 DSH 0.3.x 安装副本
（包含 `node_modules/@deepseek-ai/dsh/lib/bin.js`），以及 `DSH_TEST_HOME` 指向专用
数据根目录。变量缺失、版本不在 0.3.x 范围内，或路径指向日常安装或 `~/.dsh` 时会
明确失败并给出 provision 说明，绝不回退或静默跳过。从已有安装复制专用副本（只读源
目录）：

```bash
node --import tsx scripts/dsh-test/provision.ts --bootstrap-from <dsh install root>
```

默认目标是 `<DSH_TEST_HOME>/../install`；可用 `--install`、`--home` 和 `--force`
覆盖。可选变量为 `DSH_TEST_NODE`（或 `DSH_NODE_EXECUTABLE`）、`DSH_TEST_KEEP=1`、
`DSH_TEST_STARTUP_TIMEOUT_MS` 与 `DSH_TEST_STOP_TIMEOUT_MS`。所有临时输出都留在被忽略
的 `.temp/` 下：安装副本与数据在 `.temp/dsh-test/{install,home}`（每次运行目录在
`<DSH_TEST_HOME>/runs` 下），临时 Git 仓库在 `.temp/dsh-test/repos`，Playwright 输出在
`.temp/e2e/artifacts`。CI 在单独的 Ubuntu job 中运行真实 DSH Host
集成测试与 E2E，每个 job 都 provision 专用的 DSH 0.3.x 副本，并把 Chromium 缓存在
`.temp/cache/ms-playwright`。

`pnpm check` 有意**不**先构建：缺失或过期的生成产物必须失败，而不是悄悄自我
修复。`pnpm test:dsh` 同样加载构建后的包入口，需先运行 `pnpm build`；`pnpm test:e2e`
会在启动 Playwright 前自行重建产物。CI 在冻结安装后运行 `pnpm build`，再在
Ubuntu（Node 24 与 26）、Windows（Node 24）和 macOS（Node 24）上运行 `pnpm check`：
Node 24 是 Host 运行时线，Node 26 是
`engines.node` 范围同样允许的更新线。本地运行 `pnpm verify:contract` 需要已安装的
DSH 根目录：使用 `--dsh-root <目录>` 或设置 `DSH_ROOT`，不会猜测安装位置；
`--profile 0.3` 选择当前受支持的 profile，并按该 profile 校验已安装版本。

契约矩阵用提交在仓库里的单个模板覆盖受支持的 0.3 线：`0.3` profile 安装
`0.3.0-rc.4` 客户端注册表与 React/ReactDOM `19.3.1`，并锁定 Zod `4.6.6`。
`scripts/contract/0.3/` 保存该 profile 的 `package.json` 与
`package-lock.json`；`scripts/prepare-contract.ts --profile 0.3` 把模板复制到
`.temp/dsh-contract/0.3` 并以 `.temp/cache/npm` 为缓存执行 `npm ci`，不会重新解析
版本。`pnpm verify:contract --profile 0.3` 加载真实安装的注册表与该 profile 的真实
React/ReactDOM，渲染已注册的 Git 与差异面板、标题、设置页和 Toast 宿主，驱动上下文
菜单与右侧栏注册表，并验证 0.3 Host 的准入形状。本地可这样运行：

```bash
node --import tsx scripts/prepare-contract.ts --profile 0.3
DSH_ROOT="$PWD/.temp/dsh-contract/0.3" pnpm verify:contract --profile 0.3
```

CI 在单独的 Ubuntu 契约 job 中运行 0.3 profile，发布工作流在创建 Release 前要求
该 profile 通过；契约检查失败会阻断流程。

样式采用标准 CSS Modules，由 Lightning CSS 通过 esbuild 适配层编译；功能样式与
组件放在一起，共享原语放在 `src/client/styles/` 下。见[样式](<docs/STYLE.md>)。
`test/css-modules.test.ts` 检查编译后的类映射与 CSS 管线，`pnpm test:e2e` 在
Chromium 中检查真实计算样式、布局、主题、hover/focus 状态与 reduced motion。

`index.js` 与 `client.js` 由 `pnpm build` 生成，被 Git 忽略，并包含在发布包中；
随之生成的 source map 只留在本地，不随包发布。切勿手改这些产物。从源码目录
安装或运行测试前必须先构建；安装已发布的包不需要构建、TypeScript loader 或
开发依赖。开发依赖不会运行安装脚本；平台二进制包直接提供 esbuild、Lightning CSS 与 Biome。

开发类型包跟随 Node 24 线（`@types/node` `^24.19.5`）。手动执行 `pnpm publish`
时，`prepublishOnly` 会先重新构建产物并运行 `pnpm check` 再上传；Release
workflow 会在真实 DSH 0.3 契约 profile 通过后执行同样的构建与检查，再创建
GitHub Release。

模块布局、loader 契约与构建/测试说明见[架构说明](<docs/ARCHITECTURE.md>)
（英文）；贡献流程与审查规则见[贡献指南](<CONTRIBUTING.zh.md>) /
[English](<CONTRIBUTING.md>)；已发布的改动见[变更日志](<CHANGELOG.md>)。



## 许可证

MIT——见 [LICENSE](<LICENSE>)。第三方组件及其许可证列在
[THIRD-PARTY-NOTICES.md](<THIRD-PARTY-NOTICES.md>)。
