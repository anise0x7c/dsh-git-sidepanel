# dsh-git-sidepanel

[![AI-DECLARATION: copilot](https://img.shields.io/badge/䷼%20AI--DECLARATION-copilot-fee2e2?labelColor=fee2e2)](https://ai-declaration.md)
[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
[![License: MIT](https://img.shields.io/badge/license-MIT-3da639?labelColor=555)](LICENSE)

**中文** · [English](README.md)

![右侧栏中的源代码管理面板，以及旁边的提交图](assets/hero.zh.svg)

DeepSeek Harness（DSH）Web 界面的 Git 侧栏，界面与工作流走 VS Code 系编辑器的风格。

## 功能

- **变更、差异与提交**：查看已暂存和未暂存的更改及其差异，执行暂存、取消暂存、丢弃或提交，查看提交详情，并可在插件页的 dsh-git-sidepanel 详情「设置」标签页选择长差异行是否自动换行。
- **提交图与历史**：浏览提交图和提交历史，检出分支、标签或提交，管理分支、标签、stash 和远程仓库。
- **多仓库与工作树**：发现会话目录周围的仓库与链接工作树，可同时多选并在工作区并排管理各自的更改与草稿，工具栏与提交图跟随当前激活的仓库；「存储库」「工作区」「提交图」三个分区可分别显示或隐藏。
- **远程操作与仓库创建**：拉取、推送、同步和发布分支，克隆远程仓库，或将普通文件夹新建为 Git 仓库。
- **AI 提交信息**：根据当前更改一键生成提交信息，可在插件页的 dsh-git-sidepanel 详情「设置」标签页配置语言、模型和补充指令。
- **主题与键盘操作**：跟随 DSH 的明暗主题，提供中英文界面，面板、菜单、提示框和选择器都能用键盘操作。

Git 在 Host 本地以参数数组执行，插件不保存凭据，也不是多用户共享 Host 上的隔离机制。本地正常的 Git 配置（包括钩子、凭据助手和传输方式）仍属于受信任的用户配置。

## 界面截图

| 暗色主题 | 亮色主题 |
| --- | --- |
| ![暗色主题下的整体效果](assets/full-ui-preview-dark.png) | ![亮色主题下的整体效果](assets/full-ui-preview-light.png) |

## 安装与打开

### 1. 从源码仓库添加

克隆本仓库，先安装并构建，再通过 DSH 的**插件 → 添加插件**添加该目录，或直接对该目录调用 `install_bundle`：

```bash
pnpm install --frozen-lockfile
pnpm build
```

源码检出不含生成的入口文件，未构建的目录无法加载；npm 发布包已自带这些产物，从 npm 安装不需要构建。

### 2. DSH Market/插件市场

先安装 [dshmarket](https://github.com/dsh-market/dsh-market) 插件，再在其中搜索并安装 `dsh-git-sidepanel`。

### 3. DSH 自带的插件管理器

点击 DSH 右侧栏的插件按钮，选择页面右上角的**添加插件**，输入 `dsh-git-sidepanel` 并确认。

插件要求 DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`，可在 Windows、macOS 与 Linux 的 DSH Web 界面中运行。从右侧栏的引导页打开，或在桌面应用以及 Windows/macOS 的 Web 界面中按 `Ctrl+Shift+G`（macOS 为 `Cmd+Shift+G`）；Linux 浏览器没有默认快捷键，请在 DSH 的快捷键设置中指定。

## 开发

开发使用 Node ≥ 24.21 以及 `packageManager` 锁定的 pnpm。安装、命令与检查步骤见[贡献指南](<docs/CONTRIBUTING.zh.md>) / [English](<docs/CONTRIBUTING.md>)；模块布局见[架构说明](<docs/ARCHITECTURE.md>)，样式见[样式指南](<docs/STYLE.md>)。

## 许可证

MIT——见 [LICENSE](<LICENSE>)。第三方组件及其许可证列在 [THIRD-PARTY-NOTICES.md](<docs/THIRD-PARTY-NOTICES.md>)。
