# dsh-git-sidepanel

[![AI-DECLARATION: copilot](https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2)](https://ai-declaration.md)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/badge/license-MIT-3da639?labelColor=555)](LICENSE)

**中文** · [English](README.md)

![右侧栏中的源代码管理面板，以及旁边的提交图](assets/cover.zh.svg)

一个类 VS Code 系编辑器风格的 Git 侧栏，提供你熟悉的工作流 😉。

## Features
- **打磨过的 UI**: Code OSS 的 Git Graph; 沿用宿主的文件图标和类原生样式，
  使用原生 Toast，悬浮面板提供磨砂玻璃背景以及出入动画。
- **AI 提交信息**: 一键根据改动生成提交信息；DSH 插件页中本插件组件的页面可以
  配置语言、模型、描述范围与补充指令，并实时预览提示词（插件 → 本插件 →
  “包含的组件”里的组件名称）。
- **保持克制**: Git 在 Host 的 RPC 路由执行：不经过 shell，不保存任何凭据。功能轻量化，
只做好必要的部分。

## 界面截图

![整体效果](assets/full-ui-preview.png)

*右侧栏中的源代码管理标签页：工作区更改、提交框，以及带分支与标记徽标的
提交图。*

![面板细节](assets/panel-ui-preview.png)

*面板单独视图——分支标题栏、提交框、已暂存与更改分组，以及 Code 风格的
提交图。*

## 安装与打开

### 从源码仓库添加
克隆本仓库后，先用锁定的 pnpm 安装并构建
（`pnpm install --frozen-lockfile && pnpm build`），再在 DSH 的
**插件 → 添加插件**中安装该目录，或直接对该目录调用 `install_bundle`。
生成的入口不提交到 Git，因此未构建的检出目录无法加载；发布到 npm 的包
已包含产物，从 npm 安装不需要构建。插件要求 DSH
`>=0.2.2-rc.5 <0.4.0-0`。从右侧栏的引导页打开，或在桌面应用以及
Windows/macOS 的 Web 界面中按 `Ctrl+Shift+G`（macOS 为 `Cmd+Shift+G`）；
Linux 浏览器没有默认快捷键，请在 DSH 的快捷键设置中自行指定。

修改源码后需要重新构建产物。Host 侧的改动只有在 Host 重启后才会生效；浏览器
侧的更新行为取决于当前 DSH Web 的开发/重载设置。如果打开的页面没有更新，
请刷新页面并核对实际提供的产物，而不是另起一个服务器。

### DSH Market/插件市场

在 [dshmarket](https://github.com/dsh-market/dsh-market) 中搜索并安装
`dsh-git-sidepanel`，需要安装插件市场。

### DSH 自带的插件管理器
点击有侧面板的插件按钮并选择右上角的 `添加插件`，在输入框内输入 `dsh-git-sidepanel` 并确定。

### 预览版

预览版是同一个包的预发布版本，发布在 `dev` dist-tag 下（例如 `1.2.0-dev.1`）。
在**添加插件**里给出确切版本 `dsh-git-sidepanel@1.2.0-dev.1`，或在 Discover 页签的
版本列表里选择它。已经装了注册表版本的，插件页的 **Versions** 区在打开
**Show prereleases** 后会列出更新的预发布版本。`npm view dsh-git-sidepanel dist-tags`
显示最新预览位于哪个 tag。预览版通常对应一条 DSH 线；`engines.dsh` 不包含当前宿主时
管理器会拒绝安装，另外 pnpm 可能拦住发布时间不足 24 小时的版本，所以刚发布的构建可能
装不上——稍后重试，或从源码目录安装。

## 面板包含什么

- **分支标题栏** —— 当前分支、分离头指针或尚无提交状态、上游跟踪以及领先/
  落后数量。点击它可以切换到其他本地分支或远程跟踪分支。
- **源代码管理菜单** —— 工作区（Workspace）标题栏的**更多操作...**菜单就是完整的
  VS Code/Code OSS 源代码管理菜单：查看与排序、拉取、推送、克隆、签出到
  分支／远程分支／标记／提交、多种抓取方式、多种提交变体（含仅已暂存、全部、
  修改、签收与撤消）、更改、分支合并／变基／创建／重命名／删除、远程仓库、
  储藏和标记。分支工具栏保留只含**显示日志输出**的**更多操作...**菜单。
- **提交框** —— 随文字换行增高的多行提交信息，`Ctrl+Enter` 提交；菜单提供
  **提交**、**提交(Amend)**、**提交和推送**与**提交和同步**；火花按钮用当前会话的
  AI 生成提交信息。
- **工作区** —— 合并更改、已暂存的更改与更改三个分组，可按路径、名称或状态
  排序显示为单层列表，也可显示为文件夹树；每个分组都有自己的数量、批量操作
  与右键菜单，整个工作区与提交图按可调比例分栏。
- **提交图** —— 跨本地分支、标记和远程跟踪分支的近期提交，每次加载 60 个，
  并提供**加载更早的提交**；提交会在行下就地展开它所改动的文件。
- **提交详情与差异** —— 一张毛玻璃详情卡片，包含提交信息、作者和按文件夹树
  呈现的改动文件；差异以统一视图在常规停靠区打开。
- **日志输出** —— 选择分支工具栏**更多操作...**菜单中唯一的
  **显示日志输出**，在同一张卡片中通过 **Git**、**AI 提交**与**插件**标签查看当前会话的 Git
  命令、仓库扫描记录与耗时，每次生成提交信息时的模型路由、提示词结构、
  响应时间、结果长度与失败原因，以及插件自身的请求拒绝、分发崩溃与
  watcher 故障。三个标签各自保留行与清空操作，卡片打开期间持续更新。
- **远程、分支与标记** —— 抓取（普通、删除过时引用或全部远程）、拉取、
  拉取自远程分支、推送、推送到远程仓库、同步、发布、创建与重命名分支、
  合并与变基、删除本地或远程分支、添加／移除远程仓库，以及创建、删除或
  推送标记。
- **右键菜单** —— 更改行、提交行、分组标题与差异标题栏均可使用，提供查看
  更改、暂存、放弃、添加到 `.gitignore` 和复制路径等操作。
- **AI 提交设置** —— DSH 插件页中本插件组件自己的页面（插件 → 本插件 → “包含的
  组件”里的组件名称）承载 AI 提交设置：语言（跟随最近提交、简体中文或英文）、
  模型路由（当前会话的模型、profile 默认模型，或从 Host 提供的路由中自选提供方与
  模型）、描述范围（全部未提交改动或仅已暂存改动）以及补充指令。页面会预览当前取值
  生成的提示词，且不含任何仓库内容；只有**保存**才会写入 profile，保存后对下一次
  生成生效，插件不会重启。**恢复默认**会丢弃已保存的配置段。

菜单有意只覆盖这些工作流：不包含工作树、强制推送、拣选（cherry-pick）、
合并／拣选冲突中止，也不列出远程仓库的标记。

## 实现方式

- Host 源码：`src/host-entry.ts` + `src/host/**`，一条受保护的本地 Git RPC
  路由。
- 浏览器源码：`src/client-entry.ts` + `src/client/**`，即 React 面板与右侧栏
  注册。React 由 DSH 提供，从不打包进本插件。
- 共享线格式类型：`src/shared/git.ts`，不会出现在运行时输出中。
- 测试：使用 Node 内置测试运行器的带类型检查 TypeScript，包含真实 Git 与
  loopback 夹具、纯单元测试、loader 测试以及一个极小的 React 渲染器。
- 只有一个运行时依赖 `@deepseek-ai/schemastery`：DSH 用它校验插件导出的
  `Config`，AI 提交设置正是这份配置。包管理器会把它安装在插件旁边，本插件不
  打包它的任何代码。客户端包所需的两个宿主模块 `react` 与
  `@deepseek-ai/dsh-client-ui-primitives` 声明为 peer（其中 primitives 为
  可选），因为由 DSH 提供；`react` 同时接受受支持 Host 可能提供的 18.3 与
  19.3 两条线。0.3 线把 primitives 作为独立的插件包行提供而不再由页面外壳
  内置，因此清单还在 `dsh.client.external` 中列出该包：这条声明才保证加载器
  先取到该行再创建本插件的工厂函数。TypeScript、tsx、esbuild 与 Biome 仅在
  开发期使用。

## 开发

开发时使用 Node ≥ 24.21 以及 `packageManager` 中锁定的 pnpm 版本（12.26.0）。
这个下限不是开发偏好：受支持的 Host 都跑在 Node 24 上——0.2.2 线自带 24.21.0，
0.2.3 与 0.3 线是 24.22.3——`engines.node` 声明的也是同一范围，因此能加载本插件的
Node 也能构建它。若机器上还没有 pnpm，先执行一次 `npm i -g pnpm@12.26.0`；
`packageManager` 锁定会让之后的所有命令都使用 12.26.0。

```bash
pnpm install --frozen-lockfile  # 严格按提交的依赖图安装
pnpm build                     # 生成 Host 与浏览器两侧产物
pnpm test                      # 先构建，再运行全部回归测试
pnpm check                     # 只读质量门禁：类型、Biome、测试、产物新鲜度
pnpm lint:fix                  # 应用安全的 Biome lint/导入/格式化修复
pnpm format                    # 只做格式化
pnpm dev                       # 同时监视两侧；Host 改动仍需重启
pnpm verify:contract           # 针对真实 DSH 安装的额外集成门禁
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

`pnpm check` 有意**不**先构建：缺失或过期的生成产物必须失败，而不是悄悄自我
修复。CI 在冻结安装后运行 `pnpm build`，再于 Node 24 和 26 上运行同一套门禁：
24 是受支持 Host 实际运行的版本线，26 是 0.2.3 Host 允许的更新线。
`pnpm verify:contract` 单独运行，因为
CI 不提供 DSH；可用 `--dsh-root <目录>` 或 `DSH_ROOT` 覆盖安装位置。同一门禁
还会检查未使用的声明与运行时导入图：Host/浏览器隔离、仅类型的共享契约、纯模块
边界、循环依赖和不可达的生产模块。架构测试包含故意违规，以确保这些规则不会悄悄
变成空操作。

样式采用 CSS Modules，每个类只有一个归属文件；功能样式与组件放在一起，共享
原语放在 `src/client/styles/` 下。见[样式架构](<docs/STYLE.md>)；`pnpm check`
会运行归属与作用域门禁。

`index.js`、`index.js.map`、`client.js` 与 `client.js.map` 由 `pnpm build`
生成，被 Git 忽略，并包含在发布包中；切勿手改。从源码目录安装或运行测试前
必须先构建；安装已发布的包不需要构建、TypeScript loader 或开发依赖。开发依赖
不会运行安装脚本；平台二进制包直接提供 esbuild 与 Biome。

模块边界、loader 契约与构建及质量门禁见[架构说明](<docs/ARCHITECTURE.md>)
（英文）；贡献流程与审查规则见[贡献指南](<CONTRIBUTING.zh.md>) /
[English](<CONTRIBUTING.md>)；已发布的改动见[变更日志](<CHANGELOG.md>)。

## 许可证

MIT——见 [LICENSE](<LICENSE>)。第三方组件及其许可证列在
[THIRD-PARTY-NOTICES.md](<THIRD-PARTY-NOTICES.md>)。
